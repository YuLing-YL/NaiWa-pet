import { execFile, spawn } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function getBaseDir() {
  if (typeof __dirname === "string") {
    return path.resolve(__dirname);
  }
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(path.dirname(process.argv[1] || "."));
  }
}

function isExecutableFile(filePath, platform = process.platform) {
  if (!filePath) return false;
  try {
    if (!fsSync.statSync(filePath).isFile()) return false;
    if (platform === "win32") return true;
    fsSync.accessSync(filePath, fsSync.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function getPluginDataDir(env = process.env, platform = process.platform) {
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const override = env.NAIWA_DATA_DIR || env.PLUGIN_DATA;
  if (override) {
    return pathApi.resolve(override);
  }
  const homeDir = env.USERPROFILE || env.HOME || os.homedir();
  return pathApi.resolve(homeDir, ".orca", "plugin-data", "naiwa-pet");
}

/**
 * Resolve a real `node` executable path.
 * Inside Orca's Electron worker, `process.execPath` may point to Orca Helper rather than Node.
 */
export function findNodeBinary(
  env = process.env,
  platform = process.platform,
  execPath = process.execPath,
) {
  const isWin = platform === "win32";
  const pathApi = isWin ? path.win32 : path.posix;

  const envNode = env.NAIWA_NODE_BIN || env.NODE_BIN;
  if (envNode && isExecutableFile(envNode, platform)) {
    return envNode;
  }

  if (execPath) {
    const execBase = pathApi.basename(execPath).toLowerCase();
    if ((execBase === "node" || execBase === "node.exe") && isExecutableFile(execPath, platform)) {
      return execPath;
    }
  }

  const rawPath = env.PATH || env.Path || "";
  const pathDirs = rawPath.split(isWin ? ";" : path.delimiter).filter(Boolean);
  const homeDir = env.USERPROFILE || env.HOME || os.homedir();
  const extraDirs = isWin
    ? [
        env.ProgramFiles ? pathApi.join(env.ProgramFiles, "nodejs") : null,
        env.LOCALAPPDATA ? pathApi.join(env.LOCALAPPDATA, "Programs", "nodejs") : null,
      ].filter(Boolean)
    : [
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        pathApi.join(homeDir, ".local", "bin"),
      ];

  const binName = isWin ? "node.exe" : "node";
  const seen = new Set();
  for (const dir of [...pathDirs, ...extraDirs]) {
    const candidate = pathApi.join(dir, binName);
    const key = isWin ? candidate.toLowerCase() : candidate;
    if (seen.has(key)) continue;
    seen.add(key);
    if (isExecutableFile(candidate, platform)) {
      return candidate;
    }
  }

  return binName;
}

function resolveHudBinPath(rawEnvBin, baseDir, platform = process.platform) {
  const isWin = platform === "win32";
  const pathApi = isWin ? path.win32 : path.posix;
  if (!rawEnvBin) {
    return pathApi.resolve(baseDir, isWin ? "quota-hud.exe" : "quota-hud");
  }
  const resolved = pathApi.resolve(rawEnvBin);
  if (!isWin || resolved.toLowerCase().endsWith(".exe")) {
    return resolved;
  }
  const withExe = `${resolved}.exe`;
  if (fsSync.existsSync(withExe) || !fsSync.existsSync(resolved)) {
    return withExe;
  }
  return resolved;
}

export function resolveHudPaths(
  env = process.env,
  platform = process.platform,
  baseDirOverride = null,
) {
  const isWin = platform === "win32";
  const pathApi = isWin ? path.win32 : path.posix;
  const baseDir = baseDirOverride ? pathApi.resolve(baseDirOverride) : getBaseDir();
  const pluginDataDir = getPluginDataDir(env, platform);

  const pidFile = env.QUOTA_HUD_PID_FILE
    ? pathApi.resolve(env.QUOTA_HUD_PID_FILE)
    : pathApi.resolve(pluginDataDir, "hud.pid");
  const activityFile =
    env.QUOTA_HUD_ACTIVITY_FILE || env.NAIWA_ACTIVITY_FILE
      ? pathApi.resolve(env.QUOTA_HUD_ACTIVITY_FILE || env.NAIWA_ACTIVITY_FILE)
      : pathApi.resolve(pluginDataDir, "activity.json");
  const stateFile = env.QUOTA_HUD_STATE_FILE
    ? pathApi.resolve(env.QUOTA_HUD_STATE_FILE)
    : pathApi.resolve(pluginDataDir, "hud-state.json");
  const historyFile = env.QUOTA_HISTORY_FILE
    ? pathApi.resolve(env.QUOTA_HISTORY_FILE)
    : pathApi.resolve(pluginDataDir, "history.json");
  const ringConfigFile = env.QUOTA_HUD_RING_CONFIG_FILE
    ? pathApi.resolve(env.QUOTA_HUD_RING_CONFIG_FILE)
    : pathApi.resolve(pluginDataDir, "ring-config.json");
  const creditsConfigFile = env.QUOTA_CREDITS_CONFIG_FILE
    ? pathApi.resolve(env.QUOTA_CREDITS_CONFIG_FILE)
    : pathApi.resolve(pluginDataDir, "credits-config.json");
  const creditsCacheFile = env.QUOTA_CREDITS_CACHE_FILE
    ? pathApi.resolve(env.QUOTA_CREDITS_CACHE_FILE)
    : pathApi.resolve(pluginDataDir, "credits-cache.json");
  const dailyClaimFile = env.QUOTA_DAILY_CLAIM_FILE
    ? pathApi.resolve(env.QUOTA_DAILY_CLAIM_FILE)
    : pathApi.resolve(pluginDataDir, "daily-claim.json");

  return {
    pluginDataDir,
    hudBin: resolveHudBinPath(env.QUOTA_HUD_BIN, baseDir, platform),
    hudHtml: env.QUOTA_HUD_HTML
      ? pathApi.resolve(env.QUOTA_HUD_HTML)
      : pathApi.resolve(baseDir, "hud.html"),
    fetcher: env.QUOTA_FETCHER_BIN
      ? pathApi.resolve(env.QUOTA_FETCHER_BIN)
      : pathApi.resolve(baseDir, "quota-fetcher.cjs"),
    pidFile,
    activityFile,
    stateFile,
    historyFile,
    ringConfigFile,
    creditsConfigFile,
    creditsCacheFile,
    dailyClaimFile,
    refreshSec:
      Number.isFinite(Number(env.QUOTA_HUD_REFRESH_SEC)) &&
      Number(env.QUOTA_HUD_REFRESH_SEC) >= 30
        ? Math.floor(Number(env.QUOTA_HUD_REFRESH_SEC))
        : 300,
    workingRefreshSec:
      Number.isFinite(Number(env.QUOTA_HUD_WORKING_REFRESH_SEC)) &&
      Number(env.QUOTA_HUD_WORKING_REFRESH_SEC) >= 10
        ? Math.floor(Number(env.QUOTA_HUD_WORKING_REFRESH_SEC))
        : 30,
    targetBundleId: env.QUOTA_HUD_TARGET_BUNDLE_ID || "com.stablyai.orca",
    targetProcessName: env.QUOTA_HUD_TARGET_PROCESS_NAME || "Orca",
  };
}

function writeAtomicSync(targetPath, content) {
  const tmp = `${targetPath}.${process.pid}.tmp`;
  fsSync.writeFileSync(tmp, content, { mode: 0o600 });
  try {
    fsSync.renameSync(tmp, targetPath);
  } catch {
    fsSync.writeFileSync(targetPath, content, { mode: 0o600 });
    try {
      fsSync.unlinkSync(tmp);
    } catch {
      // Ignore cleanup failure
    }
  }
}

async function writeAtomicAsync(targetPath, content) {
  const tmp = `${targetPath}.${process.pid}.tmp`;
  await fs.writeFile(tmp, content, { mode: 0o600 });
  try {
    await fs.rename(tmp, targetPath);
  } catch {
    await fs.writeFile(targetPath, content, { mode: 0o600 });
    try {
      await fs.unlink(tmp);
    } catch {
      // Ignore cleanup failure
    }
  }
}

export function writeActivitySnapshot(activityFile, activeMap) {
  if (!activityFile) return;
  try {
    fsSync.mkdirSync(path.dirname(activityFile), { recursive: true });
    const active =
      activeMap instanceof Map
        ? Object.fromEntries(activeMap.entries())
        : activeMap && typeof activeMap === "object"
          ? activeMap
          : {};
    const payload = {
      active,
      source: "orca",
      updatedAt: new Date().toISOString(),
    };
    writeAtomicSync(activityFile, `${JSON.stringify(payload)}\n`);
  } catch {
    // Best-effort activity sync
  }
}

export async function writeDesiredHudState(stateFile, desiredOpen) {
  try {
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    await writeAtomicAsync(
      stateFile,
      `${JSON.stringify({ desiredOpen: Boolean(desiredOpen), updatedAt: new Date().toISOString() })}\n`,
    );
  } catch {
    // Ignore transient disk write failures
  }
}

export function readRingConfig(ringConfigFile) {
  const defaults = ["auto", "auto", "auto", "auto"];
  if (!ringConfigFile) return defaults;
  try {
    const parsed = JSON.parse(fsSync.readFileSync(ringConfigFile, "utf8"));
    const slots = Array.isArray(parsed?.slots) ? parsed.slots : Array.isArray(parsed) ? parsed : [];
    return [0, 1, 2, 3].map((i) =>
      typeof slots[i] === "string" && slots[i].trim() ? slots[i].trim() : "auto",
    );
  } catch {
    return defaults;
  }
}

export function writeRingConfig(ringConfigFile, slots) {
  if (!ringConfigFile) return ["auto", "auto", "auto", "auto"];
  const normalized = [0, 1, 2, 3].map((i) =>
    typeof slots?.[i] === "string" && slots[i].trim() ? slots[i].trim() : "auto",
  );
  try {
    fsSync.mkdirSync(path.dirname(ringConfigFile), { recursive: true });
    writeAtomicSync(
      ringConfigFile,
      `${JSON.stringify({ slots: normalized, updatedAt: new Date().toISOString() })}\n`,
    );
  } catch {
    // Best-effort ring config sync
  }
  return normalized;
}

export function readDesiredHudOpen(stateFile) {
  try {
    const raw = fsSync.readFileSync(stateFile, "utf8");
    const parsed = JSON.parse(raw);
    return parsed?.desiredOpen === true;
  } catch {
    return false;
  }
}

export async function isHudRunning(pidFile) {
  try {
    const rawPid = fsSync.readFileSync(pidFile, "utf8").trim();
    const pid = Number.parseInt(rawPid, 10);
    if (!Number.isFinite(pid) || pid <= 0) return { running: false, pid: null };

    if (process.platform === "win32") {
      const { stdout } = await execFileAsync(
        "tasklist",
        ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
        { timeout: 2500, windowsHide: true },
      );
      if (String(stdout || "").toLowerCase().includes("quota-hud.exe")) {
        return { running: true, pid };
      }
      return { running: false, pid: null };
    }

    const { stdout } = await execFileAsync("ps", ["-p", String(pid), "-o", "comm="], {
      timeout: 2000,
    });
    const comm = String(stdout || "").trim();
    if (comm.includes("quota-hud")) {
      return { running: true, pid };
    }
    return { running: false, pid: null };
  } catch {
    return { running: false, pid: null };
  }
}

const HUD_CHILD_ENV_EXACT = new Set([
  "PATH",
  "Path",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "TEMP",
  "TMP",
  "TMPDIR",
  "SystemRoot",
  "WINDIR",
  "COMSPEC",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
]);

const HUD_CHILD_ENV_PREFIXES = ["ANTIGRAVITY_", "QUOTA_", "NAIWA_", "ORCA_"];
const HUD_CHILD_ENV_EXTRA = new Set(["AGY_BIN", "PLUGIN_DATA", "PLUGIN_ROOT"]);

/**
 * Filter child process environment variables to an explicit allowlist so unrelated host secrets do not leak into the HUD.
 */
export function buildHudChildEnv(env = process.env) {
  const filtered = {};
  for (const [key, value] of Object.entries(env || {})) {
    if (value === undefined) continue;
    if (
      HUD_CHILD_ENV_EXACT.has(key) ||
      HUD_CHILD_ENV_EXTRA.has(key) ||
      HUD_CHILD_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) {
      filtered[key] = value;
    }
  }
  return filtered;
}

const pendingHudStarts = new Map();

async function withStartLock(lockPath, fn) {
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + 2500;
  let handle = null;
  while (Date.now() <= deadline) {
    try {
      handle = await fs.open(lockPath, "wx");
      break;
    } catch (err) {
      if (err?.code === "EEXIST") {
        try {
          const st = await fs.stat(lockPath);
          if (Date.now() - st.mtimeMs > 10_000) {
            await fs.unlink(lockPath);
            continue;
          }
        } catch {
          // Lock vanished; retry
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
      } else {
        break;
      }
    }
  }

  try {
    return await fn();
  } finally {
    if (handle) {
      try {
        await handle.close();
      } catch {
        // Ignore close failure
      }
      try {
        await fs.unlink(lockPath);
      } catch {
        // Ignore unlink failure
      }
    }
  }
}

export async function startFloatingHud({
  persistDesired = true,
  env = process.env,
  platform = process.platform,
  baseDir = null,
} = {}) {
  const paths = resolveHudPaths(env, platform, baseDir);
  const lockKey = paths.pidFile;
  if (pendingHudStarts.has(lockKey)) {
    return pendingHudStarts.get(lockKey);
  }

  const startPromise = (async () => {
    const {
      pluginDataDir,
      hudBin,
      hudHtml,
      fetcher,
      pidFile,
      activityFile,
      stateFile,
      historyFile,
      ringConfigFile,
      creditsConfigFile,
      creditsCacheFile,
      refreshSec,
      workingRefreshSec,
      targetBundleId,
      targetProcessName,
    } = paths;

    return withStartLock(`${pidFile}.start.lock`, async () => {
      const status = await isHudRunning(pidFile);
      if (status.running) {
        if (persistDesired) await writeDesiredHudState(stateFile, true);
        return {
          running: true,
          alreadyRunning: true,
          pid: status.pid,
          mode: "active-app",
          refreshSec,
          workingRefreshSec,
          htmlPath: hudHtml,
          error: null,
        };
      }

      if (!fsSync.existsSync(hudBin)) {
        const missingHint =
          platform === "win32"
            ? `未找到 Windows 悬浮窗可执行文件: ${hudBin}。请运行 install.ps1 下载预编译 quota-hud.exe，或安装 .NET 8 SDK 后运行 npm run build。`
            : `未找到悬浮窗可执行文件: ${hudBin}，请先运行 npm run build。`;
        return {
          running: false,
          alreadyRunning: false,
          pid: null,
          mode: "active-app",
          refreshSec,
          workingRefreshSec,
          htmlPath: hudHtml,
          error: missingHint,
        };
      }

      if (persistDesired) await writeDesiredHudState(stateFile, true);
      await fs.mkdir(path.dirname(pidFile), { recursive: true });

      const nodeBin = findNodeBinary(env, platform);
      const childEnv = buildHudChildEnv({
        ...env,
        NAIWA_DATA_DIR: pluginDataDir,
        QUOTA_HISTORY_FILE: historyFile,
        QUOTA_CREDITS_CONFIG_FILE: creditsConfigFile,
        QUOTA_CREDITS_CACHE_FILE: creditsCacheFile,
      });

      let spawnError = null;
      let exitedCode = null;
      let child;
      try {
        child = spawn(
          hudBin,
          [
            "--html",
            hudHtml,
            "--fetcher",
            fetcher,
            "--node",
            nodeBin,
            "--pid-file",
            pidFile,
            "--activity-file",
            activityFile,
            "--state-file",
            stateFile,
            "--ring-config-file",
            ringConfigFile,
            "--refresh-sec",
            String(refreshSec),
            "--working-refresh-sec",
            String(workingRefreshSec),
            "--target-bundle-id",
            targetBundleId,
            "--target-process-name",
            targetProcessName,
          ],
          {
            detached: true,
            stdio: "ignore",
            windowsHide: true,
            env: childEnv,
          },
        );
      } catch (err) {
        return {
          running: false,
          alreadyRunning: false,
          pid: null,
          mode: "active-app",
          refreshSec,
          workingRefreshSec,
          htmlPath: hudHtml,
          error: `启动悬浮窗失败: ${err?.message || String(err)}`,
        };
      }

      child.on("error", (err) => {
        spawnError = err;
      });
      child.on("exit", (code) => {
        exitedCode = code;
      });
      child.unref();

      const startMs = Date.now();
      while (Date.now() - startMs < 900) {
        if (spawnError) {
          return {
            running: false,
            alreadyRunning: false,
            pid: null,
            mode: "active-app",
            refreshSec,
            workingRefreshSec,
            htmlPath: hudHtml,
            error: `悬浮窗启动失败: ${spawnError.message || String(spawnError)}`,
          };
        }
        if (exitedCode !== null || child.exitCode !== null) {
          const code = exitedCode ?? child.exitCode;
          return {
            running: false,
            alreadyRunning: false,
            pid: null,
            mode: "active-app",
            refreshSec,
            workingRefreshSec,
            htmlPath: hudHtml,
            error: `悬浮窗启动后立即退出（exitCode=${code}）。`,
          };
        }
        if (Date.now() - startMs >= 200) {
          const live = await isHudRunning(pidFile);
          if (live.running && live.pid) {
            return {
              running: true,
              alreadyRunning: false,
              pid: live.pid,
              mode: "active-app",
              refreshSec,
              workingRefreshSec,
              htmlPath: hudHtml,
              error: null,
            };
          }
        }
        if (Date.now() - startMs >= 450 && child.pid) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      return {
        running: true,
        alreadyRunning: false,
        pid: child.pid ?? null,
        mode: "active-app",
        refreshSec,
        workingRefreshSec,
        htmlPath: hudHtml,
        error: null,
      };
    });
  })();

  pendingHudStarts.set(lockKey, startPromise);
  try {
    return await startPromise;
  } finally {
    pendingHudStarts.delete(lockKey);
  }
}

export async function stopFloatingHud({
  persistDesired = true,
  env = process.env,
  platform = process.platform,
  baseDir = null,
} = {}) {
  const { hudHtml, pidFile, stateFile, refreshSec, workingRefreshSec } = resolveHudPaths(
    env,
    platform,
    baseDir,
  );
  if (persistDesired) {
    await writeDesiredHudState(stateFile, false);
  }
  const status = await isHudRunning(pidFile);
  if (status.running && status.pid) {
    let killed = false;
    try {
      process.kill(status.pid, platform === "win32" ? undefined : "SIGTERM");
      killed = true;
    } catch {
      killed = false;
    }
    if (!killed && platform === "win32") {
      try {
        await execFileAsync("taskkill", ["/PID", String(status.pid), "/T", "/F"], {
          timeout: 2500,
          windowsHide: true,
        });
      } catch {
        // Check actual process state below before unlinking pidFile
      }
    }

    let stillRunning = true;
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const check = await isHudRunning(pidFile);
      if (!check.running) {
        stillRunning = false;
        break;
      }
    }

    if (stillRunning) {
      return {
        running: true,
        alreadyRunning: true,
        pid: status.pid,
        mode: "active-app",
        refreshSec,
        workingRefreshSec,
        htmlPath: hudHtml,
        error: "无法终止旧悬浮窗进程，保留 hud.pid 以便重试。",
      };
    }
  }

  try {
    await fs.unlink(pidFile);
  } catch {
    // Ignore missing pid file
  }
  return {
    running: false,
    alreadyRunning: false,
    pid: null,
    mode: "active-app",
    refreshSec,
    workingRefreshSec,
    htmlPath: hudHtml,
    error: null,
  };
}
