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
        url: "https://www.doubao.com/member/quota-management",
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

export function writeAtomicSync(targetPath, content) {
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

const DOUBAO_QUOTA_BALANCE_API =
  "/alice/commerce/sale/subscription/quota_balance/detail/?version_code=20800&language=zh&device_platform=web&doubao_device_platform=web&aid=497858&real_aid=497858&region=CN&sys_region=CN&samantha_web=1&web_platform=browser";

const EXPIRING_SOON_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Parse Doubao's same-origin `quota_balance/detail` API payload into a normalized credit entry.
 */
export function extractDoubaoCreditsFromApiPayload(payload, options = {}) {
  if (!payload || typeof payload !== "object" || payload.code !== 0) {
    return null;
  }
  const data = payload.data;
  if (!data || typeof data !== "object") {
    return null;
  }

  let remaining = parseCreditNumber(data.total_remaining_amount);

  const summaryParts = [];
  let summarySum = 0;
  let hasSummaryNum = false;
  if (Array.isArray(data.summaries)) {
    for (const s of data.summaries) {
      if (!s || typeof s !== "object") continue;
      const val = parseCreditNumber(s.remaining_amount);
      if (val !== null) {
        hasSummaryNum = true;
        summarySum += val;
        if (s.title) {
          summaryParts.push(`${String(s.title).trim()} ${formatNum(val)}`);
        }
      }
    }
  }
  if (remaining === null && hasSummaryNum) {
    remaining = Math.round(summarySum * 100) / 100;
  }

  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
  let groupTotal = 0;
  let hasGroupTotal = false;
  let groupRemaining = 0;
  let hasGroupRemaining = false;
  let expSum = 0;

  if (Array.isArray(data.groups)) {
    for (const group of data.groups) {
      const items = Array.isArray(group?.items) ? group.items : [];
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const itemTotal = parseCreditNumber(item.total_amount);
        const itemUsed = parseCreditNumber(item.used_amount) ?? 0;
        if (itemTotal !== null) {
          hasGroupTotal = true;
          groupTotal += itemTotal;
          const itemRem = Math.max(0, Math.round((itemTotal - itemUsed) * 100) / 100);
          hasGroupRemaining = true;
          groupRemaining += itemRem;
          const endTime = Number(item.end_time);
          if (Number.isFinite(endTime) && endTime > nowMs && endTime <= nowMs + EXPIRING_SOON_WINDOW_MS) {
            expSum += itemRem;
          }
        }
      }
    }
  }

  if (remaining === null && hasGroupRemaining) {
    remaining = Math.round(groupRemaining * 100) / 100;
  }
  if (remaining === null) {
    return null;
  }

  let total = null;
  if (hasGroupTotal && groupTotal > 0) {
    total = Math.round(groupTotal * 100) / 100;
    if (total < remaining) total = remaining;
  }

  const expiringSoon = expSum > 0 ? Math.round(expSum * 100) / 100 : null;
  const totalPart = total !== null ? ` / ${formatNum(total)}` : "";
  const detailPart = summaryParts.length > 0 ? `（${summaryParts.join(" · ")}）` : "";

  return {
    status: "ok",
    provider: "doubao",
    remaining,
    total,
    expiringSoon,
    url: String(options.url || ""),
    title: String(options.title || ""),
    rawExcerpt: `可用额度 ${formatNum(remaining)}${totalPart}${detailPart}`,
    message: null,
  };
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
    /(?:剩余积分|可用积分|当前积分|积分余额|可用额度|Remaining\s*Credits?|Available\s*Credits?|Credits?)\s*[:：]?\s*([\d,]+(?:\.\d+)?)\s*\/\s*([\d,]+(?:\.\d+)?)/i,
  );
  if (pairMatch) {
    remaining = parseCreditNumber(pairMatch[1]);
    total = parseCreditNumber(pairMatch[2]);
  }

  // 2. Explicit remaining credit patterns (inline or multiline KPI card)
  if (remaining === null) {
    const remPatterns = [
      /(?:剩余积分|可用积分|当前积分|积分余额|我的积分|剩余额度|可用额度|Available\s*Credits?|Remaining\s*Credits?|Credit\s*Balance|Credits?\s*Remaining)\s*[:：\n\s]{0,16}([\d,]+(?:\.\d+)?)/i,
      /([\d,]+(?:\.\d+)?)\s*(?:\n|\s+)(?:剩余积分|可用积分|当前积分|积分余额|可用额度|Remaining\s*Credits?|Available\s*Credits?)/i,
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

export const CREDIT_STATUS_BAR_IDS = {
  codebuddy: "codebuddy-credits",
  doubao: "doubao-credits",
};

/**
 * Format a local `YYYY-MM-DD` date key from epoch milliseconds.
 */
export function getLocalDateKey(nowMs = Date.now()) {
  const d = new Date(nowMs);
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Check whether a provider's daily claim state record represents a completed claim for today.
 */
export function isClaimedToday(entry, nowMs = Date.now()) {
  if (!entry || typeof entry !== "object") return false;
  const today = getLocalDateKey(nowMs);
  return Boolean(
    today &&
      entry.date === today &&
      (entry.status === "claimed" || entry.status === "already_claimed"),
  );
}

/**
 * Format an Orca bottom-left status bar item update payload for a credit provider.
 */
export function formatCreditStatusBarItem(
  providerId,
  entry,
  providerConfig = {},
  options = {},
) {
  const id = CREDIT_STATUS_BAR_IDS[providerId] || `${providerId}-credits`;
  const preset = CREDIT_PROVIDER_PRESETS[providerId];
  if (!preset) {
    return { id, visible: false };
  }
  if (providerConfig && providerConfig.enabled === false) {
    return { id, visible: false };
  }
  if (options.busy) {
    return {
      id,
      text: `${preset.shortLabel} 刷新中...`,
      tone: "accent",
      tooltip: `正在刷新 ${preset.name} 积分...`,
      visible: true,
    };
  }

  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
  const claimEntry = options.claimEntry || null;
  let claimLine = "今日每日额度：未领取（可在 NaiWa Pet 面板或命令面板一键领取）";
  if (isClaimedToday(claimEntry, nowMs)) {
    let timePart = "";
    if (claimEntry?.claimedAt) {
      const dt = new Date(claimEntry.claimedAt);
      if (!Number.isNaN(dt.getTime())) {
        timePart = ` (${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")})`;
      }
    }
    claimLine = `今日每日额度：已领取${timePart}`;
  }

  if (entry?.status === "ok" && typeof entry.remaining === "number") {
    const bucket = creditEntryToQuotaBucket(providerId, entry, providerConfig);
    const compactRem = Math.round(entry.remaining).toLocaleString("en-US");
    const tone =
      bucket?.status === "critical"
        ? "danger"
        : bucket?.status === "warning"
          ? "warning"
          : "neutral";

    const lines = [
      `${preset.name} · 剩余 ${bucket ? bucket.remainingText : `${formatNum(entry.remaining)} ${preset.unit}`}${bucket ? ` (${bucket.remainingPercent}%)` : ""}`,
    ];
    if (
      providerId === "doubao" &&
      typeof entry.rawExcerpt === "string" &&
      entry.rawExcerpt.includes("（")
    ) {
      lines.push(entry.rawExcerpt);
    }
    if (bucket && typeof bucket.creditsExpiringSoon === "number" && bucket.creditsExpiringSoon > 0) {
      lines.push(`近期到期：${formatNum(bucket.creditsExpiringSoon)} ${preset.unit}`);
    }
    lines.push(claimLine);
    lines.push("点击立即刷新积分");

    return {
      id,
      text: `${preset.shortLabel} ${compactRem}`,
      tone,
      tooltip: lines.join("\n"),
      visible: true,
    };
  }

  if (entry?.status === "login_required") {
    return {
      id,
      text: `${preset.shortLabel} 未登录`,
      tone: "warning",
      tooltip: `${preset.name} 尚未登录，请在 NaiWa Pet 面板点击「登录账号」\n${claimLine}`,
      visible: true,
    };
  }

  return {
    id,
    text: `${preset.shortLabel} —`,
    tone: "neutral",
    tooltip: `${preset.name} 暂未获取到积分，点击立即刷新\n${claimLine}`,
    visible: true,
  };
}

export function unwrapOrcaResult(rawStdout) {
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

function buildBrowserEvalExpression(providerId) {
  if (providerId === "doubao") {
    return `(async()=>{let apiPayload=null;try{if(/(^|\\.)doubao\\.com$/i.test(location.hostname)){const r=await fetch(${JSON.stringify(DOUBAO_QUOTA_BALANCE_API)},{method:"POST",credentials:"include",headers:{"content-type":"application/json"},body:"{}"});if(r.ok){apiPayload=await r.json();}}}catch{}return JSON.stringify({url:location.href,title:document.title,bodyText:(document.body&&document.body.innerText?document.body.innerText:"").slice(0,12000),apiPayload});})()`;
  }
  return "JSON.stringify({url:location.href,title:document.title,bodyText:(document.body&&document.body.innerText?document.body.innerText:'').slice(0,12000)})";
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
      // Avoid reloading live Doubao chat tabs since same-origin fetch works directly without disturbing user popovers
      const skipReload = providerId === "doubao" && tabMatchesHosts(matched.url, ["doubao.com"]);
      if (!skipReload) {
        await execFileFn(orcaBin, ["reload", "--page", pageId, "--json"], execOpts).catch(() => {});
        await execFileFn(
          orcaBin,
          ["wait", "--page", pageId, "--load", "load", "--timeout", "10000", "--json"],
          execOpts,
        ).catch(() => {});
      }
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

    const evalExpr = buildBrowserEvalExpression(providerId);
    const evalOut = await execFileFn(
      orcaBin,
      ["eval", "--page", pageId, "--expression", evalExpr, "--json"],
      execOpts,
    );
    const evalRes = unwrapOrcaResult(evalOut.stdout);
    const pageData = extractEvalPayload(evalRes);
    const apiParsed =
      providerId === "doubao" && pageData.apiPayload
        ? extractDoubaoCreditsFromApiPayload(pageData.apiPayload, {
            url: pageData.url,
            title: pageData.title,
            nowMs: nowFn(),
          })
        : null;
    const parsed = apiParsed || extractCreditsFromPageData(providerId, pageData);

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
