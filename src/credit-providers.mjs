import { execFile } from "node:child_process";
import fsSync from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const CREDIT_PROVIDER_PRESETS = {
  codebuddy: {
    id: "codebuddy",
    name: "CodeBuddy",
    shortLabel: "CodeBuddy",
    color: "#06b6d4",
    unit: "积分",
    regions: {
      cn: {
        label: "国内版 (codebuddy.cn)",
        shortLabel: "国内版",
        url: "https://www.codebuddy.cn/profile/plans-usage",
        matchHosts: ["codebuddy.cn", "copilot.tencent.com"],
      },
      workbuddy: {
        label: "WorkBuddy (workbuddy.cn)",
        shortLabel: "WorkBuddy",
        url: "https://www.workbuddy.cn/profile/plans-usage",
        matchHosts: ["workbuddy.cn"],
      },
      global: {
        label: "国际版 (codebuddy.ai)",
        shortLabel: "国际版",
        url: "https://www.codebuddy.ai/profile/plans-usage",
        matchHosts: ["codebuddy.ai"],
      },
      custom: {
        label: "自定义网址",
        shortLabel: "自定义",
        url: "",
        matchHosts: [],
      },
    },
  },
  doubao: {
    id: "doubao",
    name: "豆包",
    shortLabel: "豆包",
    color: "#ec4899",
    unit: "积分",
    regions: {
      cn: {
        label: "国内版 (doubao.com)",
        shortLabel: "国内版",
        url: "https://www.doubao.com/chat/",
        matchHosts: ["doubao.com"],
      },
      global: {
        label: "国际版 (cici.com)",
        shortLabel: "国际版",
        url: "https://www.cici.com/",
        matchHosts: ["cici.com", "ciciai.com"],
      },
      custom: {
        label: "自定义网址",
        shortLabel: "自定义",
        url: "",
        matchHosts: [],
      },
    },
  },
};

export const DEFAULT_CREDIT_CONFIG = {
  codebuddy: {
    enabled: true,
    region: "cn",
    customUrl: "",
    maxBaseline: 0,
    lowAlertThreshold: 0,
    refreshIntervalMin: 10,
  },
  doubao: {
    enabled: true,
    region: "cn",
    customUrl: "",
    maxBaseline: 0,
    lowAlertThreshold: 0,
    refreshIntervalMin: 10,
  },
};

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

/**
 * Locate the `orca` CLI executable from ORCA_CLI_COMMAND, ORCA_BIN, PATH, or standard app install paths.
 */
export function findOrcaBinary(env = process.env, platform = process.platform) {
  for (const key of ["ORCA_CLI_COMMAND", "ORCA_BIN"]) {
    if (env[key] && isExecutableFile(env[key], platform)) {
      return env[key];
    }
  }

  const isWin = platform === "win32";
  const pathApi = isWin ? path.win32 : path.posix;
  const rawPath = env.PATH || env.Path || "";
  const pathDirs = rawPath.split(isWin ? ";" : path.delimiter).filter(Boolean);
  const homeDir = env.USERPROFILE || env.HOME || os.homedir();

  const searchDirs = isWin
    ? [
        ...pathDirs,
        env.LOCALAPPDATA ? pathApi.join(env.LOCALAPPDATA, "Programs", "Orca", "resources", "bin") : null,
        env.LOCALAPPDATA ? pathApi.join(env.LOCALAPPDATA, "Orca", "bin") : null,
        pathApi.join(homeDir, ".local", "bin"),
      ].filter(Boolean)
    : [
        ...pathDirs,
        "/Applications/Orca.app/Contents/Resources/bin",
        "/opt/homebrew/bin",
        "/usr/local/bin",
        pathApi.join(homeDir, ".local", "bin"),
      ];

  const fileNames = isWin ? ["orca.exe", "orca.cmd", "orca"] : ["orca"];
  const seen = new Set();

  for (const dir of searchDirs) {
    for (const name of fileNames) {
      const candidate = pathApi.join(dir, name);
      const normKey = isWin ? candidate.toLowerCase() : candidate;
      if (seen.has(normKey)) continue;
      seen.add(normKey);
      if (isExecutableFile(candidate, platform)) {
        return candidate;
      }
    }
  }
  return null;
}

function writeAtomicSync(targetPath, content) {
  fsSync.mkdirSync(path.dirname(targetPath), { recursive: true });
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

function toNonNegInt(val, fallback = 0) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.floor(num);
}

