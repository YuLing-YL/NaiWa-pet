import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CREDIT_PROVIDER_PRESETS,
  CREDIT_STATUS_BAR_IDS,
  fetchCreditProviderViaOrcaBrowser,
  formatCreditStatusBarItem,
  normalizeCreditConfig,
  openCreditLoginPage,
  readCreditCache,
  readCreditConfig,
  writeCreditCache,
  writeCreditConfig,
} from "./credit-providers.mjs";
import {
  claimDailyProviderViaOrcaComputer,
  DAILY_CLAIM_APPS,
  readDailyClaimState,
  writeDailyClaimState,
} from "./daily-claim.mjs";
import { createHistoryStore, getDemoHistory } from "./history-store.mjs";
import {
  isHudRunning,
  readDesiredHudOpen,
  readRingConfig,
  resolveHudPaths,
  startFloatingHud,
  stopFloatingHud,
  writeActivitySnapshot,
  writeRingConfig,
} from "./hud-manager.mjs";
import { normalizeRingConfig } from "./hud/hud-core.mjs";
import { createQuotaProvider, formatQuotaSummaryText, getDemoSnapshot } from "./quota-provider.mjs";

function getDistDir() {
  if (typeof __dirname === "string") {
    return path.resolve(__dirname);
  }
  return path.dirname(fileURLToPath(import.meta.url));
}

function getEnvBaseOptions(env = process.env) {
  return {
    env,
    platform: process.platform,
    baseDir: getDistDir(),
  };
}

let activeRuntime = null;

