import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  creditEntryToQuotaBucket,
  extractCreditsFromPageData,
  resolveCreditProviderUrl,
} from "../src/credit-providers.mjs";
import {
  analyzeQuotaHistory,
  createHistoryStore,
  getDemoHistory,
} from "../src/history-store.mjs";
import {
  buildHudChildEnv,
  findNodeBinary,
  resolveHudPaths,
  startFloatingHud,
  stopFloatingHud,
  writeActivitySnapshot,
} from "../src/hud-manager.mjs";
import {
  evaluateQuotaVisualState,
  formatGaugeTooltip,
  mapBucketsToFourGauges,
  mergeSnapshotWithFallback,
  SLOT_DEFAULTS,
} from "../src/hud/hud-core.mjs";
import activateWorker, { deactivate as deactivateWorker } from "../src/orca-worker.mjs";
import {
  createQuotaProvider,
  findAgyBinary,
  formatQuotaSummaryText,
  getDemoSnapshot,
  parseOrcaAccountListPayload,
  parseQuotaPayload,
} from "../src/quota-provider.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const pluginDir = path.join(rootDir, "naiwa-pet");

test("NaiWa Pet Orca plugin manifest, built artifacts, panel, and HUD assets conform cleanly", () => {
  const manifestPath = path.join(pluginDir, "orca-plugin.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifestVersion, 2);
  assert.equal(manifest.execution, "trusted-worker");
  assert.equal(manifest.id, "naiwa-pet");
  assert.equal(manifest.name, "NaiWa Pet");
  assert.equal(manifest.publisher, undefined);
  assert.equal(manifest.main, "dist/worker.mjs");
  const capKinds = manifest.capabilities.map((c) => c.kind);
  assert.ok(capKinds.includes("agent:read"));
  assert.ok(capKinds.includes("workspace:read"));
  assert.ok(capKinds.includes("storage:own"));
  assert.ok(capKinds.includes("settings:own"));

  assert.equal(manifest.contributes.panels[0].id, "quota");
  assert.equal(manifest.contributes.panels[0].entry, "dist/panel.html");
  assert.equal(manifest.contributes.panels[0].ui, "html");
  assert.equal(manifest.contributes.statusBarItems[0].id, "pet-toggle");
  assert.equal(manifest.contributes.statusBarItems[0].command, "toggleHud");

  const settingKeys = manifest.contributes.settings.map((s) => s.key);
  for (const k of [
    "autoLaunchHud",
    "ringSlot1",
    "ringSlot2",
    "ringSlot3",
    "ringSlot4",
    "codebuddyRegion",
    "codebuddyCustomUrl",
    "codebuddyMaxBaseline",
    "codebuddyLowAlert",
    "doubaoRegion",
    "doubaoCustomUrl",
    "doubaoMaxBaseline",
    "doubaoLowAlert",
  ]) {
    assert.ok(settingKeys.includes(k), `Missing setting ${k}`);
  }
  for (const setting of manifest.contributes.settings) {
    if (Array.isArray(setting.enum)) {
      assert.equal(
        setting.enum.length,
        setting.enumLabels.length,
        `enum/enumLabels length mismatch for ${setting.key}`,
      );
    }
  }
  assert.ok(fs.existsSync(path.join(rootDir, "SHARED_CHANGELOG.md")), "SHARED_CHANGELOG.md must exist");

  const logoPath = path.join(pluginDir, manifest.icon);
  assert.ok(fs.existsSync(logoPath), "Logo file must exist");

  const hudBinName = process.platform === "win32" ? "quota-hud.exe" : "quota-hud";
  for (const artifact of ["worker.mjs", "quota-fetcher.cjs", "panel.html", "hud.html", hudBinName]) {
    assert.ok(fs.existsSync(path.join(pluginDir, "dist", artifact)), `Missing dist/${artifact}`);
  }
  if (process.platform !== "win32") {
    fs.accessSync(path.join(pluginDir, "dist", hudBinName), fs.constants.X_OK);
  }

  const panelHtml = fs.readFileSync(path.join(pluginDir, "dist", "panel.html"), "utf8");
  assert.match(panelHtml, /NaiWa Pet/);
  assert.match(panelHtml, /qm-hud-btn/);
  assert.match(panelHtml, /orca\.plugin\.request/);

  // Verify macOS & Windows HUD source projects exist
  assert.ok(fs.existsSync(path.join(rootDir, "src", "hud", "mac", "QuotaHud.swift")));
  const winCsproj = fs.readFileSync(path.join(rootDir, "src", "hud", "win", "QuotaHudWin.csproj"), "utf8");
  assert.match(winCsproj, /Microsoft\.Web\.WebView2/);

  const petSpriteDir = path.join(rootDir, "src", "hud", "pet");
  for (const name of [
    "idle_stand.png",
    "idle_blink.png",
    "idle_side.png",
    "idle_laugh_1.png",
    "idle_laugh_2.png",
    "idle_laugh_3.png",
    "idle_laugh_4.png",
    "idle_laugh_5.png",
    "idle_dance_1.png",
    "idle_dance_2.png",
    "idle_dance_3.png",
    "idle_dance_4.png",
    "idle_dance_5.png",
    "idle_dance_6.png",
    "idle_kungfu.png",
    "idle_zen.png",
    "idle_arms.png",
    "idle_redhead.png",
    "idle_drag.png",
    "idle_weak_1.png",
    "idle_weak_2.png",
    "idle_weak_drag.png",
    "suit_transition.png",
    "suit_stand.png",
    "suit_side.png",
    "suit_drag.png",
    "suit_weak_drag.png",
    "suit_dead.png",
    "suit_dead_dizzy.png",
    "suit_dead_fall.png",
    "suit_dead_getup.png",
    "work_type_1.png",
    "work_type_2.png",
    "work_weak_1.png",
    "work_weak_2.png",
    "work_annoyed.png",
    "work_annoyed_2.png",
    "work_redhead.png",
    "work_redhead_2.png",
  ]) {
    assert.ok(fs.existsSync(path.join(petSpriteDir, name)), `Missing pet sprite: ${name}`);
  }

  const hudHtml = fs.readFileSync(path.join(pluginDir, "dist", "hud.html"), "utf8");
  assert.match(hudHtml, /hud-gauge-svg/);
  assert.match(hudHtml, /__setPetState/);
  assert.match(hudHtml, /__setHostPointer/);
  assert.match(hudHtml, /__setHudScale/);
  assert.match(hudHtml, /__setHudPaused/);
  assert.match(hudHtml, /__setPetDragging/);
  assert.match(hudHtml, /__setPetDragVelocity/);
  assert.match(hudHtml, /__setDemoWorking/);
  assert.match(hudHtml, /__setDemoWeak/);
  assert.match(hudHtml, /__setDemoDead/);
  assert.match(hudHtml, /__setLowThreshold/);
  assert.match(hudHtml, /mergeSnapshotWithFallback/);
  assert.equal((hudHtml.match(/class="hud-gauge /g) || []).length, 4);
  assert.ok(Buffer.byteLength(hudHtml, "utf8") < 3 * 1024 * 1024);
});

test("history-store records samples with deduplication and estimates burn rate & ETA", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nw-hist-test-"));
  const histFile = path.join(tempDir, "history.json");
  let fakeNow = 1_700_000_000_000;

  try {
    const store = createHistoryStore({
      filePath: histFile,
      nowFn: () => fakeNow,
    });

    store.recordSnapshot({
      status: "ok",
      isDemo: false,
      quotas: [{ id: "gemini-5h", remainingPercent: 80, resetAt: "2026-12-09T10:00:00Z" }],
    });

    fakeNow += 30_000;
    store.recordSnapshot({
      status: "ok",
      isDemo: false,
      quotas: [{ id: "gemini-5h", remainingPercent: 80, resetAt: "2026-12-09T10:00:00Z" }],
    });

    fakeNow += 30 * 60 * 1000;
    store.recordSnapshot({
      status: "ok",
      isDemo: false,
      quotas: [{ id: "gemini-5h", remainingPercent: 70, resetAt: "2026-12-09T10:00:00Z" }],
    });

    const summary = store.getTrendSummary([
      { id: "gemini-5h", remainingPercent: 70, resetAt: "2026-12-09T10:00:00Z" },
    ]);
    assert.equal(summary.sampleCount, 2);
    assert.equal(summary.buckets["gemini-5h"].points.length, 2);
    assert.equal(summary.buckets["gemini-5h"].burnRatePerHour, 19.67);
    assert.match(summary.buckets["gemini-5h"].etaText, /后耗尽/);
    assert.ok(summary.ranges?.["24h"]?.["gemini-5h"]);
    assert.ok(summary.ranges?.["7d"]?.["gemini-5h"]);

    const demoHist = getDemoHistory(fakeNow);
    assert.ok(demoHist.buckets["3p-5h"].etaText);
    assert.ok(demoHist.ranges?.["7d"]?.["3p-5h"]);
    assert.ok(analyzeQuotaHistory([], []).sampleCount === 0);

    const resetAnalysis = analyzeQuotaHistory(
      [
        { ts: fakeNow - 90 * 60_000, buckets: { "gemini-5h": { pct: 100 } } },
        { ts: fakeNow - 60 * 60_000, buckets: { "gemini-5h": { pct: 50 } } },
        { ts: fakeNow - 30 * 60_000, buckets: { "gemini-5h": { pct: 80 } } },
        { ts: fakeNow, buckets: { "gemini-5h": { pct: 60 } } },
      ],
      [{ id: "gemini-5h", remainingPercent: 60, resetAt: new Date(fakeNow + 45 * 60_000).toISOString() }],
      fakeNow,
    );
    assert.equal(resetAnalysis.buckets["gemini-5h"].burnRatePerHour, 40);
    assert.equal(resetAnalysis.buckets["gemini-5h"].willExhaustBeforeReset, false);
    assert.equal(resetAnalysis.buckets["gemini-5h"].etaText, "重置前不会耗尽");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("parseQuotaPayload safely parses nested JSON, array JSON, agy v1.5.26 schema, and plain text", () => {
  const nestedJson = JSON.stringify({
    plan: "Google AI Pro",
    aiCredits: { remaining: 38, used: 12, total: 50 },
    quotas: [
      {
        modelGroup: "Gemini 4 Pro / Neon",
        window: "5h",
        remainingPercent: 82,
        resetAt: "2026-12-08T14:00:00Z",
      },
      {
        name: "Gemini 4 Hydrogen",
        period: "Weekly",
        usedPercent: 25,
        reset_at: null,
      },
      {
        id: "partner-bucket",
        remaining: 3,
        total: 10,
      },
      null,
    ],
  });

  const parsedNested = parseQuotaPayload(nestedJson, "json");
  assert.equal(parsedNested.format, "json");
  assert.equal(parsedNested.plan, "Google AI Pro");
  assert.deepEqual(parsedNested.credits, { remaining: 38, used: 12, total: 50, raw: null });
  assert.equal(parsedNested.quotas.length, 3);
  assert.equal(parsedNested.quotas[0].remainingPercent, 82);
  assert.equal(parsedNested.quotas[1].remainingPercent, 75);
  assert.equal(parsedNested.quotas[2].remainingPercent, 30);

  const agyPayload = JSON.stringify({
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            buckets: [
              {
                id: "gemini-weekly",
                window: "weekly",
                remaining_fraction: 0.97438,
                reset_time: "2026-12-15T09:23:28Z",
              },
              {
                id: "gemini-5h",
                window: "5h",
                remaining_fraction: 0.89753,
                reset_time: "2026-12-08T14:23:28Z",
              },
            ],
          },
          {
            name: "Claude and GPT models",
            buckets: [
              {
                id: "3p-weekly",
                window: "weekly",
                remaining_fraction: 1,
                reset_time: "1970-01-01T00:00:00Z",
              },
            ],
          },
        ],
      },
    },
  });

  const parsed = parseQuotaPayload(agyPayload, "json");
  assert.equal(parsed.quotas.length, 3);
  assert.equal(parsed.quotas[0].remainingPercent, 97.4);
  assert.equal(parsed.quotas[1].remainingPercent, 89.8);
  assert.equal(parsed.quotas[2].remainingPercent, 100);
  assert.equal(parsed.quotas[2].resetAt, null);

  const plainText = [
    "\u001b[32mPlan: Google AI Ultra\u001b[0m",
    "AI Credits: 42",
    "Gemini 4 Pro (5h): 68% remaining | resets in 2h 15m",
    "Partner Models (Weekly): 90% used, reset at 2026-12-10T00:00:00Z",
  ].join("\n");

  const parsedText = parseQuotaPayload(plainText, "text");
  assert.equal(parsedText.plan, "Google AI Ultra");
  assert.equal(parsedText.credits?.remaining, 42);
  assert.equal(parsedText.quotas[0].remainingPercent, 68);
  assert.equal(parsedText.quotas[1].remainingPercent, 10);
});

test("createQuotaProvider handles missing CLI, caching, cooldown, and demo preview", async () => {
  const missingProvider = createQuotaProvider({ findBinaryFn: () => null });
  const missingSnap = await missingProvider.getQuota();
  assert.equal(missingSnap.status, "cli_missing");
  assert.match(formatQuotaSummaryText(missingSnap), /未检测到本机 `agy` CLI/);

  const demoSnap = await missingProvider.getQuota({ preview: true });
  assert.equal(demoSnap.isDemo, true);
  assert.ok(getDemoSnapshot().isDemo);

  let fakeTime = 1_700_000_000_000;
  let execCalls = 0;
  const cachedProvider = createQuotaProvider({
    findBinaryFn: () => "/usr/local/bin/agy",
    nowFn: () => fakeTime,
    cacheTtlMs: 30_000,
    minCooldownMs: 10_000,
    execFileFn: async () => {
      execCalls += 1;
      return {
        stdout: JSON.stringify({
          plan: "Google AI Pro",
          quotas: [{ group: "Gemini 4", window: "5h", remainingPercent: 88 }],
        }),
        stderr: "",
      };
    },
  });

  await cachedProvider.getQuota();
  assert.equal(execCalls, 1);

  fakeTime += 4_000;
  const cached = await cachedProvider.getQuota();
  assert.equal(cached.cached, true);
  assert.equal(execCalls, 1);

  const throttled = await cachedProvider.getQuota({ forceRefresh: true });
  assert.equal(throttled.throttled, true);
  assert.equal(execCalls, 1);
});

test("hud-core unifies <= threshold semantics, preserves stale snapshots, and formats credits tooltip", () => {
  const okSnap = {
    status: "ok",
    checkedAt: "2026-12-15T10:30:00.000Z",
    credits: { remaining: 120, total: 500 },
    quotas: [
      { id: "gemini-5h", group: "Gemini", window: "5h", remainingPercent: 15, resetAt: "2026-12-15T14:00:00.000Z" },
      { id: "gemini-weekly", group: "Gemini", window: "Weekly", remainingPercent: 80, resetAt: "2026-12-20T00:00:00.000Z" },
      { id: "3p-5h", group: "Claude", window: "5h", remainingPercent: 50, resetAt: "2026-12-15T14:00:00.000Z" },
      { id: "3p-weekly", group: "Claude", window: "Weekly", remainingPercent: 90, resetAt: "2026-12-20T00:00:00.000Z" },
    ],
  };

  const state15 = mergeSnapshotWithFallback(null, okSnap, 15);
  assert.equal(state15.hasValidSnapshot, true);
  assert.equal(state15.isStale, false);
  assert.deepEqual(state15.alertFlags, [true, false, false, false]);
  assert.equal(state15.isQuotaWeak, true);
  assert.equal(state15.isQuotaDead, false);

  const state10 = evaluateQuotaVisualState(state15.slots, 10);
  assert.deepEqual(state10.alertFlags, [false, false, false, false]);
  assert.equal(state10.isQuotaWeak, false);

  const staleAfterErr = mergeSnapshotWithFallback(state15, { status: "error", quotas: [], message: "network timeout" }, 15);
  assert.equal(staleAfterErr.hasValidSnapshot, true);
  assert.equal(staleAfterErr.isStale, true);
  assert.equal(staleAfterErr.isQuotaWeak, true);
  const tip = formatGaugeTooltip(staleAfterErr.slots[0], {
    isStale: staleAfterErr.isStale,
    lastGoodCheckedAt: staleAfterErr.lastGoodCheckedAt,
    lastErrorMessage: staleAfterErr.lastErrorMessage,
    credits: staleAfterErr.lastGoodCredits,
    nowMs: Date.parse("2026-12-15T10:35:00.000Z"),
  });
  assert.match(tip, /G 5h · 15%/);
  assert.match(tip, /Credits 120\/500/);
  assert.match(tip, /查询失败/);

  const deadSnap = {
    status: "ok",
    quotas: [
      { id: "gemini-5h", remainingPercent: 0, resetAt: "2026-12-15T12:00:00.000Z" },
      { id: "gemini-weekly", remainingPercent: 0, resetAt: "2026-12-20T00:00:00.000Z" },
    ],
  };
  const deadState = mergeSnapshotWithFallback(null, deadSnap, 15);
  assert.equal(deadState.isQuotaDead, true);
  assert.equal(deadState.deadResetAt, "2026-12-20T00:00:00.000Z");
});

test("hud-manager resolves Orca targets, filters env, finds real node binary, and handles bad HUD binary", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nw-hud-mgr-"));
  const fakeBinDir = path.join(tempDir, "bin");
  fs.mkdirSync(fakeBinDir, { recursive: true });
  const agyCmdPath = path.join(fakeBinDir, "agy.cmd");
  fs.writeFileSync(agyCmdPath, "@echo off\r\n");

  const fakeNodePath = path.join(fakeBinDir, "node");
  fs.writeFileSync(fakeNodePath, "#!/bin/sh\n");
  if (process.platform !== "win32") {
    fs.chmodSync(fakeNodePath, 0o755);
  }

  try {
    const foundAgy = findAgyBinary(
      { Path: `${path.join(tempDir, "missing")};${fakeBinDir}`, USERPROFILE: tempDir },
      "win32",
    );
    assert.equal(path.normalize(foundAgy), path.normalize(agyCmdPath));

    if (process.platform !== "win32") {
      const resolvedNode = findNodeBinary(
        { PATH: fakeBinDir },
        "darwin",
        "/Applications/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper",
      );
      assert.equal(resolvedNode, fakeNodePath);
    }

    const orcaPaths = resolveHudPaths({ PLUGIN_DATA: tempDir }, "darwin", "/tmp/naiwa-dist");
    assert.equal(orcaPaths.targetBundleId, "com.stablyai.orca");
    assert.equal(orcaPaths.targetProcessName, "Orca");
    assert.equal(orcaPaths.hudBin, "/tmp/naiwa-dist/quota-hud");

    const winPaths = resolveHudPaths(
      { PLUGIN_DATA: tempDir, QUOTA_HUD_BIN: "C:\\plugins\\naiwa-pet\\dist\\quota-hud" },
      "win32",
    );
    assert.equal(winPaths.hudBin, "C:\\plugins\\naiwa-pet\\dist\\quota-hud.exe");
    assert.equal(winPaths.targetProcessName, "Orca");

    const filtered = buildHudChildEnv({
      PATH: "/usr/bin",
      HOME: "/tmp/home",
      ANTIGRAVITY_CSRF_TOKEN: "tok",
      QUOTA_HUD_REFRESH_SEC: "300",
      NAIWA_DATA_DIR: tempDir,
      AWS_SECRET_ACCESS_KEY: "should-not-leak",
      OPENAI_API_KEY: "should-not-leak",
    });
    assert.equal(filtered.PATH, "/usr/bin");
    assert.equal(filtered.NAIWA_DATA_DIR, tempDir);
    assert.equal(filtered.AWS_SECRET_ACCESS_KEY, undefined);
    assert.equal(filtered.OPENAI_API_KEY, undefined);

    const actFile = path.join(tempDir, "activity.json");
    writeActivitySnapshot(actFile, new Map([["pane-1", 12345]]));
    const actData = JSON.parse(fs.readFileSync(actFile, "utf8"));
    assert.equal(actData.source, "orca");
    assert.equal(actData.active["pane-1"], 12345);

    const badBin = path.join(tempDir, process.platform === "win32" ? "quota-hud.exe" : "quota-hud");
    fs.writeFileSync(badBin, "not-an-executable");
    if (process.platform !== "win32") {
      fs.chmodSync(badBin, 0o644);
    }
    const res = await startFloatingHud({
      persistDesired: false,
      env: {
        PLUGIN_DATA: tempDir,
        QUOTA_HUD_BIN: badBin,
        QUOTA_HUD_PID_FILE: path.join(tempDir, "hud.pid"),
        QUOTA_HUD_STATE_FILE: path.join(tempDir, "hud-state.json"),
        QUOTA_HUD_ACTIVITY_FILE: actFile,
      },
    });
    assert.equal(res.running, false);
    assert.ok(res.error && res.error.length > 0);
    const stopRes = await stopFloatingHud({
      env: {
        PLUGIN_DATA: tempDir,
        QUOTA_HUD_PID_FILE: path.join(tempDir, "hud.pid"),
        QUOTA_HUD_STATE_FILE: path.join(tempDir, "hud-state.json"),
      },
    });
    assert.equal(stopRes.running, false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("orca-worker registers commands, syncs agent.status.changed to activity.json, and handles panel RPCs", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nw-worker-test-"));
  const actFile = path.join(tempDir, "activity.json");
  const pidFile = path.join(tempDir, "hud.pid");
  const stateFile = path.join(tempDir, "hud-state.json");
  const histFile = path.join(tempDir, "history.json");

  const commands = new Map();
  const panelHandlers = new Map();
  const eventHandlers = new Map();
  const statusUpdates = [];
  const postedEvents = [];
  let fakeHudRunning = false;

  const mockOrca = {
    log: () => {},
    commands: {
      register(id, fn) {
        commands.set(id, fn);
        return { dispose() {} };
      },
    },
    panels: {
      handle(name, fn) {
        panelHandlers.set(name, fn);
        return { dispose() {} };
      },
      post(event, payload) {
        postedEvents.push({ event, payload });
      },
    },
    events: {
      on(event, fn) {
        eventHandlers.set(event, fn);
        return { dispose() {} };
      },
    },
    settings: {
      async get() {
        return true;
      },
    },
    host: {
      has: () => true,
      async call(method, params) {
        if (method === "workspace.list") {
          return { workspaces: [{ id: "ws-1", status: { state: "done" } }] };
        }
        if (method === "agents.list") {
          return { agents: [] };
        }
        if (method === "workspace.readContext") {
          return { workspaceId: "ws-1" };
        }
        if (method === "statusBar.update") {
          statusUpdates.push(params);
          return { ok: true };
        }
        return {};
      },
    },
  };

  try {
    const runtime = activateWorker(mockOrca, {
      env: {
        PLUGIN_DATA: tempDir,
        QUOTA_HUD_ACTIVITY_FILE: actFile,
        QUOTA_HUD_PID_FILE: pidFile,
        QUOTA_HUD_STATE_FILE: stateFile,
        QUOTA_HISTORY_FILE: histFile,
        NAIWA_NO_AUTO_START: "1",
      },
      provider: createQuotaProvider({ findBinaryFn: () => null }),
      isHudRunning: async () => ({ running: fakeHudRunning, pid: fakeHudRunning ? 4242 : null }),
      startFloatingHud: async () => {
        fakeHudRunning = true;
        return { running: true, pid: 4242, error: null };
      },
      stopFloatingHud: async () => {
        fakeHudRunning = false;
        return { running: false, pid: null, error: null };
      },
    });

    assert.deepEqual([...commands.keys()].sort(), [
      "closeHud",
      "loginCodeBuddy",
      "loginDoubao",
      "openHud",
      "refreshQuota",
      "toggleHud",
    ]);
    assert.ok(panelHandlers.has("quota.get"));
    assert.ok(panelHandlers.has("hud.toggle"));
    assert.ok(eventHandlers.has("agent.status.changed"));

    // Emit working -> activity.json has pane-1; emit done -> cleared
    eventHandlers.get("agent.status.changed")({
      workspaceId: "ws-1",
      paneKey: "tab-1:pane-1",
      state: "working",
      receivedAt: Date.now(),
    });
    assert.equal(runtime.getWorkingCount(), 1);
    const actWorking = JSON.parse(fs.readFileSync(actFile, "utf8"));
    assert.equal(typeof actWorking.active["tab-1:pane-1"], "number");

    eventHandlers.get("agent.status.changed")({
      workspaceId: "ws-1",
      paneKey: "tab-1:pane-1",
      state: "done",
      receivedAt: Date.now(),
    });
    assert.equal(runtime.getWorkingCount(), 0);
    const actDone = JSON.parse(fs.readFileSync(actFile, "utf8"));
    assert.deepEqual(actDone.active, {});

    // Panel RPCs: preview quota + toggle HUD
    const quotaRes = await panelHandlers.get("quota.get")({ preview: true });
    assert.equal(quotaRes.snapshot.isDemo, true);
    assert.ok(quotaRes.snapshot.history?.buckets?.["3p-5h"]?.etaText);

    const toggleRes = await panelHandlers.get("hud.toggle")({});
    assert.equal(toggleRes.hud.running, true);
    assert.equal(toggleRes.hud.pid, 4242);
    assert.ok(statusUpdates.some((u) => u.id === "pet-toggle" && u.tone === "success"));
    assert.ok(postedEvents.some((e) => e.event === "hud.changed" && e.payload.running === true));

    await deactivateWorker();
    assert.equal(runtime.getWorkingCount(), 0);
    assert.equal(fakeHudRunning, false);
  } finally {
    await deactivateWorker();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("parseOrcaAccountListPayload normalizes Antigravity, Codex, Copilot and skips unavailable providers", () => {
  const sample = {
    ok: true,
    result: {
      rateLimits: {
        claude: { provider: "claude", status: "unavailable", error: "No subscription plan" },
        codex: {
          provider: "codex",
          status: "ok",
          planType: "free",
          session: { usedPercent: 12, windowMinutes: 300, resetsAt: 1800107346000 },
          weekly: null,
        },
        antigravity: {
          provider: "antigravity",
          status: "ok",
          buckets: [
            { id: "gemini-5h", group: "Gemini Models", windowMinutes: 300, usedPercent: 33, resetsAt: 1797520473000 },
            { id: "gemini-weekly", group: "Gemini Models", windowMinutes: 10080, usedPercent: 35, resetsAt: 1797931408000 },
          ],
        },
        copilot: {
          provider: "copilot",
          status: "ok",
          planType: "Free",
          buckets: [
            { name: "Chat", windowMinutes: 43200, usedPercent: 5, resetsAt: 1798761600000 },
            { name: "Completions", windowMinutes: 43200, usedPercent: 0, resetsAt: 1798761600000 },
          ],
        },
        copilotAuthConfigured: true,
      },
    },
  };

  const snap = parseOrcaAccountListPayload(sample, 1_797_515_000_000);
  assert.equal(snap.status, "ok");
  assert.equal(snap.source, "orca-accounts");
  assert.equal(snap.quotas.length, 5);

  const byId = new Map(snap.quotas.map((q) => [q.id, q]));
  assert.equal(byId.get("codex:session").remainingPercent, 88);
  assert.equal(byId.get("codex:session").color, "#10b981");
  assert.equal(byId.get("antigravity:gemini-5h").remainingPercent, 67);
  assert.equal(byId.get("antigravity:gemini-5h").legacyId, "gemini-5h");
  assert.equal(byId.get("copilot:chat").remainingPercent, 95);
  assert.equal(byId.get("copilot:completions").remainingPercent, 100);
  assert.ok(snap.providers.some((p) => p.id === "claude" && p.status === "unavailable"));
});

test("customizable 4-ring mapping supports explicit providers, auto fill, hidden slots, and legacy IDs", () => {
  const quotas = [
    { id: "antigravity:gemini-5h", legacyId: "gemini-5h", shortLabel: "G 5h", remainingPercent: 67, color: "#38bdf8" },
    { id: "antigravity:gemini-weekly", legacyId: "gemini-weekly", shortLabel: "G 周", remainingPercent: 65, color: "#2563eb" },
    { id: "codex:session", shortLabel: "Codex 5h", remainingPercent: 90, color: "#10b981" },
    { id: "copilot:chat", shortLabel: "Copilot Chat", remainingPercent: 100, color: "#a855f7" },
  ];

  const custom = mapBucketsToFourGauges(quotas, SLOT_DEFAULTS, [
    "codex:session",
    "copilot:chat",
    "gemini-5h",
    "none",
  ]);
  assert.equal(custom[0].item.id, "codex:session");
  assert.equal(custom[0].color, "#10b981");
  assert.equal(custom[1].item.id, "copilot:chat");
  assert.equal(custom[2].item.id, "antigravity:gemini-5h");
  assert.equal(custom[3].hidden, true);
  assert.equal(custom[3].item, null);

  const autoPlusCustom = mapBucketsToFourGauges(quotas, SLOT_DEFAULTS, [
    "codex:session",
    "auto",
    "auto",
    "auto",
  ]);
  assert.equal(autoPlusCustom[0].item.id, "codex:session");
  assert.equal(autoPlusCustom[1].item.id, "antigravity:gemini-5h");
  assert.equal(autoPlusCustom[2].item.id, "antigravity:gemini-weekly");
  assert.equal(autoPlusCustom[3].item.id, "copilot:chat");
});

test("orca-worker persists rings.set to ring-config.json and syncs settings", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nw-ring-worker-"));
  const ringConfigFile = path.join(tempDir, "ring-config.json");
  const panelHandlers = new Map();
  const postedEvents = [];
  const savedSettings = new Map([["autoLaunchHud", true]]);

  const mockOrca = {
    log: () => {},
    commands: { register: () => ({ dispose() {} }) },
    panels: {
      handle(name, fn) {
        panelHandlers.set(name, fn);
        return { dispose() {} };
      },
      post(event, payload) {
        postedEvents.push({ event, payload });
      },
    },
    events: { on: () => ({ dispose() {} }) },
    settings: {
      async get(key) {
        return savedSettings.get(key);
      },
      async set(key, value) {
        savedSettings.set(key, value);
      },
    },
    host: {
      has: () => false,
      call: async () => ({}),
    },
  };

  try {
    activateWorker(mockOrca, {
      env: {
        PLUGIN_DATA: tempDir,
        QUOTA_HUD_RING_CONFIG_FILE: ringConfigFile,
        NAIWA_NO_AUTO_START: "1",
      },
      provider: createQuotaProvider({ findBinaryFn: () => null }),
      isHudRunning: async () => ({ running: false, pid: null }),
    });

    const initialRings = await panelHandlers.get("rings.get")({});
    assert.deepEqual(initialRings.slots, ["auto", "auto", "auto", "auto"]);

    const setRes = await panelHandlers.get("rings.set")({
      slots: ["codex:session", "antigravity:gemini-5h", "copilot:chat", "none"],
    });
    assert.deepEqual(setRes.slots, ["codex:session", "antigravity:gemini-5h", "copilot:chat", "none"]);
    assert.equal(savedSettings.get("ringSlot1"), "codex:session");
    assert.equal(savedSettings.get("ringSlot4"), "none");

    const disk = JSON.parse(fs.readFileSync(ringConfigFile, "utf8"));
    assert.deepEqual(disk.slots, ["codex:session", "antigravity:gemini-5h", "copilot:chat", "none"]);
    assert.ok(postedEvents.some((e) => e.event === "ringConfig.changed"));
  } finally {
    await deactivateWorker();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("credit-providers parses CN/EN credits, login walls, baselines, and absolute alert thresholds", () => {
  const cbUrl = resolveCreditProviderUrl("codebuddy", { region: "global" });
  assert.equal(cbUrl.url, "https://www.codebuddy.ai/profile/plans-usage");
  const dbCustom = resolveCreditProviderUrl("doubao", {
    region: "custom",
    customUrl: "https://example.com/credits",
  });
  assert.equal(dbCustom.url, "https://example.com/credits");

  const cbOk = extractCreditsFromPageData("codebuddy", {
    url: "https://www.codebuddy.cn/profile/plans-usage",
    title: "Plans & Usage",
    bodyText: "当前剩余积分 1,280 / 2,000\n即将过期 300\n其他说明",
  });
  assert.equal(cbOk.status, "ok");
  assert.equal(cbOk.remaining, 1280);
  assert.equal(cbOk.total, 2000);
  assert.equal(cbOk.expiringSoon, 300);

  const dbOk = extractCreditsFromPageData("doubao", {
    url: "https://www.doubao.com/chat/",
    title: "豆包",
    bodyText: "个人中心\n我的积分\n850\n每日签到领积分",
  });
  assert.equal(dbOk.status, "ok");
  assert.equal(dbOk.remaining, 850);
  assert.equal(dbOk.total, null);

  const loginPage = extractCreditsFromPageData("doubao", {
    url: "https://www.doubao.com/login",
    title: "登录豆包",
    bodyText: "请使用手机扫码登录豆包",
  });
  assert.equal(loginPage.status, "login_required");

  // Bucket conversion with auto high-water-mark vs manual baseline + absolute alert
  const cbBucket = creditEntryToQuotaBucket(
    "codebuddy",
    { ...cbOk, highWaterMark: 2000 },
    { region: "cn", maxBaseline: 0, lowAlertThreshold: 1500 },
  );
  assert.equal(cbBucket.id, "codebuddy:credits");
  assert.equal(cbBucket.remainingPercent, 64);
  assert.equal(cbBucket.status, "critical");

  const dbBucket = creditEntryToQuotaBucket(
    "doubao",
    { ...dbOk, highWaterMark: 1000 },
    { region: "cn", maxBaseline: 2000, lowAlertThreshold: 100 },
  );
  assert.equal(dbBucket.id, "doubao:credits");
  assert.equal(dbBucket.remainingPercent, 42.5);
  assert.equal(dbBucket.status, "ok");

  // Map into HUD rings & verify tooltip + absolute threshold alert
  const slots = mapBucketsToFourGauges([cbBucket, dbBucket], SLOT_DEFAULTS, [
    "codebuddy:credits",
    "doubao:credits",
    "none",
    "none",
  ]);
  const evalState = evaluateQuotaVisualState(slots, 15);
  assert.deepEqual(evalState.alertFlags, [true, false, false, false]);
  assert.equal(evalState.isQuotaWeak, true);
  const tip = formatGaugeTooltip(slots[0]);
  assert.match(tip, /CodeBuddy · 剩余 1,280 \/ 2,000 积分 \(64%\)/);
  assert.match(tip, /近期到期 300/);
});

test("orca-worker manages credit config, browser refresh RPC, and merges into quota snapshot", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "nw-credit-worker-"));
  const creditsConfigFile = path.join(tempDir, "credits-config.json");
  const creditsCacheFile = path.join(tempDir, "credits-cache.json");
  const panelHandlers = new Map();
  const savedSettings = new Map();

  const mockOrca = {
    log: () => {},
    commands: { register: () => ({ dispose() {} }) },
    panels: {
      handle(name, fn) {
        panelHandlers.set(name, fn);
        return { dispose() {} };
      },
      post() {},
    },
    events: { on: () => ({ dispose() {} }) },
    settings: {
      async get(key) {
        return savedSettings.get(key);
      },
      async set(key, value) {
        savedSettings.set(key, value);
      },
    },
    host: {
      has: () => false,
      call: async () => ({}),
    },
  };

  try {
    activateWorker(mockOrca, {
      env: {
        PLUGIN_DATA: tempDir,
        QUOTA_CREDITS_CONFIG_FILE: creditsConfigFile,
        QUOTA_CREDITS_CACHE_FILE: creditsCacheFile,
        NAIWA_NO_AUTO_START: "1",
      },
      providerOptions: {
        findOrcaBinaryFn: () => null,
        findBinaryFn: () => null,
        includeCachedCredits: true,
        creditsConfigFile,
        creditsCacheFile,
      },
      isHudRunning: async () => ({ running: false, pid: null }),
      openCreditLoginPage: async (pid) => ({
        ok: true,
        url: `https://example.com/${pid}`,
        pageId: "page-1",
      }),
      fetchCreditProviderViaOrcaBrowser: async (pid) => ({
        status: "ok",
        provider: pid,
        remaining: pid === "codebuddy" ? 960 : 420,
        total: pid === "codebuddy" ? 2000 : null,
        expiringSoon: null,
        highWaterMark: pid === "codebuddy" ? 2000 : 500,
        checkedAt: "2026-12-17T14:30:00.000Z",
        url: `https://example.com/${pid}`,
      }),
    });

    const saveRes = await panelHandlers.get("credits.saveConfig")({
      providerId: "codebuddy",
      patch: { region: "global", maxBaseline: 2000, lowAlertThreshold: 200 },
    });
    assert.equal(saveRes.config.codebuddy.region, "global");
    assert.equal(savedSettings.get("codebuddyRegion"), "global");
    assert.equal(savedSettings.get("codebuddyMaxBaseline"), 2000);

    const loginRes = await panelHandlers.get("credits.login")({ providerId: "doubao" });
    assert.equal(loginRes.ok, true);
    assert.equal(loginRes.pageId, "page-1");

    const refRes = await panelHandlers.get("credits.refresh")({ providerId: "all" });
    assert.equal(refRes.cache.codebuddy.remaining, 960);
    assert.equal(refRes.cache.doubao.remaining, 420);
    assert.equal(refRes.snapshot.status, "ok");
    const cbBucket = refRes.snapshot.quotas.find((q) => q.id === "codebuddy:credits");
    assert.equal(cbBucket.remainingPercent, 48);
    assert.equal(cbBucket.creditsRemaining, 960);

    const getCredits = await panelHandlers.get("credits.get")({});
    assert.equal(getCredits.cache.doubao.remaining, 420);
  } finally {
    await deactivateWorker();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