export function normalizeCreditConfig(raw) {
  const out = {};
  for (const [providerId, def] of Object.entries(DEFAULT_CREDIT_CONFIG)) {
    const preset = CREDIT_PROVIDER_PRESETS[providerId];
    const src = raw && typeof raw[providerId] === "object" ? raw[providerId] : {};
    const region =
      typeof src.region === "string" && preset.regions[src.region] ? src.region : def.region;
    out[providerId] = {
      enabled: typeof src.enabled === "boolean" ? src.enabled : def.enabled,
      region,
      customUrl: typeof src.customUrl === "string" ? src.customUrl.trim() : "",
      maxBaseline: toNonNegInt(src.maxBaseline, def.maxBaseline),
      lowAlertThreshold: toNonNegInt(src.lowAlertThreshold, def.lowAlertThreshold),
      refreshIntervalMin: Math.max(1, toNonNegInt(src.refreshIntervalMin, def.refreshIntervalMin)),
    };
  }
  return out;
}

export function readCreditConfig(filePath) {
  if (!filePath) return normalizeCreditConfig({});
  try {
    const parsed = JSON.parse(fsSync.readFileSync(filePath, "utf8"));
    return normalizeCreditConfig(parsed?.providers || parsed);
  } catch {
    return normalizeCreditConfig({});
  }
}

