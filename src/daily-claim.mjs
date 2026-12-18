import { execFile } from "node:child_process";
import fsSync from "node:fs";
import { promisify } from "node:util";
import {
  CREDIT_PROVIDER_PRESETS,
  findOrcaBinary,
  getLocalDateKey,
  isClaimedToday,
  unwrapOrcaResult,
  writeAtomicSync,
} from "./credit-providers.mjs";

const execFileAsync = promisify(execFile);

export const DAILY_CLAIM_APPS = {
  codebuddy: {
    id: "codebuddy",
    name: "WorkBuddy",
    bundleId: "com.tencent.workbuddy.mac",
  },
  doubao: {
    id: "doubao",
    name: "豆包",
    bundleId: "com.bot.pc.doubao",
  },
};

export { getLocalDateKey, isClaimedToday };

/**
 * Load persisted daily claim records keyed by provider ID.
 */
export function readDailyClaimState(filePath) {
  if (!filePath) return {};
  try {
    const parsed = JSON.parse(fsSync.readFileSync(filePath, "utf8"));
    const entries = parsed?.entries && typeof parsed.entries === "object" ? parsed.entries : parsed;
    if (!entries || typeof entries !== "object") return {};
    const out = {};
    for (const pid of Object.keys(CREDIT_PROVIDER_PRESETS)) {
      if (entries[pid] && typeof entries[pid] === "object") {
        out[pid] = entries[pid];
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Atomically persist daily claim state records.
 */
export function writeDailyClaimState(filePath, entries) {
  if (!filePath) return entries || {};
  try {
    writeAtomicSync(
      filePath,
      `${JSON.stringify({ version: 1, entries: entries || {}, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    );
  } catch {
    // Best-effort state persistence
  }
  return entries || {};
}

/**
 * Find the first non-disabled element index matching `regex` from an accessibility tree snapshot.
 */
export function parseElementIndexFromTree(treeText, regex) {
  if (typeof treeText !== "string" || !treeText || !(regex instanceof RegExp)) {
    return null;
  }
  const lines = treeText.split(/\r?\n/);
  for (const line of lines) {
    if (line.includes("(disabled)")) continue;
    const match = line.match(regex);
    if (match && match[1] !== undefined) {
      const idx = Number(match[1]);
      if (Number.isInteger(idx) && idx >= 0) {
        return idx;
      }
    }
  }
  return null;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAccessibilityError(err) {
  const text = `${err?.message || ""}\n${err?.stderr || ""}\n${err?.stdout || ""}`;
  return /accessibility_error|Accessibility|辅助功能/i.test(text);
}

async function runOrcaComputer(execFileFn, orcaBin, args, execOpts) {
  const { stdout } = await execFileFn(orcaBin, ["computer", ...args, "--json"], execOpts);
  return unwrapOrcaResult(stdout);
}

async function ensureAppRunning(bundleId, { execFileFn, orcaBin, sleepFn, execOpts }) {
  try {
    const appsRes = await runOrcaComputer(execFileFn, orcaBin, ["list-apps"], execOpts);
    const apps = Array.isArray(appsRes?.apps) ? appsRes.apps : [];
    const running = apps.some((a) => a?.bundleId === bundleId && a.isRunning);
    if (running) {
      const st = await runOrcaComputer(
        execFileFn,
        orcaBin,
        ["get-app-state", "--app", bundleId, "--no-screenshot"],
        execOpts,
      );
      return st?.snapshot || null;
    }
  } catch (err) {
    if (isAccessibilityError(err)) throw err;
  }

  // Launch in background (-g preserves user focus) if not currently running
  try {
    await execFileFn("open", ["-g", "-b", bundleId], execOpts);
  } catch {
    return null;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await sleepFn(1500);
    try {
      const st = await runOrcaComputer(
        execFileFn,
        orcaBin,
        ["get-app-state", "--app", bundleId, "--no-screenshot"],
        execOpts,
      );
      if (st?.snapshot) {
        return st.snapshot;
      }
    } catch (err) {
      if (isAccessibilityError(err)) throw err;
    }
  }

  return null;
}

async function claimWorkBuddyDaily(appMeta, ctx) {
  const { execFileFn, orcaBin, sleepFn, execOpts, date, nowIso } = ctx;
  const bundleId = appMeta.bundleId;
  let snap = await ensureAppRunning(bundleId, ctx);
  if (!snap) {
    return {
      provider: "codebuddy",
      date,
      status: "app_not_running",
      claimedAt: nowIso,
      deltaCredits: null,
      message: `未检测到正在运行的 ${appMeta.name} 客户端，请先打开 ${appMeta.name} 桌面应用后重试。`,
    };
  }

  const refreshState = async () => {
    const st = await runOrcaComputer(
      execFileFn,
      orcaBin,
      ["get-app-state", "--app", bundleId, "--no-screenshot"],
      execOpts,
    );
    if (st?.snapshot) {
      snap = st.snapshot;
      return String(snap.treeText || "");
    }
    return String(snap.treeText || "");
  };

  let treeText = String(snap.treeText || "");

  // Close any blocking modal (e.g. 成长计划) before clicking main-page bottom-left avatar
  if (treeText.includes("container 成长计划")) {
    const closeIdx = parseElementIndexFromTree(treeText, /^\s*(\d+)\s+button\s+关闭$/m);
    if (closeIdx !== null) {
      await runOrcaComputer(
        execFileFn,
        orcaBin,
        ["click", "--app", bundleId, "--element-index", String(closeIdx), "--no-screenshot"],
        execOpts,
      ).catch(() => {});
      await sleepFn(500);
      treeText = await refreshState();
    }
  }

  const isGasStationVisible = (txt) => /Buddy加油站.*每日可领|每日可领.*积分/i.test(txt);

  if (!isGasStationVisible(treeText)) {
    let gasBtnIdx = parseElementIndexFromTree(treeText, /^\s*(\d+)\s+button\s+.*Buddy加油站/im);

    if (gasBtnIdx === null) {
      // Open bottom-left avatar menu in background (avoid popup-button element-index click restriction)
      const win = snap.window || { width: 800, height: 865 };
      const avatarX = 72;
      const avatarY = Math.max(20, Math.round((Number(win.height) || 865) - 28));
      const clickRes = await runOrcaComputer(
        execFileFn,
        orcaBin,
        [
          "click",
          "--app",
          bundleId,
          "--x",
          String(avatarX),
          "--y",
          String(avatarY),
          "--no-screenshot",
          "--full-tree",
        ],
        execOpts,
      );
      await sleepFn(500);
      if (clickRes?.snapshot?.treeText) {
        snap = clickRes.snapshot;
        treeText = String(snap.treeText || "");
      } else {
        treeText = await refreshState();
      }
      gasBtnIdx = parseElementIndexFromTree(treeText, /^\s*(\d+)\s+button\s+.*Buddy加油站/im);
    }

    if (gasBtnIdx === null) {
      return {
        provider: "codebuddy",
        date,
        status: "opened_for_manual",
        claimedAt: nowIso,
        deltaCredits: null,
        message: "未在 WorkBuddy 主页头像菜单中找到「Buddy加油站」，请确认已登录 WorkBuddy 客户端后重试。",
      };
    }

    await runOrcaComputer(
      execFileFn,
      orcaBin,
      ["click", "--app", bundleId, "--element-index", String(gasBtnIdx), "--no-screenshot"],
      execOpts,
    );
    await sleepFn(1000);
    treeText = await refreshState();
  }

  if (/验证码|安全验证|滑块|拼图|人机验证/.test(treeText)) {
    return {
      provider: "codebuddy",
      date,
      status: "opened_for_manual",
      claimedAt: nowIso,
      deltaCredits: null,
      message: "WorkBuddy「Buddy加油站」需要安全验证，请在客户端中手动完成领取。",
    };
  }

  const claimBtnIdx = parseElementIndexFromTree(
    treeText,
    /^\s*(\d+)\s+button\s+(?!.*(?:已领取|今日已领)).*(?:立即领取|免费领取|领取积分|马上领取|一键领取|领取)/m,
  );
  if (claimBtnIdx !== null) {
    await runOrcaComputer(
      execFileFn,
      orcaBin,
      ["click", "--app", bundleId, "--element-index", String(claimBtnIdx), "--no-screenshot"],
      execOpts,
    );
    await sleepFn(1500);
    await refreshState().catch(() => {});

    return {
      provider: "codebuddy",
      date,
      status: "claimed",
      claimedAt: nowIso,
      deltaCredits: null,
      message: "已在后台触发 WorkBuddy「Buddy加油站」每日积分领取，正在自动刷新积分...",
    };
  }

  if (/今日已领取|已领取/.test(treeText)) {
    return {
      provider: "codebuddy",
      date,
      status: "already_claimed",
      claimedAt: nowIso,
      deltaCredits: 0,
      message: "WorkBuddy「Buddy加油站」今日 100 积分已领取。",
    };
  }

  return {
    provider: "codebuddy",
    date,
    status: "opened_for_manual",
    claimedAt: nowIso,
    deltaCredits: null,
    message: "已打开 WorkBuddy「Buddy加油站」，但未检测到可点击的领取按钮，请在客户端内确认。",
  };
}

async function claimDoubaoDaily(appMeta, ctx) {
  const { execFileFn, orcaBin, sleepFn, execOpts, date, nowIso } = ctx;
  const bundleId = appMeta.bundleId;
  let snap = await ensureAppRunning(bundleId, ctx);
  if (!snap) {
    return {
      provider: "doubao",
      date,
      status: "app_not_running",
      claimedAt: nowIso,
      deltaCredits: null,
      message: `未检测到正在运行的 ${appMeta.name} 客户端，请先打开 ${appMeta.name} 桌面应用后重试。`,
    };
  }

  let treeText = String(snap.treeText || "");
  const rewardTabIdx = parseElementIndexFromTree(
    treeText,
    /^\s*(\d+)\s+(?:sortable|tab)\s+(?!.*\(selected\)).*(?:免费用豆包工作|每日|签到|领额度)/m,
  );
  if (rewardTabIdx !== null) {
    await runOrcaComputer(
      execFileFn,
      orcaBin,
      ["click", "--app", bundleId, "--element-index", String(rewardTabIdx), "--no-screenshot"],
      execOpts,
    );
    await sleepFn(1200);
    const st = await runOrcaComputer(
      execFileFn,
      orcaBin,
      ["get-app-state", "--app", bundleId, "--no-screenshot"],
      execOpts,
    );
    if (st?.snapshot) {
      snap = st.snapshot;
      treeText = String(snap.treeText || "");
    }
  }

  if (treeText.includes("该页面暂时不可用")) {
    const reloadIdx = parseElementIndexFromTree(
      treeText,
      /^\s*(\d+)\s+button\s+.*刷新页面/m,
    );
    if (reloadIdx !== null) {
      await runOrcaComputer(
        execFileFn,
        orcaBin,
        ["click", "--app", bundleId, "--element-index", String(reloadIdx), "--no-screenshot"],
        execOpts,
      );
      await sleepFn(2000);
      const st = await runOrcaComputer(
        execFileFn,
        orcaBin,
        ["get-app-state", "--app", bundleId, "--no-screenshot"],
        execOpts,
      );
      if (st?.snapshot) {
        snap = st.snapshot;
        treeText = String(snap.treeText || "");
      }
    }
    if (treeText.includes("该页面暂时不可用")) {
      return {
        provider: "doubao",
        date,
        status: "opened_for_manual",
        claimedAt: nowIso,
        deltaCredits: null,
        message: "豆包客户端「免费用豆包工作」活动页当前显示暂时不可用（请先在豆包客户端完成更新或重新打开活动页）。",
      };
    }
  }

  if (/验证码|安全验证|滑块|拼图|人机验证/.test(treeText)) {
    return {
      provider: "doubao",
      date,
      status: "opened_for_manual",
      claimedAt: nowIso,
      deltaCredits: null,
      message: "豆包活动页需要安全验证，请在豆包客户端中手动完成领取。",
    };
  }

  const claimBtnIdx = parseElementIndexFromTree(
    treeText,
    /^\s*(\d+)\s+button\s+(?!.*已领取).*(?:立即领取|领取额度|免费领取|立即签到|每日签到|签到领|领取礼物|领取)/m,
  );
  if (claimBtnIdx !== null) {
    await runOrcaComputer(
      execFileFn,
      orcaBin,
      ["click", "--app", bundleId, "--element-index", String(claimBtnIdx), "--no-screenshot"],
      execOpts,
    );
    await sleepFn(1500);
    await runOrcaComputer(
      execFileFn,
      orcaBin,
      ["get-app-state", "--app", bundleId, "--no-screenshot"],
      execOpts,
    ).catch(() => {});

    return {
      provider: "doubao",
      date,
      status: "claimed",
      claimedAt: nowIso,
      deltaCredits: null,
      message: "已在后台触发豆包每日额度领取，正在刷新最新余额。",
    };
  }

  if (/已领取|今日已领|明日再来|已签到/.test(treeText)) {
    return {
      provider: "doubao",
      date,
      status: "already_claimed",
      claimedAt: nowIso,
      deltaCredits: 0,
      message: "豆包今日每日额度已领取。",
    };
  }

  return {
    provider: "doubao",
    date,
    status: "opened_for_manual",
    claimedAt: nowIso,
    deltaCredits: null,
    message: "未在豆包客户端当前界面检测到可点击的领取按钮，请确认已在豆包客户端打开每日活动页。",
  };
}

/**
 * Trigger daily bonus claim in background for WorkBuddy (`codebuddy`) or Doubao (`doubao`) via `orca computer`.
 */
export async function claimDailyProviderViaOrcaComputer(providerId, options = {}) {
  const execFileFn = options.execFileFn || execFileAsync;
  const findOrcaFn = options.findOrcaBinaryFn || findOrcaBinary;
  const sleepFn = options.sleepFn || defaultSleep;
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const nowMs = typeof options.nowFn === "function" ? options.nowFn() : Date.now();
  const date = getLocalDateKey(nowMs);
  const nowIso = new Date(nowMs).toISOString();

  const appMeta = DAILY_CLAIM_APPS[providerId];
  if (!appMeta) {
    return {
      provider: providerId,
      date,
      status: "error",
      claimedAt: nowIso,
      deltaCredits: null,
      message: `不支持的每日领取平台: ${providerId}`,
    };
  }

  if (platform !== "darwin") {
    return {
      provider: providerId,
      date,
      status: "unsupported_platform",
      claimedAt: nowIso,
      deltaCredits: null,
      message: "当前仅 macOS 支持后台自动点击客户端领取，请手动在客户端领取后点击刷新。",
    };
  }

  const orcaBin = findOrcaFn(env, platform);
  if (!orcaBin) {
    return {
      provider: providerId,
      date,
      status: "error",
      claimedAt: nowIso,
      deltaCredits: null,
      message: "未检测到 `orca` CLI，无法在后台驱动桌面客户端领取每日额度。",
    };
  }

  const execOpts = {
    timeout: 20_000,
    maxBuffer: 4 * 1024 * 1024,
    env,
    windowsHide: true,
  };
  const ctx = { execFileFn, orcaBin, sleepFn, env, execOpts, date, nowIso };

  try {
    if (providerId === "codebuddy") {
      return await claimWorkBuddyDaily(appMeta, ctx);
    }
    return await claimDoubaoDaily(appMeta, ctx);
  } catch (err) {
    if (isAccessibilityError(err)) {
      return {
        provider: providerId,
        date,
        status: "error",
        claimedAt: nowIso,
        deltaCredits: null,
        message: "需要授予 Orca macOS 辅助功能（Accessibility）权限才能后台操作桌面客户端。",
      };
    }
    return {
      provider: providerId,
      date,
      status: "error",
      claimedAt: nowIso,
      deltaCredits: null,
      message: `每日额度领取失败: ${err?.message || String(err)}`,
    };
  }
}