export default function activate(orca, testOverrides = {}) {
  if (activeRuntime) {
    void deactivate();
  }

  const env = testOverrides.env || process.env;
  const baseDir = testOverrides.baseDir || getDistDir();
  const platform = testOverrides.platform || process.platform;
  const paths = resolveHudPaths(env, platform, baseDir);

  const provider =
    testOverrides.provider ||
    createQuotaProvider({
      creditsConfigFile: paths.creditsConfigFile,
      creditsCacheFile: paths.creditsCacheFile,
      ...(testOverrides.providerOptions || {}),
    });
  const historyStore =
    testOverrides.historyStore || createHistoryStore({ filePath: paths.historyFile });
  const startHudFn = testOverrides.startFloatingHud || startFloatingHud;
  const stopHudFn = testOverrides.stopFloatingHud || stopFloatingHud;
  const isHudRunningFn = testOverrides.isHudRunning || isHudRunning;
  const openCreditLoginFn = testOverrides.openCreditLoginPage || openCreditLoginPage;
  const fetchCreditViaBrowserFn =
    testOverrides.fetchCreditProviderViaOrcaBrowser || fetchCreditProviderViaOrcaBrowser;
  const claimDailyProviderFn =
    testOverrides.claimDailyProviderViaOrcaComputer || claimDailyProviderViaOrcaComputer;
  const claimSettleDelayMs =
    typeof testOverrides.claimSettleDelayMs === "number" ? testOverrides.claimSettleDelayMs : 1500;

  // Map<key, { ts: number, workspaceId: string | null }>
  const workingEntries = new Map();
  const disposables = [];
  let heartbeatTimer = null;
  let lastSnapshot = null;
  let currentRingSlots = readRingConfig(paths.ringConfigFile);
  let currentCreditConfig = readCreditConfig(paths.creditsConfigFile);
  let currentCreditCache = readCreditCache(paths.creditsCacheFile);
  let currentDailyClaim = readDailyClaimState(paths.dailyClaimFile);
  let ringInitPromise = null;
  let creditInitPromise = null;
  let creditRefreshInFlight = false;
  let creditRefreshPromise = null;
  let dailyClaimInFlight = false;
  let lastHudStatus = {
    running: false,
    pid: null,
    mode: "active-app",
    refreshSec: paths.refreshSec,
    workingRefreshSec: paths.workingRefreshSec,
    htmlPath: paths.hudHtml,
    error: null,
  };
  let disposed = false;

  function logInfo(msg) {
    try {
      orca.log?.(`[naiwa-pet] ${msg}`);
    } catch {
      // Ignore log failures
    }
  }

  function buildActiveMap() {
    const out = new Map();
    for (const [key, entry] of workingEntries.entries()) {
      out.set(key, entry.ts);
    }
    return out;
  }

  function syncActivityFile() {
    writeActivitySnapshot(paths.activityFile, buildActiveMap());
  }

  function hasFineEntryForWorkspace(workspaceId, workspaceListId) {
    for (const [key, entry] of workingEntries.entries()) {
      if (key.startsWith("ws:")) continue;
      if (
        (workspaceId && entry.workspaceId === workspaceId) ||
        (workspaceListId && entry.workspaceId === workspaceListId)
      ) {
        return true;
      }
    }
    return false;
  }

  function clearCoarseWorkspaceEntries(workspaceId, workspaceListId) {
    if (workspaceId) workingEntries.delete(`ws:${workspaceId}`);
    if (workspaceListId) workingEntries.delete(`ws:${workspaceListId}`);
  }

  async function refreshHudStatusState() {
    const live = await isHudRunningFn(paths.pidFile);
    lastHudStatus = {
      ...lastHudStatus,
      running: Boolean(live?.running),
      pid: live?.pid ?? null,
    };
    return lastHudStatus;
  }

  async function refreshStatusBar(runningOverride = null) {
    if (disposed || !orca?.host?.call) return;
    try {
      const running =
        runningOverride !== null
          ? Boolean(runningOverride)
          : Boolean((await refreshHudStatusState()).running);
      const activeCount = workingEntries.size;
      let text = "NaiWa (关)";
      let tone = "neutral";
      let tooltip = "点击打开 NaiWa Pet 悬浮桌宠";

      if (running && activeCount > 0) {
        text = `NaiWa · ${activeCount}`;
        tone = "accent";
        tooltip = `NaiWa Pet 打工中（${activeCount} 个任务运行中），点击隐藏悬浮桌宠`;
      } else if (running) {
        text = "NaiWa";
        tone = "success";
        tooltip = "NaiWa Pet 运行中，点击隐藏悬浮桌宠";
      }

      await orca.host.call("statusBar.update", {
        id: "pet-toggle",
        text,
        tone,
        tooltip,
      });
    } catch {
      // Status bar may not be available in headless/test hosts
    }
  }

  async function refreshCreditStatusBarItems(busyProviderId = null) {
    if (disposed || !orca?.host?.call) return;
    for (const pid of Object.keys(CREDIT_STATUS_BAR_IDS)) {
      try {
        const payload = formatCreditStatusBarItem(
          pid,
          currentCreditCache[pid],
          currentCreditConfig[pid],
          {
            busy:
              busyProviderId === pid ||
              (busyProviderId === "all" && currentCreditConfig[pid]?.enabled !== false),
            claimEntry: currentDailyClaim[pid] || null,
          },
        );
        await orca.host.call("statusBar.update", payload);
      } catch {
        // Status bar item may be unavailable in headless/test hosts
      }
    }
  }

  function postPanelEvent(eventName, payload) {
    try {
      orca?.panels?.post?.(eventName, payload);
    } catch {
      // Ignore panel post errors when no panels are open
    }
  }

  async function loadRingConfigFromSettings() {
    const fileSlots = readRingConfig(paths.ringConfigFile);
    const merged = [...fileSlots];
    for (let i = 0; i < 4; i += 1) {
      try {
        const val = await orca?.settings?.get?.(`ringSlot${i + 1}`);
        if (typeof val === "string" && val.trim()) {
          // If Orca settings is non-default OR file wasn't customized yet, prefer Orca settings
          if (val.trim() !== "auto" || !merged[i] || merged[i] === "auto") {
            merged[i] = val.trim();
          }
        }
      } catch {
        // Ignore individual setting read failure
      }
    }
    currentRingSlots = writeRingConfig(paths.ringConfigFile, normalizeRingConfig(merged));
    return currentRingSlots;
  }

  async function updateRingConfig(nextSlots, { syncToSettings = true } = {}) {
    if (ringInitPromise) {
      await ringInitPromise.catch(() => {});
    }
    currentRingSlots = writeRingConfig(paths.ringConfigFile, normalizeRingConfig(nextSlots));
    if (syncToSettings && orca?.settings?.set) {
      for (let i = 0; i < 4; i += 1) {
        try {
          await orca.settings.set(`ringSlot${i + 1}`, currentRingSlots[i]);
        } catch {
          // Ignore if a dynamic bucket ID is outside static enum
        }
      }
    }
    postPanelEvent("ringConfig.changed", { slots: currentRingSlots });
    return currentRingSlots;
  }

  const CREDIT_SETTING_KEYS = {
    codebuddy: {
      region: "codebuddyRegion",
      customUrl: "codebuddyCustomUrl",
      maxBaseline: "codebuddyMaxBaseline",
      lowAlertThreshold: "codebuddyLowAlert",
    },
    doubao: {
      region: "doubaoRegion",
      customUrl: "doubaoCustomUrl",
      maxBaseline: "doubaoMaxBaseline",
      lowAlertThreshold: "doubaoLowAlert",
    },
  };

  async function loadCreditConfigFromSettings() {
    const fileCfg = readCreditConfig(paths.creditsConfigFile);
    const merged = normalizeCreditConfig(fileCfg);
    for (const [providerId, keys] of Object.entries(CREDIT_SETTING_KEYS)) {
      for (const [field, settingKey] of Object.entries(keys)) {
        try {
          const val = await orca?.settings?.get?.(settingKey);
          if (field === "region" && typeof val === "string" && val.trim()) {
            if (val.trim() !== "cn" || !merged[providerId].region) {
              merged[providerId].region = val.trim();
            }
          } else if (field === "customUrl" && typeof val === "string" && val.trim()) {
            merged[providerId].customUrl = val.trim();
          } else if (
            (field === "maxBaseline" || field === "lowAlertThreshold") &&
            typeof val === "number" &&
            Number.isFinite(val) &&
            val > 0
          ) {
            merged[providerId][field] = Math.floor(val);
          }
        } catch {
          // Ignore missing setting
        }
      }
    }
    currentCreditConfig = writeCreditConfig(paths.creditsConfigFile, merged);
    return currentCreditConfig;
  }

  async function updateCreditConfig(providerId, patch, { syncToSettings = true } = {}) {
    if (creditInitPromise) {
      await creditInitPromise.catch(() => {});
    }
    if (!CREDIT_PROVIDER_PRESETS[providerId]) {
      return currentCreditConfig;
    }
    const next = normalizeCreditConfig({
      ...currentCreditConfig,
      [providerId]: {
        ...currentCreditConfig[providerId],
        ...(patch && typeof patch === "object" ? patch : {}),
      },
    });
    currentCreditConfig = writeCreditConfig(paths.creditsConfigFile, next);

    if (syncToSettings && orca?.settings?.set) {
      const keys = CREDIT_SETTING_KEYS[providerId];
      const provCfg = currentCreditConfig[providerId];
      for (const [field, settingKey] of Object.entries(keys)) {
        try {
          await orca.settings.set(settingKey, provCfg[field]);
        } catch {
          // Ignore settings write failure
        }
      }
    }

    provider.invalidateCache?.();
    const snapshot = await fetchQuotaPayload({ forceRefresh: false, preview: false });
    await refreshCreditStatusBarItems();
    postPanelEvent("credits.updated", {
      config: currentCreditConfig,
      cache: currentCreditCache,
      dailyClaim: currentDailyClaim,
    });
    return {
      config: currentCreditConfig,
      cache: currentCreditCache,
      dailyClaim: currentDailyClaim,
      snapshot,
    };
  }

  async function refreshCredits(targetProvider = "all", { forceQuotaRefresh = false } = {}) {
    if (creditInitPromise) {
      await creditInitPromise.catch(() => {});
    }
    if (creditRefreshInFlight) {
      return {
        config: currentCreditConfig,
        cache: currentCreditCache,
        dailyClaim: currentDailyClaim,
        snapshot: lastSnapshot,
      };
    }
    creditRefreshInFlight = true;
    const runPromise = (async () => {
      try {
        const targets =
          targetProvider && targetProvider !== "all" && CREDIT_PROVIDER_PRESETS[targetProvider]
            ? [targetProvider]
            : Object.keys(CREDIT_PROVIDER_PRESETS);

        await refreshCreditStatusBarItems(
          targets.length === 1 ? targets[0] : targets.length > 1 ? "all" : null,
        );

        const nextCache = { ...currentCreditCache };
        for (const pid of targets) {
          const cfg = currentCreditConfig[pid] || {};
          if (cfg.enabled === false) continue;
          const result = await fetchCreditViaBrowserFn(pid, cfg, {
            env,
            prevEntry: currentCreditCache[pid] || null,
          });
          nextCache[pid] = result;
        }

        currentCreditCache = writeCreditCache(paths.creditsCacheFile, nextCache);
        provider.invalidateCache?.();
        const snapshot = await fetchQuotaPayload({
          forceRefresh: Boolean(forceQuotaRefresh),
          preview: false,
        });
        await refreshCreditStatusBarItems();
        postPanelEvent("credits.updated", {
          config: currentCreditConfig,
          cache: currentCreditCache,
          dailyClaim: currentDailyClaim,
        });
        return {
          config: currentCreditConfig,
          cache: currentCreditCache,
          dailyClaim: currentDailyClaim,
          snapshot,
        };
      } finally {
        creditRefreshInFlight = false;
        creditRefreshPromise = null;
        await refreshCreditStatusBarItems().catch(() => {});
      }
    })();
    creditRefreshPromise = runPromise;
    return runPromise;
  }

  async function claimDailyCredits(targetProvider = "all") {
    if (creditInitPromise) {
      await creditInitPromise.catch(() => {});
    }
    if (dailyClaimInFlight) {
      return {
        config: currentCreditConfig,
        cache: currentCreditCache,
        dailyClaim: currentDailyClaim,
        results: {},
        snapshot: lastSnapshot,
      };
    }
    dailyClaimInFlight = true;
    try {
      const targets =
        targetProvider && targetProvider !== "all" && CREDIT_PROVIDER_PRESETS[targetProvider]
          ? [targetProvider]
          : Object.keys(CREDIT_PROVIDER_PRESETS);

      const beforeRemaining = {};
      for (const pid of targets) {
        const prev = currentCreditCache[pid];
        beforeRemaining[pid] =
          prev && prev.status === "ok" && typeof prev.remaining === "number"
            ? prev.remaining
            : null;
      }

      const rawResults = {};
      for (const pid of targets) {
        rawResults[pid] = await claimDailyProviderFn(pid, { env, platform });
      }

      const anyClaimed = Object.values(rawResults).some((r) => r?.status === "claimed");
      if (anyClaimed && claimSettleDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, claimSettleDelayMs));
      }

      // Wait for any in-flight refresh to finish rather than skipping post-claim verification
      if (creditRefreshPromise) {
        await creditRefreshPromise.catch(() => {});
      }

      // Force a fresh credits + quota snapshot refresh immediately after claiming
      await refreshCredits(targetProvider, { forceQuotaRefresh: anyClaimed });

      const nextDailyClaim = { ...currentDailyClaim };
      for (const pid of targets) {
        const claimRes = { ...rawResults[pid] };
        const before = beforeRemaining[pid];
        const afterEntry = currentCreditCache[pid];
        const after =
          afterEntry && afterEntry.status === "ok" && typeof afterEntry.remaining === "number"
            ? afterEntry.remaining
            : null;
        const appName = DAILY_CLAIM_APPS[pid]?.name || CREDIT_PROVIDER_PRESETS[pid]?.name || pid;

        if (claimRes.status === "claimed" && before !== null && after !== null) {
          const delta = Math.round((after - before) * 100) / 100;
          if (delta > 0) {
            claimRes.deltaCredits = delta;
            claimRes.message = `${appName} 每日额度领取成功（+${delta} 积分），已自动刷新积分（当前 ${after}）`;
          } else {
            claimRes.deltaCredits = delta;
            claimRes.message = `${appName} 已触发领取并自动刷新积分（当前 ${after}）`;
          }
        } else if (claimRes.status === "claimed" && after !== null) {
          claimRes.message = `${appName} 已触发领取并自动刷新积分（当前 ${after} 积分）`;
        } else if (claimRes.status === "already_claimed" && after !== null) {
          const baseMsg = String(claimRes.message || `${appName} 今日每日额度已领取。`).replace(/[。.]$/, "");
          claimRes.message = `${baseMsg}（已自动刷新，当前 ${after} 积分）`;
        }

        nextDailyClaim[pid] = claimRes;
        rawResults[pid] = claimRes;
      }

      currentDailyClaim = writeDailyClaimState(paths.dailyClaimFile, nextDailyClaim);
      await refreshCreditStatusBarItems();
      postPanelEvent("credits.updated", {
        config: currentCreditConfig,
        cache: currentCreditCache,
        dailyClaim: currentDailyClaim,
      });

      return {
        config: currentCreditConfig,
        cache: currentCreditCache,
        dailyClaim: currentDailyClaim,
        results: rawResults,
        snapshot: lastSnapshot,
      };
    } finally {
      dailyClaimInFlight = false;
    }
  }

  async function fetchQuotaPayload({ forceRefresh = false, preview = false } = {}) {
    const snapshot = await provider.getQuota({ forceRefresh, preview });
    if (!preview && snapshot.status === "ok" && !snapshot.cached) {
      historyStore.recordSnapshot(snapshot);
    }
    const history = preview
      ? getDemoHistory()
      : historyStore.getTrendSummary(snapshot.quotas);
    const enriched = {
      ...snapshot,
      history,
    };
    lastSnapshot = enriched;
    postPanelEvent("quota.updated", enriched);
    return enriched;
  }

  async function runStartHud({ persistDesired = true } = {}) {
    syncActivityFile();
    const res = await startHudFn({
      persistDesired,
      ...getEnvBaseOptions(env),
      baseDir,
      platform,
    });
    lastHudStatus = res;
    await refreshStatusBar(res.running);
    postPanelEvent("hud.changed", res);
    return res;
  }

  async function runStopHud({ persistDesired = true } = {}) {
    const res = await stopHudFn({
      persistDesired,
      ...getEnvBaseOptions(env),
      baseDir,
      platform,
    });
    lastHudStatus = res;
    await refreshStatusBar(res.running);
    postPanelEvent("hud.changed", res);
    return res;
  }

  async function toggleHud() {
    const current = await isHudRunningFn(paths.pidFile);
    if (current.running) {
      return runStopHud({ persistDesired: true });
    }
    return runStartHud({ persistDesired: true });
  }

  async function seedWorkingAgents() {
    if (disposed || !orca?.host?.call) return;
    try {
      if (orca.host.has?.("workspace.list") !== false) {
        const wsRes = await orca.host.call("workspace.list", { includeStatus: true });
        const workspaces = Array.isArray(wsRes?.workspaces) ? wsRes.workspaces : [];
        for (const ws of workspaces) {
          if (!ws?.id) continue;
          const wsKey = `ws:${ws.id}`;
          if (ws.status?.state === "working") {
            if (!hasFineEntryForWorkspace(ws.id, null)) {
              workingEntries.set(wsKey, { ts: Date.now(), workspaceId: ws.id });
            }
          } else {
            workingEntries.delete(wsKey);
          }
        }
      }
    } catch {
      // Ignore if workspace.list is unavailable
    }

    try {
      if (orca.host.has?.("agents.list") !== false) {
        const agRes = await orca.host.call("agents.list");
        const agents = Array.isArray(agRes?.agents) ? agRes.agents : [];
        const ctx =
          orca.host.has?.("workspace.readContext") !== false
            ? await orca.host.call("workspace.readContext").catch(() => null)
            : null;
        const focusedWsId = ctx?.workspaceId || null;

        for (const agent of agents) {
          const key = agent?.terminalId || agent?.sessionId;
          if (!key) continue;
          if (agent.state === "working") {
            if (focusedWsId) clearCoarseWorkspaceEntries(focusedWsId, null);
            workingEntries.set(key, { ts: Date.now(), workspaceId: focusedWsId });
          } else {
            workingEntries.delete(key);
          }
        }
      }
    } catch {
      // Ignore if agents.list is unavailable
    }

    syncActivityFile();
    await refreshStatusBar();
  }

  // Register commands synchronously so Orca immediately binds them
  if (orca?.commands?.register) {
    disposables.push(
      orca.commands.register("toggleHud", async () => {
        const res = await toggleHud();
        if (res.error) return `切换悬浮桌宠失败: ${res.error}`;
        return res.running ? `NaiWa Pet 悬浮桌宠已启动 (PID: ${res.pid})` : "NaiWa Pet 悬浮桌宠已关闭";
      }),
    );
    disposables.push(
      orca.commands.register("openHud", async () => {
        const res = await runStartHud({ persistDesired: true });
        if (res.error) return `打开悬浮桌宠失败: ${res.error}`;
        return `NaiWa Pet 悬浮桌宠已打开 (PID: ${res.pid})`;
      }),
    );
    disposables.push(
      orca.commands.register("closeHud", async () => {
        const res = await runStopHud({ persistDesired: true });
        if (res.error) return `关闭悬浮桌宠失败: ${res.error}`;
        return "NaiWa Pet 悬浮桌宠已关闭";
      }),
    );
    disposables.push(
      orca.commands.register("refreshQuota", async () => {
        const snap = await fetchQuotaPayload({ forceRefresh: true, preview: false });
        return formatQuotaSummaryText(snap);
      }),
    );
    disposables.push(
      orca.commands.register("loginCodeBuddy", async () => {
        if (creditInitPromise) await creditInitPromise.catch(() => {});
        const res = await openCreditLoginFn("codebuddy", currentCreditConfig.codebuddy, { env });
        return res.ok
          ? `已在 Orca 浏览器中打开 CodeBuddy 登录页: ${res.url}`
          : `打开登录页失败: ${res.error}`;
      }),
    );
    disposables.push(
      orca.commands.register("loginDoubao", async () => {
        if (creditInitPromise) await creditInitPromise.catch(() => {});
        const res = await openCreditLoginFn("doubao", currentCreditConfig.doubao, { env });
        return res.ok
          ? `已在 Orca 浏览器中打开豆包登录页: ${res.url}`
          : `打开登录页失败: ${res.error}`;
      }),
    );
    disposables.push(
      orca.commands.register("refreshCodeBuddyCredits", async () => {
        const res = await refreshCredits("codebuddy");
        const entry = res?.cache?.codebuddy;
        if (entry?.status === "ok" && typeof entry.remaining === "number") {
          return `CodeBuddy 剩余积分：${entry.remaining}${entry.total ? ` / ${entry.total}` : ""} 积分`;
        }
        return entry?.message || "CodeBuddy 积分刷新完成";
      }),
    );
    disposables.push(
      orca.commands.register("refreshDoubaoCredits", async () => {
        const res = await refreshCredits("doubao");
        const entry = res?.cache?.doubao;
        if (entry?.status === "ok" && typeof entry.remaining === "number") {
          return `豆包剩余积分：${entry.remaining}${entry.total ? ` / ${entry.total}` : ""} 积分`;
        }
        return entry?.message || "豆包积分刷新完成";
      }),
    );
    disposables.push(
      orca.commands.register("claimDailyAll", async () => {
        const res = await claimDailyCredits("all");
        const msgs = Object.values(res?.results || {}).map((r) => r?.message).filter(Boolean);
        return msgs.join("；") || "每日额度领取完成";
      }),
    );
    disposables.push(
      orca.commands.register("claimWorkBuddyDaily", async () => {
        const res = await claimDailyCredits("codebuddy");
        return res?.results?.codebuddy?.message || "WorkBuddy 每日额度领取完成";
      }),
    );
    disposables.push(
      orca.commands.register("claimDoubaoDaily", async () => {
        const res = await claimDailyCredits("doubao");
        return res?.results?.doubao?.message || "豆包每日额度领取完成";
      }),
    );
  }

  // Register panel RPC handlers synchronously
  if (orca?.panels?.handle) {
    disposables.push(
      orca.panels.handle("quota.get", async (input) => {
        const forceRefresh = Boolean(input?.forceRefresh);
        const preview = Boolean(input?.preview);
        const [snapshot, hud] = await Promise.all([
          fetchQuotaPayload({ forceRefresh, preview }),
          refreshHudStatusState(),
        ]);
        return { snapshot, hud, ringConfig: currentRingSlots };
      }),
    );
    disposables.push(
      orca.panels.handle("rings.get", async () => {
        if (ringInitPromise) await ringInitPromise.catch(() => {});
        return { slots: currentRingSlots };
      }),
    );
    disposables.push(
      orca.panels.handle("rings.set", async (input) => {
        const slots = await updateRingConfig(input?.slots, { syncToSettings: true });
        return { slots };
      }),
    );
    disposables.push(
      orca.panels.handle("credits.get", async () => {
        if (creditInitPromise) await creditInitPromise.catch(() => {});
        return {
          config: currentCreditConfig,
          cache: currentCreditCache,
          dailyClaim: currentDailyClaim,
          presets: CREDIT_PROVIDER_PRESETS,
        };
      }),
    );
    disposables.push(
      orca.panels.handle("credits.saveConfig", async (input) => {
        return updateCreditConfig(input?.providerId, input?.patch, { syncToSettings: true });
      }),
    );
    disposables.push(
      orca.panels.handle("credits.login", async (input) => {
        if (creditInitPromise) await creditInitPromise.catch(() => {});
        const providerId = input?.providerId;
        if (!CREDIT_PROVIDER_PRESETS[providerId]) {
          return { ok: false, error: "未知积分平台" };
        }
        return openCreditLoginFn(providerId, currentCreditConfig[providerId], { env });
      }),
    );
    disposables.push(
      orca.panels.handle("credits.refresh", async (input) => {
        return refreshCredits(input?.providerId || "all");
      }),
    );
    disposables.push(
      orca.panels.handle("credits.claimDaily", async (input) => {
        return claimDailyCredits(input?.providerId || "all");
      }),
    );
    disposables.push(
      orca.panels.handle("hud.status", async () => {
        const hud = await refreshHudStatusState();
        return { hud, activeRuns: workingEntries.size };
      }),
    );
    disposables.push(
      orca.panels.handle("hud.toggle", async () => {
        const hud = await toggleHud();
        return { hud, activeRuns: workingEntries.size };
      }),
    );
    disposables.push(
      orca.panels.handle("hud.open", async () => {
        const hud = await runStartHud({ persistDesired: true });
        return { hud, activeRuns: workingEntries.size };
      }),
    );
    disposables.push(
      orca.panels.handle("hud.close", async () => {
        const hud = await runStopHud({ persistDesired: true });
        return { hud, activeRuns: workingEntries.size };
      }),
    );
  }

  // Subscribe to native Orca agent & workspace events
  if (orca?.events?.on) {
    disposables.push(
      orca.events.on("agent.status.changed", (ev) => {
        if (disposed || !ev) return;
        const workspaceId = ev.workspaceId || ev.workspaceListId || null;
        const key =
          ev.paneKey ||
          ev.terminalId ||
          ev.sessionId ||
          (workspaceId ? `ws:${workspaceId}` : null);
        if (!key) return;

        if (!key.startsWith("ws:")) {
          clearCoarseWorkspaceEntries(ev.workspaceId || null, ev.workspaceListId || null);
        }

        if (ev.state === "working") {
          workingEntries.set(key, { ts: Date.now(), workspaceId });
        } else {
          const hadKey = workingEntries.has(key);
          workingEntries.delete(key);
          if (hadKey && workingEntries.size === 0) {
            const nowMs = Date.now();
            const dueProviders = Object.keys(CREDIT_PROVIDER_PRESETS).filter((pid) => {
              const entry = currentCreditCache[pid];
              if (!entry || entry.status !== "ok") return false;
              const lastMs = Date.parse(entry.checkedAt || "");
              return !Number.isFinite(lastMs) || nowMs - lastMs >= 120_000;
            });
            if (dueProviders.length > 0 && !creditRefreshInFlight) {
              for (const pid of dueProviders) {
                void refreshCredits(pid);
              }
            }
          }
        }

        syncActivityFile();
        void refreshStatusBar();
      }),
    );

    disposables.push(
      orca.events.on("workspace.changed", () => {
        if (disposed) return;
        void seedWorkingAgents();
      }),
    );
  }

  if (orca?.settings?.onDidChange) {
    disposables.push(
      orca.settings.onDidChange(({ key }) => {
        if (disposed || !key) return;
        if (key.startsWith("ringSlot")) {
          const idx = Number(key.replace("ringSlot", "")) - 1;
          if (!Number.isInteger(idx) || idx < 0 || idx > 3) return;
          void Promise.resolve(orca.settings.get(key)).then((val) => {
            if (disposed || typeof val !== "string" || !val.trim()) return;
            const next = [...currentRingSlots];
            next[idx] = val.trim();
            void updateRingConfig(next, { syncToSettings: false });
          });
          return;
        }
        for (const [providerId, keys] of Object.entries(CREDIT_SETTING_KEYS)) {
          const entry = Object.entries(keys).find(([, sKey]) => sKey === key);
          if (!entry) continue;
          const [field] = entry;
          void Promise.resolve(orca.settings.get(key)).then((val) => {
            if (disposed || val === undefined || val === null) return;
            void updateCreditConfig(providerId, { [field]: val }, { syncToSettings: false });
          });
          return;
        }
      }),
    );
  }

  // Keep long-running task timestamps fresh, sync status bar, and softly refresh logged-in credit providers
  heartbeatTimer = setInterval(() => {
    if (disposed) return;
    if (workingEntries.size > 0) {
      const now = Date.now();
      for (const entry of workingEntries.values()) {
        entry.ts = now;
      }
      syncActivityFile();
    }
    void refreshHudStatusState().then((hud) => {
      void refreshStatusBar(hud.running);
    });
    if (!creditRefreshInFlight) {
      const nowMs = Date.now();
      for (const pid of Object.keys(CREDIT_PROVIDER_PRESETS)) {
        const cfg = currentCreditConfig[pid];
        const entry = currentCreditCache[pid];
        if (!cfg || cfg.enabled === false) continue;
        if (!entry || entry.status !== "ok") continue;
        const intervalMs = Math.max(1, cfg.refreshIntervalMin || 10) * 60_000;
        const lastMs = Date.parse(entry.checkedAt || "");
        if (Number.isFinite(lastMs) && nowMs - lastMs >= intervalMs) {
          void refreshCredits(pid);
          break;
        }
      }
    }
  }, 30_000);
  heartbeatTimer.unref?.();

  async function initAsync() {
    await seedWorkingAgents();
    if (creditInitPromise) {
      await creditInitPromise.catch(() => {});
    }
    await refreshCreditStatusBarItems();

    let autoLaunch = true;
    try {
      const val = await orca?.settings?.get?.("autoLaunchHud");
      if (val === false) autoLaunch = false;
    } catch {
      autoLaunch = true;
    }

    if (
      autoLaunch &&
      env.NAIWA_NO_AUTO_START !== "1" &&
      readDesiredHudOpen(paths.stateFile)
    ) {
      try {
        const res = await runStartHud({ persistDesired: false });
        if (res.error) {
          logInfo(`Auto-restore HUD failed: ${res.error}`);
        }
      } catch (err) {
        logInfo(`Auto-restore HUD error: ${err?.message || String(err)}`);
      }
    } else {
      await refreshStatusBar();
    }
  }

  ringInitPromise = loadRingConfigFromSettings();
  creditInitPromise = loadCreditConfigFromSettings();
  void initAsync();

  const runtime = {
    async cleanup() {
      if (disposed) return;
      disposed = true;
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      for (const d of disposables.splice(0)) {
        try {
          d?.dispose?.();
        } catch {
          // Ignore dispose failure
        }
      }
      workingEntries.clear();
      syncActivityFile();
      try {
        await stopHudFn({
          persistDesired: false,
          ...getEnvBaseOptions(env),
          baseDir,
          platform,
        });
      } catch {
        // Ignore stop failure during deactivate
      }
    },
    getWorkingCount: () => workingEntries.size,
    getLastSnapshot: () => lastSnapshot,
    getPaths: () => paths,
  };

  activeRuntime = runtime;
  return runtime;
}

export async function deactivate() {
  const current = activeRuntime;
  activeRuntime = null;
  if (current) {
    await current.cleanup();
  }
}

export { getDemoSnapshot };