export function writeCreditConfig(filePath, config) {
  const normalized = normalizeCreditConfig(config);
  if (!filePath) return normalized;
  try {
    writeAtomicSync(
      filePath,
      `${JSON.stringify({ version: 1, providers: normalized, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    );
  } catch {
    // Best-effort config write
  }
  return normalized;
}

export function readCreditCache(filePath) {
  if (!filePath) return {};
  try {
    const parsed = JSON.parse(fsSync.readFileSync(filePath, "utf8"));
    const entries = parsed?.entries && typeof parsed.entries === "object" ? parsed.entries : parsed;
    if (!entries || typeof entries !== "object") return {};
    const out = {};
    for (const providerId of Object.keys(CREDIT_PROVIDER_PRESETS)) {
      if (entries[providerId] && typeof entries[providerId] === "object") {
        out[providerId] = entries[providerId];
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function writeCreditCache(filePath, cache) {
  if (!filePath) return cache || {};
  try {
    writeAtomicSync(
      filePath,
      `${JSON.stringify({ version: 1, entries: cache || {}, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    );
  } catch {
    // Best-effort cache write
  }
  return cache || {};
}

export function resolveCreditProviderUrl(providerId, providerConfig = {}) {
  const preset = CREDIT_PROVIDER_PRESETS[providerId];
  if (!preset) return { url: "", matchHosts: [], regionLabel: "" };

  const regionKey =
    typeof providerConfig.region === "string" && preset.regions[providerConfig.region]
      ? providerConfig.region
      : "cn";
  const regionMeta = preset.regions[regionKey];
  const customUrl = typeof providerConfig.customUrl === "string" ? providerConfig.customUrl.trim() : "";

  if (regionKey === "custom" || (!regionMeta.url && customUrl)) {
    let hosts = [];
    try {
      if (customUrl) hosts = [new URL(customUrl).hostname];
    } catch {
      hosts = [];
    }
    return {
      url: customUrl,
      matchHosts: hosts,
      regionLabel: regionMeta.shortLabel || "自定义",
    };
  }

  return {
    url: customUrl || regionMeta.url,
    matchHosts: regionMeta.matchHosts || [],
    regionLabel: regionMeta.shortLabel || regionKey,
  };
}

function parseCreditNumber(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw >= 0 && raw <= 1e9 ? Math.round(raw * 100) / 100 : null;
  }
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/,/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 1e9) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Extract remaining/total/expiring credits from an Orca browser page snapshot `{ url, title, bodyText }`.
 */
export function extractCreditsFromPageData(providerId, pageData = {}) {
  const url = String(pageData.url || "");
  const title = String(pageData.title || "");
  const bodyText = String(pageData.bodyText || "");
  const cleanedText = bodyText.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  const excerpt = cleanedText.slice(0, 500);

  let remaining = null;
  let total = null;
  let expiringSoon = null;

  // 1. Pair pattern: "剩余积分 1,280 / 2,000" or "Credits: 1280 / 2000"
  const pairMatch = cleanedText.match(
    /(?:剩余积分|可用积分|当前积分|积分余额|Remaining\s*Credits?|Available\s*Credits?|Credits?)\s*[:：]?\s*([\d,]+(?:\.\d+)?)\s*\/\s*([\d,]+(?:\.\d+)?)/i,
  );
  if (pairMatch) {
    remaining = parseCreditNumber(pairMatch[1]);
    total = parseCreditNumber(pairMatch[2]);
  }

  // 2. Explicit remaining credit patterns (inline or multiline KPI card)
  if (remaining === null) {
    const remPatterns = [
      /(?:剩余积分|可用积分|当前积分|积分余额|我的积分|剩余额度|Available\s*Credits?|Remaining\s*Credits?|Credit\s*Balance|Credits?\s*Remaining)\s*[:：\n\s]{0,16}([\d,]+(?:\.\d+)?)/i,
      /([\d,]+(?:\.\d+)?)\s*(?:\n|\s+)(?:剩余积分|可用积分|当前积分|积分余额|Remaining\s*Credits?|Available\s*Credits?)/i,
      /(?:积分|Credits?)\s*[:：\s]{0,8}([\d,]+(?:\.\d+)?)/i,
      /([\d,]+(?:\.\d+)?)\s*积分/i,
    ];
    for (const re of remPatterns) {
      const m = cleanedText.match(re);
      if (m) {
        const parsed = parseCreditNumber(m[1]);
        if (parsed !== null) {
          remaining = parsed;
          break;
        }
      }
    }
  }

  // 3. Total credits
  if (total === null) {
    const totalPatterns = [
      /(?:总积分|总额度|套餐总额|Total\s*Credits?|Monthly\s*Credits?)\s*[:：\n\s]{0,16}([\d,]+(?:\.\d+)?)/i,
      /([\d,]+(?:\.\d+)?)\s*(?:\n|\s+)(?:总积分|Total\s*Credits?)/i,
    ];
    for (const re of totalPatterns) {
      const m = cleanedText.match(re);
      if (m) {
        const parsed = parseCreditNumber(m[1]);
        if (parsed !== null) {
          total = parsed;
          break;
        }
      }
    }
  }

  // 4. Expiring soon credits
  const expMatch = cleanedText.match(
    /(?:即将过期|即将到期|\d+\s*天内到期|Expiring\s*soon)\s*[:：\n\s]{0,12}([\d,]+(?:\.\d+)?)/i,
  );
  if (expMatch) {
    expiringSoon = parseCreditNumber(expMatch[1]);
  }

  if (remaining !== null) {
    return {
      status: "ok",
      provider: providerId,
      remaining,
      total,
      expiringSoon,
      url,
      title,
      rawExcerpt: excerpt,
      message: null,
    };
  }

  const lowerUrl = url.toLowerCase();
  const isLoginUrl =
    /\/(login|signin|sign-in|auth|sso|oauth)\b/i.test(lowerUrl) ||
    lowerUrl.includes("passport.");
  const hasLoginPrompt =
    /(扫码登录|验证码登录|请先登录|立即登录|手机登录|Sign\s*in\s*to|Log\s*in\s*to|Continue\s*with)/i.test(
      cleanedText,
    );

  if (isLoginUrl || hasLoginPrompt) {
    return {
      status: "login_required",
      provider: providerId,
      remaining: null,
      total: null,
      expiringSoon: null,
      url,
      title,
      rawExcerpt: excerpt,
      message: "尚未登录或登录态已过期，请点击「登录账号」在 Orca 浏览器中完成登录。",
    };
  }

  return {
    status: "parse_needed",
    provider: providerId,
    remaining: null,
    total: null,
    expiringSoon: null,
    url,
    title,
    rawExcerpt: excerpt,
    message: "已打开页面但未识别到积分数字；请确认页面已显示积分区域，或在下方展开诊断片段确认网址。",
  };
}

function formatNum(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return Number.isInteger(n) ? n.toLocaleString("en-US") : String(n);
}

/**
 * Convert a cached credit entry into a normalized bucket consumable by `hud-core.mjs` & `panel.js`.
 */
export function creditEntryToQuotaBucket(providerId, entry, providerConfig = {}) {
  if (!entry || entry.status !== "ok" || typeof entry.remaining !== "number") {
    return null;
  }
  const preset = CREDIT_PROVIDER_PRESETS[providerId];
  if (!preset) return null;

  const { regionLabel } = resolveCreditProviderUrl(providerId, providerConfig);
  const manualBase = toNonNegInt(providerConfig.maxBaseline, 0);
  const lowAbs = toNonNegInt(providerConfig.lowAlertThreshold, 0);

  let baseline;
  if (manualBase > 0) {
    baseline = manualBase;
  } else if (typeof entry.total === "number" && entry.total > 0) {
    baseline = entry.total;
  } else {
    baseline = Math.max(Number(entry.highWaterMark) || 0, entry.remaining, 100);
  }

  const rawPct = baseline > 0 ? (entry.remaining / baseline) * 100 : 0;
  const remainingPercent = Math.round(Math.max(0, Math.min(100, rawPct)) * 10) / 10;

  let status = "ok";
  if (lowAbs > 0) {
    if (entry.remaining <= lowAbs) status = "critical";
    else if (entry.remaining <= lowAbs * 2) status = "warning";
  } else {
    if (remainingPercent <= 15) status = "critical";
    else if (remainingPercent <= 30) status = "warning";
  }

  const remStr = formatNum(entry.remaining);
  const totalStr = typeof entry.total === "number" && entry.total > 0 ? ` / ${formatNum(entry.total)}` : "";
  const remainingText = `${remStr}${totalStr} ${preset.unit}`;

  return {
    id: `${providerId}:credits`,
    legacyId: null,
    kind: "credits",
    provider: providerId,
    providerName: preset.name,
    group: regionLabel ? `${preset.name} · ${regionLabel}` : preset.name,
    bucketName: "剩余积分",
    window: "积分余额",
    shortLabel: preset.shortLabel,
    remainingPercent,
    remainingText,
    creditsRemaining: entry.remaining,
    creditsTotal: typeof entry.total === "number" ? entry.total : null,
    creditsExpiringSoon: typeof entry.expiringSoon === "number" ? entry.expiringSoon : null,
    creditsBaseline: baseline,
    creditsLowThreshold: lowAbs > 0 ? lowAbs : null,
    creditsUnit: preset.unit,
    resetAt: null,
    windowMinutes: null,
    color: preset.color,
    status,
  };
}

function unwrapOrcaResult(rawStdout) {
  const parsed = JSON.parse(String(rawStdout || "").trim());
  if (parsed && parsed.ok === false) {
    const errMsg = parsed.error?.message || "Orca command failed";
    throw new Error(errMsg);
  }
  return parsed?.result ?? parsed;
}

function extractEvalPayload(evalResult) {
  let val = evalResult?.value ?? evalResult?.result ?? evalResult;
  if (typeof val === "string") {
    try {
      val = JSON.parse(val);
    } catch {
      return { bodyText: val };
    }
  }
  return val && typeof val === "object" ? val : {};
}

function isValidHttpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export async function openCreditLoginPage(providerId, providerConfig = {}, options = {}) {
  const execFileFn = options.execFileFn || execFileAsync;
  const findOrcaFn = options.findOrcaBinaryFn || findOrcaBinary;
  const env = options.env || process.env;

  const { url } = resolveCreditProviderUrl(providerId, providerConfig);
  if (!isValidHttpUrl(url)) {
    return { ok: false, url, pageId: null, error: "请先填写有效的 http(s) 登录网址。" };
  }

  const orcaBin = findOrcaFn(env);
  if (!orcaBin) {
    return { ok: false, url, pageId: null, error: "未检测到 `orca` CLI，无法打开 Orca 内置浏览器。" };
  }

  try {
    const { stdout } = await execFileFn(
      orcaBin,
      ["tab", "create", "--url", url, "--focus", "--json"],
      { timeout: 12_000, env, windowsHide: true },
    );
    const res = unwrapOrcaResult(stdout);
    const pageId = res?.browserPageId || res?.tab?.browserPageId || res?.id || null;
    return { ok: true, url, pageId, error: null };
  } catch (err) {
    return { ok: false, url, pageId: null, error: err?.message || String(err) };
  }
}

function tabMatchesHosts(tabUrl, matchHosts) {
  if (!tabUrl || !Array.isArray(matchHosts) || matchHosts.length === 0) return false;
  try {
    const host = new URL(tabUrl).hostname.toLowerCase();
    return matchHosts.some((h) => {
      const target = String(h || "").toLowerCase();
      return target && (host === target || host.endsWith(`.${target}`));
    });
  } catch {
    return false;
  }
}

export async function fetchCreditProviderViaOrcaBrowser(
  providerId,
  providerConfig = {},
  options = {},
) {
  const execFileFn = options.execFileFn || execFileAsync;
  const findOrcaFn = options.findOrcaBinaryFn || findOrcaBinary;
  const env = options.env || process.env;
  const nowFn = options.nowFn || (() => Date.now());
  const prevEntry = options.prevEntry || null;

  const { url, matchHosts } = resolveCreditProviderUrl(providerId, providerConfig);
  const nowIso = new Date(nowFn()).toISOString();

  if (!isValidHttpUrl(url)) {
    return {
      status: "error",
      provider: providerId,
      remaining: prevEntry?.remaining ?? null,
      total: prevEntry?.total ?? null,
      expiringSoon: prevEntry?.expiringSoon ?? null,
      highWaterMark: prevEntry?.highWaterMark ?? 0,
      checkedAt: nowIso,
      url,
      message: "请先选择平台版本或配置有效的自定义网址。",
    };
  }

  const orcaBin = findOrcaFn(env);
  if (!orcaBin) {
    return {
      status: "error",
      provider: providerId,
      remaining: prevEntry?.remaining ?? null,
      total: prevEntry?.total ?? null,
      expiringSoon: prevEntry?.expiringSoon ?? null,
      highWaterMark: prevEntry?.highWaterMark ?? 0,
      checkedAt: nowIso,
      url,
      message: "未检测到 `orca` CLI，无法调用 Orca 内置浏览器抓取积分。",
    };
  }

  const execOpts = { timeout: 18_000, maxBuffer: 2 * 1024 * 1024, env, windowsHide: true };
  let pageId = null;
  let createdTempTab = false;

  try {
    const listOut = await execFileFn(orcaBin, ["tab", "list", "--json"], execOpts);
    const listRes = unwrapOrcaResult(listOut.stdout);
    const tabs = Array.isArray(listRes?.tabs) ? listRes.tabs : [];
    const matched = tabs.find((t) => tabMatchesHosts(t?.url, matchHosts));

    if (matched?.browserPageId) {
      pageId = matched.browserPageId;
      await execFileFn(orcaBin, ["reload", "--page", pageId, "--json"], execOpts).catch(() => {});
      await execFileFn(
        orcaBin,
        ["wait", "--page", pageId, "--load", "load", "--timeout", "10000", "--json"],
        execOpts,
      ).catch(() => {});
    } else {
      const createOut = await execFileFn(
        orcaBin,
        ["tab", "create", "--url", url, "--json"],
        execOpts,
      );
      const createRes = unwrapOrcaResult(createOut.stdout);
      pageId = createRes?.browserPageId || createRes?.tab?.browserPageId || createRes?.id || null;
      if (!pageId) {
        throw new Error("未能创建 Orca 浏览器后台标签页。");
      }
      createdTempTab = true;
      await execFileFn(
        orcaBin,
        ["wait", "--page", pageId, "--load", "load", "--timeout", "12000", "--json"],
        execOpts,
      ).catch(() => {});
      await execFileFn(
        orcaBin,
        ["wait", "--page", pageId, "--timeout", "1500", "--json"],
        execOpts,
      ).catch(() => {});
    }

    const evalExpr =
      "JSON.stringify({url:location.href,title:document.title,bodyText:(document.body&&document.body.innerText?document.body.innerText:'').slice(0,12000)})";
    const evalOut = await execFileFn(
      orcaBin,
      ["eval", "--page", pageId, "--expression", evalExpr, "--json"],
      execOpts,
    );
    const evalRes = unwrapOrcaResult(evalOut.stdout);
    const pageData = extractEvalPayload(evalRes);
    const parsed = extractCreditsFromPageData(providerId, pageData);

    const prevHwm = Number(prevEntry?.highWaterMark) || 0;
    const nextHwm =
      parsed.status === "ok"
        ? Math.max(prevHwm, parsed.total || 0, parsed.remaining || 0)
        : prevHwm;

    return {
      ...parsed,
      highWaterMark: nextHwm,
      checkedAt: nowIso,
    };
  } catch (err) {
    return {
      status: "error",
      provider: providerId,
      remaining: prevEntry?.remaining ?? null,
      total: prevEntry?.total ?? null,
      expiringSoon: prevEntry?.expiringSoon ?? null,
      highWaterMark: prevEntry?.highWaterMark ?? 0,
      checkedAt: nowIso,
      url,
      message: `浏览器抓取失败: ${err?.message || String(err)}`,
    };
  } finally {
    if (createdTempTab && pageId) {
      await execFileFn(orcaBin, ["tab", "close", "--page", pageId, "--json"], execOpts).catch(
        () => {},
      );
    }
  }
}
