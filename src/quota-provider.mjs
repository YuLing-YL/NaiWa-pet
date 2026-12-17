import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  CREDIT_PROVIDER_PRESETS,
  creditEntryToQuotaBucket,
  findOrcaBinary,
  readCreditCache,
  readCreditConfig,
} from "./credit-providers.mjs";

export { findOrcaBinary };

const execFileAsync = promisify(execFile);

const ANSI_ESCAPE_RE = /\u001b\[[0-9;?]*[A-Za-z]/g;
const MAX_EXCERPT_LEN = 2000;
const MAX_ERROR_LEN = 500;
const DEFAULT_CACHE_TTL_MS = 30_000;
const DEFAULT_MIN_COOLDOWN_MS = 10_000;
const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_LOW_QUOTA_THRESHOLD = 15;

/**
 * Strip ANSI escape sequences and trim surrounding whitespace.
 */
export function stripAnsi(text) {
  if (typeof text !== "string") return "";
  return text.replace(ANSI_ESCAPE_RE, "").trim();
}

/**
 * Truncate text safely to a maximum length.
 */
function truncateText(text, maxLen) {
  if (typeof text !== "string") return "";
  const cleaned = stripAnsi(text);
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 3)}...`;
}

function isExecutableFile(filePath, platform = process.platform) {
  try {
    if (!fs.statSync(filePath).isFile()) return false;
    if (platform === "win32") return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Locate the `agy` CLI executable from AGY_BIN, PATH, or standard macOS/Linux/Windows paths.
 */
export function findAgyBinary(env = process.env, platform = process.platform) {
  if (env.AGY_BIN && isExecutableFile(env.AGY_BIN, platform)) {
    return env.AGY_BIN;
  }

  const isWin = platform === "win32";
  const pathApi = isWin ? path.win32 : path.posix;
  const rawPath = env.PATH || env.Path || "";
  const pathDirs = rawPath.split(isWin ? ";" : path.delimiter).filter(Boolean);
  const homeDir = env.USERPROFILE || env.HOME || os.homedir();
  const joinForDir = (dir, name) => {
    const dirIsWin = isWin && (/^[A-Za-z]:/.test(dir) || dir.includes("\\") || process.platform === "win32");
    return (dirIsWin ? path.win32 : path.posix).join(dir, name);
  };

  const searchDirs = isWin
    ? [
        ...pathDirs,
        pathApi.join(homeDir, ".local", "bin"),
        env.LOCALAPPDATA ? pathApi.join(env.LOCALAPPDATA, "Programs", "antigravity") : null,
        env.LOCALAPPDATA ? pathApi.join(env.LOCALAPPDATA, "antigravity", "bin") : null,
        env.APPDATA ? pathApi.join(env.APPDATA, "npm") : null,
      ].filter(Boolean)
    : [
        ...pathDirs,
        pathApi.join(homeDir, ".local", "bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
      ];

  const fileNames = isWin ? ["agy.exe", "agy.cmd", "agy.bat", "agy"] : ["agy"];
  const seen = new Set();

  for (const dir of searchDirs) {
    for (const name of fileNames) {
      const candidate = joinForDir(dir, name);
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

export const ORCA_PROVIDER_META = {
  antigravity: {
    name: "Antigravity",
    defaultColor: "#38bdf8",
    colors: {
      "gemini-5h": "#38bdf8",
      "gemini-weekly": "#2563eb",
      "3p-5h": "#fb923c",
      "3p-weekly": "#d97706",
      session: "#38bdf8",
      weekly: "#2563eb",
    },
  },
  codex: {
    name: "Codex",
    defaultColor: "#10b981",
    colors: { session: "#10b981", weekly: "#059669", monthly: "#047857" },
  },
  claude: {
    name: "Claude",
    defaultColor: "#f97316",
    colors: { session: "#f97316", weekly: "#ea580c", monthly: "#c2410c" },
  },
  copilot: {
    name: "Copilot",
    defaultColor: "#8b5cf6",
    colors: { chat: "#a855f7", completions: "#7c3aed", session: "#a855f7", monthly: "#7c3aed" },
  },
  gemini: {
    name: "Gemini CLI",
    defaultColor: "#38bdf8",
    colors: { session: "#38bdf8", weekly: "#2563eb" },
  },
  cursor: {
    name: "Cursor",
    defaultColor: "#ec4899",
    colors: { session: "#ec4899", weekly: "#db2777" },
  },
  deepseek: {
    name: "DeepSeek",
    defaultColor: "#6366f1",
    colors: { session: "#6366f1", weekly: "#4f46e5", monthly: "#4338ca" },
  },
  kimi: {
    name: "Kimi",
    defaultColor: "#14b8a6",
    colors: { session: "#14b8a6", weekly: "#0d9488" },
  },
  minimax: {
    name: "MiniMax",
    defaultColor: "#f43f5e",
    colors: { session: "#f43f5e", weekly: "#e11d48" },
  },
  grok: {
    name: "Grok",
    defaultColor: "#eab308",
    colors: { session: "#eab308", weekly: "#ca8a04" },
  },
  "opencode-go": {
    name: "OpenCode Go",
    defaultColor: "#06b6d4",
    colors: { session: "#06b6d4", weekly: "#0891b2", monthly: "#0e7490" },
  },
  zcode: {
    name: "ZCode",
    defaultColor: "#84cc16",
    colors: { session: "#84cc16", weekly: "#65a30d", monthly: "#4d7c0f" },
  },
  muse: {
    name: "Muse",
    defaultColor: "#8b5cf6",
    colors: { session: "#8b5cf6", weekly: "#7c3aed" },
  },
  codebuddy: {
    name: "CodeBuddy",
    defaultColor: "#06b6d4",
    colors: { credits: "#06b6d4" },
  },
  doubao: {
    name: "豆包",
    defaultColor: "#ec4899",
    colors: { credits: "#ec4899" },
  },
};

function slugifyBucketPart(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatWindowMinutesLabel(windowMinutes, fallbackLabel) {
  const mins = toFiniteNumber(windowMinutes);
  if (mins === null || mins <= 0) return fallbackLabel;
  if (mins === 300) return "5h";
  if (mins === 10080) return "Weekly";
  if (mins === 43200) return "Monthly";
  if (mins % (24 * 60) === 0) return `${mins / (24 * 60)}d`;
  if (mins % 60 === 0) return `${mins / 60}h`;
  return `${mins}m`;
}

function formatCompactWindowSuffix(windowLabel, windowMinutes) {
  const text = String(windowLabel || "");
  if (/week|周/i.test(text) || windowMinutes === 10080) return "周";
  if (/month|月/i.test(text) || windowMinutes === 43200) return "月";
  if (/5\s*h|five\s*hour/i.test(text) || windowMinutes === 300) return "5h";
  return text || "额度";
}

function epochMsToIso(ms) {
  const num = toFiniteNumber(ms);
  if (num === null || num <= 0) return null;
  const d = new Date(num);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function buildShortLabelForOrcaBucket(providerId, providerName, rawId, windowLabel, windowMinutes) {
  if (providerId === "antigravity") {
    if (rawId === "gemini-5h") return "G 5h";
    if (rawId === "gemini-weekly") return "G 周";
    if (rawId === "3p-5h") return "C 5h";
    if (rawId === "3p-weekly") return "C 周";
  }
  if (providerId === "copilot") {
    if (rawId === "chat") return "Copilot Chat";
    if (rawId === "completions") return "Copilot 补全";
  }
  const suffix = formatCompactWindowSuffix(windowLabel, windowMinutes);
  return `${providerName} ${suffix}`.trim();
}

function resolveOrcaBucketColor(providerId, rawId) {
  const meta = ORCA_PROVIDER_META[providerId];
  if (!meta) return "#38bdf8";
  return meta.colors?.[rawId] || meta.defaultColor || "#38bdf8";
}

/**
 * Parse `orca account list --json` output into normalized multi-provider quota snapshot.
 */
export function parseOrcaAccountListPayload(rawJson, nowMs = Date.now()) {
  let root;
  try {
    root = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
  } catch {
    return null;
  }

  const result = root?.result && typeof root.result === "object" ? root.result : root;
  const rateLimits = result?.rateLimits;
  if (!rateLimits || typeof rateLimits !== "object") {
    return null;
  }

  const quotas = [];
  const providers = [];
  const activeLabels = [];

  for (const [key, entry] of Object.entries(rateLimits)) {
    if (!entry || typeof entry !== "object" || typeof entry.provider !== "string") {
      continue;
    }

    const providerId = entry.provider.trim().toLowerCase();
    const meta = ORCA_PROVIDER_META[providerId] || {
      name: entry.provider.trim() || key,
      defaultColor: "#38bdf8",
      colors: {},
    };
    const providerName = meta.name;
    const accountEmail =
      entry.usageMetadata?.account?.email ||
      entry.usageMetadata?.account?.id ||
      entry.usageMetadata?.authProvenance ||
      null;

    const beforeCount = quotas.length;

    if (entry.status === "ok") {
      if (Array.isArray(entry.buckets) && entry.buckets.length > 0) {
        for (const bucket of entry.buckets) {
          if (!bucket || typeof bucket !== "object") continue;
          const usedPct = toFiniteNumber(bucket.usedPercent);
          const remainingPct = usedPct !== null ? clampPercent(100 - usedPct) : null;
          if (remainingPct === null) continue;

          const rawId = slugifyBucketPart(bucket.id || bucket.name || "bucket");
          const winMinutes = toFiniteNumber(bucket.windowMinutes);
          const windowLabel = formatWindowMinutesLabel(
            winMinutes,
            bucket.windowName || bucket.name || "额度",
          );
          const groupBase = bucket.group
            ? `${providerName} · ${String(bucket.group).replace(/\s+Models?$/i, "")}`
            : bucket.name && providerId === "copilot"
              ? `${providerName} · ${bucket.name}`
              : providerName;

          quotas.push({
            id: `${providerId}:${rawId}`,
            legacyId: providerId === "antigravity" ? rawId : null,
            provider: providerId,
            providerName,
            group: groupBase,
            bucketName: bucket.name || null,
            window: windowLabel,
            shortLabel: buildShortLabelForOrcaBucket(
              providerId,
              providerName,
              rawId,
              windowLabel,
              winMinutes,
            ),
            remainingPercent: remainingPct,
            remainingText: null,
            resetAt: epochMsToIso(bucket.resetsAt),
            windowMinutes: winMinutes,
            color: resolveOrcaBucketColor(providerId, rawId),
            status: deriveStatusFromPercent(remainingPct),
          });
        }
      } else {
        for (const [winKey, fallbackWin] of [
          ["session", "5h"],
          ["weekly", "Weekly"],
          ["monthly", "Monthly"],
        ]) {
          const winObj = entry[winKey];
          if (!winObj || typeof winObj !== "object") continue;
          const usedPct = toFiniteNumber(winObj.usedPercent);
          if (usedPct === null) continue;

          const remainingPct = clampPercent(100 - usedPct);
          const winMinutes = toFiniteNumber(winObj.windowMinutes);
          const windowLabel = formatWindowMinutesLabel(winMinutes, fallbackWin);

          quotas.push({
            id: `${providerId}:${winKey}`,
            legacyId: null,
            provider: providerId,
            providerName,
            group: providerName,
            bucketName: entry.planType ? `Plan: ${entry.planType}` : null,
            window: windowLabel,
            shortLabel: buildShortLabelForOrcaBucket(
              providerId,
              providerName,
              winKey,
              windowLabel,
              winMinutes,
            ),
            remainingPercent: remainingPct,
            remainingText: null,
            resetAt: epochMsToIso(winObj.resetsAt),
            windowMinutes: winMinutes,
            color: resolveOrcaBucketColor(providerId, winKey),
            status: deriveStatusFromPercent(remainingPct),
          });
        }
      }
    }

    const bucketCount = quotas.length - beforeCount;
    if (bucketCount > 0) {
      activeLabels.push(entry.planType ? `${providerName} (${entry.planType})` : providerName);
    }

    providers.push({
      id: providerId,
      name: providerName,
      status: entry.status || "unavailable",
      planType: entry.planType || null,
      account: accountEmail,
      error: entry.error || null,
      bucketCount,
    });
  }

  return {
    status: quotas.length > 0 ? "ok" : "unavailable",
    isDemo: false,
    source: "orca-accounts",
    checkedAt: new Date(nowMs).toISOString(),
    cached: false,
    throttled: false,
    cacheAgeSec: 0,
    cooldownRemainingSec: 0,
    plan: activeLabels.length > 0 ? activeLabels.join(" · ") : null,
    credits: null,
    quotas,
    providers,
    message:
      quotas.length > 0
        ? null
        : "Orca 当前尚未检测到已登录的 AI 订阅额度，请在 Orca 账号设置中绑定 Codex / Antigravity / Copilot 等账号。",
    hints:
      quotas.length > 0
        ? []
        : ["可在 Orca Settings 或命令行运行 `orca account add` / 登录对应 CLI 后点击刷新。"],
    errorDetail: null,
    rawExcerpt: "",
  };
}

function clampPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const clamped = Math.max(0, Math.min(100, value));
  return Math.round(clamped * 10) / 10;
}

function toFiniteNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/%$/, "");
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function pickFirstString(obj, keys) {
  if (!obj || typeof obj !== "object") return null;
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

function pickFirstNumber(obj, keys) {
  if (!obj || typeof obj !== "object") return null;
  for (const key of keys) {
    const num = toFiniteNumber(obj[key]);
    if (num !== null) return num;
  }
  return null;
}

function deriveStatusFromPercent(percent, lowThreshold = DEFAULT_LOW_QUOTA_THRESHOLD) {
  if (percent === null || percent === undefined) return "unknown";
  if (percent <= lowThreshold) return "critical";
  if (percent <= 30) return "warning";
  return "ok";
}

function extractRemainingPercent(item) {
  if (!item || typeof item !== "object") return null;

  const directPct = pickFirstNumber(item, [
    "remainingPercent",
    "remaining_percent",
    "remainingPct",
    "remaining_pct",
    "percentRemaining",
    "percent_remaining",
    "percentage",
  ]);
  if (directPct !== null) {
    return clampPercent(directPct);
  }

  const fraction = pickFirstNumber(item, [
    "remainingFraction",
    "remaining_fraction",
    "fractionRemaining",
    "fraction_remaining",
  ]);
  if (fraction !== null) {
    return clampPercent(fraction <= 1 ? fraction * 100 : fraction);
  }

  const usedPct = pickFirstNumber(item, [
    "usedPercent",
    "used_percent",
    "usedPct",
    "used_pct",
    "percentUsed",
    "percent_used",
  ]);
  if (usedPct !== null) {
    return clampPercent(100 - usedPct);
  }

  const remaining = pickFirstNumber(item, [
    "remaining",
    "remainingCount",
    "remaining_count",
    "left",
  ]);
  const total = pickFirstNumber(item, [
    "total",
    "totalCount",
    "total_count",
    "limitCount",
    "limit_count",
    "quota",
    "max",
  ]);
  if (remaining !== null && total !== null && total > 0) {
    return clampPercent((remaining / total) * 100);
  }

  const used = pickFirstNumber(item, ["used", "usedCount", "used_count", "consumed"]);
  if (used !== null && total !== null && total > 0) {
    return clampPercent(((total - used) / total) * 100);
  }

  return null;
}

function isEpochZeroReset(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return false;
  const ts = Date.parse(trimmed);
  return Number.isFinite(ts) && ts <= 0;
}

function normalizeResetAt(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  return isEpochZeroReset(trimmed) ? null : trimmed;
}

function normalizeQuotaItem(item, index) {
  if (!item || typeof item !== "object") return null;

  const group =
    pickFirstString(item, [
      "modelGroup",
      "model_group",
      "group",
      "model",
      "name",
      "label",
      "id",
      "bucket",
    ]) || `Model Group ${index + 1}`;

  const windowLabel = pickFirstString(item, [
    "window",
    "limitType",
    "limit_type",
    "period",
    "interval",
    "limit",
    "bucketType",
  ]);

  const remainingPercent = extractRemainingPercent(item);
  const remainingCount = pickFirstNumber(item, [
    "remainingCount",
    "remaining_count",
    "remaining",
    "left",
  ]);
  const totalCount = pickFirstNumber(item, [
    "totalCount",
    "total_count",
    "limitCount",
    "limit_count",
    "total",
    "max",
  ]);

  let remainingText = pickFirstString(item, ["remainingText", "remaining_text", "display"]);
  if (!remainingText) {
    if (remainingCount !== null && totalCount !== null) {
      remainingText = `${remainingCount} / ${totalCount}`;
    } else if (remainingCount !== null && remainingPercent === null) {
      remainingText = String(remainingCount);
    }
  }

  const rawResetAt = pickFirstString(item, [
    "resetAt",
    "reset_at",
    "resetsAt",
    "resets_at",
    "resetTime",
    "reset_time",
    "nextReset",
    "next_reset",
    "resetIn",
    "reset_in",
  ]);
  const resetAt = normalizeResetAt(rawResetAt);

  return {
    id:
      pickFirstString(item, ["id"]) ||
      `${group}-${windowLabel || index}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
    group,
    window: windowLabel,
    bucketName: pickFirstString(item, ["bucketName", "bucket_name"]),
    modelsSummary: pickFirstString(item, ["modelsSummary", "models_summary"]),
    description: pickFirstString(item, ["description"]),
    remainingPercent,
    remainingText,
    resetAt,
    status: deriveStatusFromPercent(remainingPercent),
  };
}

function extractGroupedBuckets(rootObj, commandData) {
  const candidateGroups = [commandData?.groups, rootObj?.groups].find(
    (groups) => Array.isArray(groups) && groups.some((g) => Array.isArray(g?.buckets)),
  );
  if (!candidateGroups) return [];

  const flattened = [];
  for (let gIdx = 0; gIdx < candidateGroups.length; gIdx += 1) {
    const groupObj = candidateGroups[gIdx];
    if (!groupObj || !Array.isArray(groupObj.buckets)) continue;

    const groupName =
      pickFirstString(groupObj, ["name", "group", "modelGroup", "label"]) ||
      `Model Group ${gIdx + 1}`;
    const modelsSummary = pickFirstString(groupObj, ["description"]);

    for (let bIdx = 0; bIdx < groupObj.buckets.length; bIdx += 1) {
      const bucketObj = groupObj.buckets[bIdx];
      if (!bucketObj || typeof bucketObj !== "object") continue;

      const bucketName = pickFirstString(bucketObj, ["name", "label"]);
      const windowLabel = pickFirstString(bucketObj, ["window", "limitType", "period"]) || bucketName;
      const remainingPercent = extractRemainingPercent(bucketObj);
      const rawResetAt = pickFirstString(bucketObj, [
        "reset_time",
        "resetTime",
        "resetAt",
        "reset_at",
        "resetsAt",
        "resets_at",
        "nextReset",
        "next_reset",
      ]);

      flattened.push({
        id:
          pickFirstString(bucketObj, ["id"]) ||
          `${groupName}-${windowLabel || bIdx}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
        group: groupName,
        window: windowLabel,
        bucketName,
        modelsSummary,
        description: pickFirstString(bucketObj, ["description"]),
        remainingPercent,
        remainingText: null,
        resetAt: normalizeResetAt(rawResetAt),
        status: deriveStatusFromPercent(remainingPercent),
      });
    }
  }
  return flattened;
}

function extractCredits(root) {
  if (!root || typeof root !== "object") return null;

  const creditKeys = [
    "aiCredits",
    "ai_credits",
    "credits",
    "creditBalance",
    "credit_balance",
    "remainingCredits",
    "remaining_credits",
  ];

  for (const key of creditKeys) {
    const val = root[key];
    if (val === null || val === undefined) continue;
    const directNum = toFiniteNumber(val);
    if (directNum !== null) {
      return { remaining: directNum, used: null, total: null, raw: String(val) };
    }
    if (typeof val === "object") {
      const remaining = pickFirstNumber(val, ["remaining", "balance", "available", "left"]);
      const used = pickFirstNumber(val, ["used", "consumed"]);
      const total = pickFirstNumber(val, ["total", "limit", "granted"]);
      if (remaining !== null || used !== null || total !== null) {
        return { remaining, used, total, raw: null };
      }
    }
  }
  return null;
}

function extractJsonCandidate(rawText) {
  const cleaned = stripAnsi(rawText);
  if (!cleaned) return null;

  try {
    return JSON.parse(cleaned);
  } catch {
    // Try extracting the outermost JSON object or array if log lines surround it.
    const firstObj = cleaned.indexOf("{");
    const lastObj = cleaned.lastIndexOf("}");
    if (firstObj !== -1 && lastObj > firstObj) {
      try {
        return JSON.parse(cleaned.slice(firstObj, lastObj + 1));
      } catch {
        // Ignore and try array bounds
      }
    }
    const firstArr = cleaned.indexOf("[");
    const lastArr = cleaned.lastIndexOf("]");
    if (firstArr !== -1 && lastArr > firstArr) {
      try {
        return JSON.parse(cleaned.slice(firstArr, lastArr + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function extractItemsArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== "object") return [];

  const candidateKeys = [
    "quotas",
    "limits",
    "models",
    "modelQuotas",
    "model_quotas",
    "groups",
    "items",
    "buckets",
  ];
  for (const key of candidateKeys) {
    if (Array.isArray(parsed[key])) {
      return parsed[key];
    }
  }

  for (const wrapperKey of ["data", "usage", "result"]) {
    const nested = parsed[wrapperKey];
    if (Array.isArray(nested)) return nested;
    if (nested && typeof nested === "object") {
      for (const key of candidateKeys) {
        if (Array.isArray(nested[key])) {
          return nested[key];
        }
      }
    }
  }
  return [];
}

function parsePlainTextUsage(rawText) {
  const cleaned = stripAnsi(rawText);
  const lines = cleaned.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const quotas = [];
  let credits = null;
  let plan = null;

  for (const line of lines) {
    if (!plan) {
      const planMatch = line.match(/^(?:plan|tier|subscription)\s*[:：]\s*(.+)$/i);
      if (planMatch) {
        plan = planMatch[1].trim();
        continue;
      }
    }

    if (!credits) {
      const creditMatch = line.match(/(?:ai\s*credits?|credits?)\s*[:：]?\s*(\d+(?:\.\d+)?)/i);
      if (creditMatch) {
        credits = {
          remaining: Number(creditMatch[1]),
          used: null,
          total: null,
          raw: line,
        };
      }
    }

    const pctMatch = line.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
    if (!pctMatch) continue;

    const rawPct = Number(pctMatch[1]);
    const isUsed = /\bused\b/i.test(line) && !/\b(?:left|remaining)\b/i.test(line);
    const remainingPercent = clampPercent(isUsed ? 100 - rawPct : rawPct);

    const resetMatch = line.match(
      /(?:resets?\s*(?:at|in)?|reset\s*time)\s*[:：]?\s*([0-9TZ:.\-+]+|[^,|]+?)(?:\s*$|\s*\||\s*,)/i,
    );
    const windowMatch = line.match(/\b(5\s*h(?:ours?)?|weekly|daily|hourly|session|7d)\b/i);

    const prefix = line
      .slice(0, pctMatch.index)
      .replace(/[|:\-–—]+$/g, "")
      .trim();

    const group = prefix
      ? prefix.replace(/\s*\([^)]*\)\s*$/, "").trim() || `Quota ${quotas.length + 1}`
      : `Quota ${quotas.length + 1}`;

    quotas.push({
      id: `${group}-${quotas.length}`.toLowerCase().replace(/[^a-z0-9_-]+/g, "-"),
      group,
      window: windowMatch ? windowMatch[1] : null,
      remainingPercent,
      remainingText: null,
      resetAt: resetMatch ? resetMatch[1].trim() : null,
      status: deriveStatusFromPercent(remainingPercent),
    });
  }

  return {
    plan,
    credits,
    quotas,
    rawExcerpt: truncateText(cleaned, MAX_EXCERPT_LEN),
  };
}

/**
 * Safely parse raw JSON or plain-text output from `agy usage`.
 * Never throws; always returns a normalized object with null fallbacks.
 */
export function parseQuotaPayload(rawOutput, formatHint = "auto") {
  const cleaned = stripAnsi(rawOutput);
  if (!cleaned) {
    return {
      format: "empty",
      plan: null,
      credits: null,
      quotas: [],
      rawExcerpt: "",
    };
  }

  if (formatHint === "json" || formatHint === "auto") {
    const parsed = extractJsonCandidate(cleaned);
    if (parsed !== null) {
      const rootObj = Array.isArray(parsed) ? {} : parsed;
      const commandData =
        rootObj.command?.data &&
        typeof rootObj.command.data === "object" &&
        !Array.isArray(rootObj.command.data)
          ? rootObj.command.data
          : null;
      const nestedRoot =
        commandData ||
        (rootObj.data && typeof rootObj.data === "object" && !Array.isArray(rootObj.data)
          ? rootObj.data
          : rootObj.usage && typeof rootObj.usage === "object" && !Array.isArray(rootObj.usage)
            ? rootObj.usage
            : rootObj);

      let quotas = extractGroupedBuckets(rootObj, commandData);
      if (quotas.length === 0) {
        const rawItems = extractItemsArray(parsed);
        quotas = rawItems
          .map((item, idx) => normalizeQuotaItem(item, idx))
          .filter(Boolean);
      }

      const plan =
        pickFirstString(rootObj, ["plan", "tier", "subscription", "planName", "plan_name"]) ||
        pickFirstString(nestedRoot, ["plan", "tier", "subscription", "planName", "plan_name"]);

      const credits =
        extractCredits(rootObj) || extractCredits(nestedRoot) || extractCredits(commandData);

      if (quotas.length === 0 && typeof rootObj.response === "string" && rootObj.response.trim()) {
        const responseFallback = parsePlainTextUsage(rootObj.response);
        if (responseFallback.quotas.length > 0 || responseFallback.credits || responseFallback.plan) {
          return {
            format: "json",
            plan: plan || responseFallback.plan,
            credits: credits || responseFallback.credits,
            quotas: responseFallback.quotas,
            rawExcerpt: truncateText(cleaned, MAX_EXCERPT_LEN),
          };
        }
      }

      return {
        format: "json",
        plan,
        credits,
        quotas,
        rawExcerpt: truncateText(cleaned, MAX_EXCERPT_LEN),
      };
    }
  }

  const textResult = parsePlainTextUsage(cleaned);
  return {
    format: "text",
    ...textResult,
  };
}

/**
 * Return a clearly labeled sample snapshot so the user can preview and style the UI
 * before installing or signing into `agy`.
 */
export function getDemoSnapshot(nowMs = Date.now()) {
  const in3h = new Date(nowMs + 3 * 3600 * 1000 + 25 * 60 * 1000).toISOString();
  const in4d = new Date(nowMs + 4 * 24 * 3600 * 1000).toISOString();
  const in14d = new Date(nowMs + 14 * 24 * 3600 * 1000).toISOString();

  return {
    status: "demo",
    isDemo: true,
    source: "demo-preview",
    checkedAt: new Date(nowMs).toISOString(),
    cached: false,
    throttled: false,
    cacheAgeSec: 0,
    cooldownRemainingSec: 0,
    plan: "Antigravity · Codex (Free) · Copilot (Free)",
    credits: {
      remaining: 42,
      used: 8,
      total: 50,
      raw: "42 / 50",
    },
    providers: [
      { id: "antigravity", name: "Antigravity", status: "ok", planType: null, account: null, error: null, bucketCount: 4 },
      { id: "codex", name: "Codex", status: "ok", planType: "free", account: null, error: null, bucketCount: 1 },
      { id: "copilot", name: "Copilot", status: "ok", planType: "Free", account: null, error: null, bucketCount: 2 },
      { id: "codebuddy", name: "CodeBuddy", status: "ok", planType: "积分余额", account: null, error: null, bucketCount: 1 },
      { id: "doubao", name: "豆包", status: "ok", planType: "积分余额", account: null, error: null, bucketCount: 1 },
    ],
    quotas: [
      {
        id: "antigravity:gemini-5h",
        legacyId: "gemini-5h",
        provider: "antigravity",
        providerName: "Antigravity",
        group: "Antigravity · Gemini",
        window: "5h",
        shortLabel: "G 5h",
        remainingPercent: 78,
        remainingText: null,
        resetAt: in3h,
        windowMinutes: 300,
        color: "#38bdf8",
        status: "ok",
      },
      {
        id: "antigravity:gemini-weekly",
        legacyId: "gemini-weekly",
        provider: "antigravity",
        providerName: "Antigravity",
        group: "Antigravity · Gemini",
        window: "Weekly",
        shortLabel: "G 周",
        remainingPercent: 64,
        remainingText: null,
        resetAt: in4d,
        windowMinutes: 10080,
        color: "#2563eb",
        status: "ok",
      },
      {
        id: "antigravity:3p-5h",
        legacyId: "3p-5h",
        provider: "antigravity",
        providerName: "Antigravity",
        group: "Antigravity · Claude/GPT",
        window: "5h",
        shortLabel: "C 5h",
        remainingPercent: 95,
        remainingText: null,
        resetAt: in3h,
        windowMinutes: 300,
        color: "#fb923c",
        status: "ok",
      },
      {
        id: "antigravity:3p-weekly",
        legacyId: "3p-weekly",
        provider: "antigravity",
        providerName: "Antigravity",
        group: "Antigravity · Claude/GPT",
        window: "Weekly",
        shortLabel: "C 周",
        remainingPercent: 22,
        remainingText: null,
        resetAt: in4d,
        windowMinutes: 10080,
        color: "#d97706",
        status: "warning",
      },
      {
        id: "codex:session",
        legacyId: null,
        provider: "codex",
        providerName: "Codex",
        group: "Codex",
        window: "5h",
        shortLabel: "Codex 5h",
        remainingPercent: 92,
        remainingText: null,
        resetAt: in3h,
        windowMinutes: 300,
        color: "#10b981",
        status: "ok",
      },
      {
        id: "copilot:chat",
        legacyId: null,
        provider: "copilot",
        providerName: "Copilot",
        group: "Copilot · Chat",
        window: "Monthly",
        shortLabel: "Copilot Chat",
        remainingPercent: 86,
        remainingText: null,
        resetAt: in14d,
        windowMinutes: 43200,
        color: "#a855f7",
        status: "ok",
      },
      {
        id: "codebuddy:credits",
        legacyId: null,
        kind: "credits",
        provider: "codebuddy",
        providerName: "CodeBuddy",
        group: "CodeBuddy · 国内版",
        bucketName: "剩余积分",
        window: "积分余额",
        shortLabel: "CodeBuddy",
        remainingPercent: 64,
        remainingText: "1,280 / 2,000 积分",
        creditsRemaining: 1280,
        creditsTotal: 2000,
        creditsExpiringSoon: 300,
        creditsBaseline: 2000,
        creditsLowThreshold: null,
        creditsUnit: "积分",
        resetAt: null,
        windowMinutes: null,
        color: "#06b6d4",
        status: "ok",
      },
      {
        id: "doubao:credits",
        legacyId: null,
        kind: "credits",
        provider: "doubao",
        providerName: "豆包",
        group: "豆包 · 国内版",
        bucketName: "剩余积分",
        window: "积分余额",
        shortLabel: "豆包",
        remainingPercent: 85,
        remainingText: "850 积分",
        creditsRemaining: 850,
        creditsTotal: null,
        creditsExpiringSoon: null,
        creditsBaseline: 1000,
        creditsLowThreshold: null,
        creditsUnit: "积分",
        resetAt: null,
        windowMinutes: null,
        color: "#ec4899",
        status: "ok",
      },
    ],
    message:
      "当前为多 AI 示例预览数据（Demo Preview），可在下方自定义 4 个桌面圆环要展示的额度来源；点击「刷新」将读取 Orca 已绑定账号实时额度。",
    hints: [
      "如某项 AI 暂未显示，请先在 Orca 绑定对应账号或登录对应 CLI。",
    ],
    errorDetail: null,
    rawExcerpt: "",
  };
}

function classifyCliError(combinedText) {
  const lower = combinedText.toLowerCase();
  if (
    lower.includes("api key") ||
    lower.includes("aistudio.google.com") ||
    lower.includes("gemini_api_key") ||
    lower.includes("not available when you sign in with a gemini api key")
  ) {
    return "api_key_mode";
  }
  if (
    lower.includes("not authenticated") ||
    lower.includes("sign in") ||
    lower.includes("login") ||
    lower.includes("unauthorized") ||
    lower.includes("no saved session") ||
    lower.includes("authenticate")
  ) {
    return "auth_required";
  }
  return "error";
}

function isUnknownFlagError(combinedText) {
  const lower = combinedText.toLowerCase();
  return (
    lower.includes("unknown flag") ||
    lower.includes("unknown option") ||
    lower.includes("unrecognized option") ||
    lower.includes("unexpected argument") ||
    lower.includes("--json")
  );
}

/**
 * Create an on-demand quota provider with response caching and cooldown throttling.
 */
export function createQuotaProvider(options = {}) {
  const execFileFn = options.execFileFn || execFileAsync;
  const hasCustomAgyFinder = typeof options.findBinaryFn === "function";
  const hasCustomOrcaFinder = typeof options.findOrcaBinaryFn === "function";
  const findBinaryFn = options.findBinaryFn || findAgyBinary;
  const findOrcaBinaryFn = options.findOrcaBinaryFn || findOrcaBinary;
  const sourceMode =
    options.sourceMode || (hasCustomAgyFinder && !hasCustomOrcaFinder ? "agy" : "auto");
  const nowFn = options.nowFn || (() => Date.now());
  const env = options.env || process.env;
  const includeCachedCredits =
    options.includeCachedCredits !== undefined
      ? Boolean(options.includeCachedCredits)
      : !(hasCustomAgyFinder && !hasCustomOrcaFinder);
  const homeDir = env.USERPROFILE || env.HOME || os.homedir();
  const defaultDataDir =
    env.NAIWA_DATA_DIR || env.PLUGIN_DATA
      ? path.resolve(env.NAIWA_DATA_DIR || env.PLUGIN_DATA)
      : path.resolve(homeDir, ".orca", "plugin-data", "naiwa-pet");
  const creditsConfigFile =
    options.creditsConfigFile ||
    env.QUOTA_CREDITS_CONFIG_FILE ||
    path.resolve(defaultDataDir, "credits-config.json");
  const creditsCacheFile =
    options.creditsCacheFile ||
    env.QUOTA_CREDITS_CACHE_FILE ||
    path.resolve(defaultDataDir, "credits-cache.json");

  const envTtl = Number(env.QUOTA_CACHE_TTL_SEC);
  const envCooldown = Number(env.QUOTA_MIN_COOLDOWN_SEC);
  const cacheTtlMs =
    options.cacheTtlMs ??
    (Number.isFinite(envTtl) && envTtl > 0 ? Math.max(5_000, envTtl * 1000) : DEFAULT_CACHE_TTL_MS);
  const minCooldownMs =
    options.minCooldownMs ??
    (Number.isFinite(envCooldown) && envCooldown > 0
      ? Math.max(5_000, envCooldown * 1000)
      : DEFAULT_MIN_COOLDOWN_MS);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let cachedSnapshot = null;
  let cachedAtMs = 0;
  let inFlight = null;

  function buildErrorSnapshot({ status, message, hints = [], errorDetail = null, rawExcerpt = "" }) {
    return {
      status,
      isDemo: false,
      source: "agy-cli",
      checkedAt: new Date(nowFn()).toISOString(),
      cached: false,
      throttled: false,
      cacheAgeSec: 0,
      cooldownRemainingSec: 0,
      plan: null,
      credits: null,
      quotas: [],
      message,
      hints,
      errorDetail,
      rawExcerpt,
    };
  }

  async function runCliUsage(agyPath) {
    const execOptions = {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
      env,
      windowsHide: true,
      ...(process.platform === "win32" && /\.(cmd|bat)$/i.test(agyPath) ? { shell: true } : {}),
    };
    try {
      const { stdout = "", stderr = "" } = await execFileFn(agyPath, ["usage", "--json"], execOptions);
      return { ok: true, formatHint: "json", stdout: String(stdout), stderr: String(stderr) };
    } catch (err) {
      const stdout = String(err?.stdout || "");
      const stderr = String(err?.stderr || err?.message || "");
      const combined = `${stdout}\n${stderr}`.trim();

      if (isUnknownFlagError(combined)) {
        try {
          const fallback = await execFileFn(agyPath, ["usage"], execOptions);
          return {
            ok: true,
            formatHint: "text",
            stdout: String(fallback.stdout || ""),
            stderr: String(fallback.stderr || ""),
          };
        } catch (fallbackErr) {
          return {
            ok: false,
            timedOut: Boolean(fallbackErr?.killed || fallbackErr?.signal === "SIGTERM"),
            stdout: String(fallbackErr?.stdout || ""),
            stderr: String(fallbackErr?.stderr || fallbackErr?.message || ""),
          };
        }
      }

      return {
        ok: false,
        timedOut: Boolean(err?.killed || err?.signal === "SIGTERM"),
        stdout,
        stderr,
      };
    }
  }

  async function runOrcaAccountList(orcaPath) {
    const execOptions = {
      timeout: Math.min(timeoutMs, 12_000),
      maxBuffer: 2 * 1024 * 1024,
      env,
      windowsHide: true,
      ...(process.platform === "win32" && /\.(cmd|bat)$/i.test(orcaPath) ? { shell: true } : {}),
    };
    try {
      const { stdout = "" } = await execFileFn(orcaPath, ["account", "list", "--json"], execOptions);
      return parseOrcaAccountListPayload(String(stdout), nowFn());
    } catch {
      return null;
    }
  }

  function mergeCachedCreditsIntoSnapshot(snap) {
    if (!includeCachedCredits || !snap) return snap;
    const creditCfg = readCreditConfig(creditsConfigFile);
    const creditCache = readCreditCache(creditsCacheFile);
    const creditBuckets = [];
    const creditProviders = [];

    for (const [providerId, preset] of Object.entries(CREDIT_PROVIDER_PRESETS)) {
      const cfg = creditCfg[providerId] || {};
      const entry = creditCache[providerId] || null;
      const bucket = cfg.enabled !== false ? creditEntryToQuotaBucket(providerId, entry, cfg) : null;
      if (bucket) {
        creditBuckets.push(bucket);
      }
      creditProviders.push({
        id: providerId,
        name: preset.name,
        status: entry?.status || "unconfigured",
        remaining: entry?.remaining ?? null,
        total: entry?.total ?? null,
        checkedAt: entry?.checkedAt ?? null,
        bucketCount: bucket ? 1 : 0,
      });
    }

    if (creditBuckets.length === 0) {
      return { ...snap, creditProviders };
    }

    const baseQuotas = Array.isArray(snap.quotas) ? snap.quotas : [];
    const mergedQuotas = [...baseQuotas, ...creditBuckets];
    const baseProviders = Array.isArray(snap.providers) ? [...snap.providers] : [];
    for (const cp of creditProviders) {
      if (cp.bucketCount > 0 && !baseProviders.some((p) => p.id === cp.id)) {
        baseProviders.push({
          id: cp.id,
          name: cp.name,
          status: "ok",
          planType: "积分余额",
          account: null,
          error: null,
          bucketCount: cp.bucketCount,
        });
      }
    }

    const creditPlanTags = creditBuckets.map((b) => b.providerName);
    const mergedPlan = snap.plan
      ? `${snap.plan} · ${creditPlanTags.join(" · ")}`
      : creditPlanTags.join(" · ");

    return {
      ...snap,
      status: mergedQuotas.length > 0 ? "ok" : snap.status,
      plan: mergedPlan,
      quotas: mergedQuotas,
      providers: baseProviders,
      creditProviders,
      message: snap.status === "ok" ? snap.message : null,
      hints: snap.status === "ok" ? snap.hints : [],
    };
  }

  async function fetchFreshSnapshot() {
    const rawSnap = await fetchFreshBaseSnapshot();
    return mergeCachedCreditsIntoSnapshot(rawSnap);
  }

  async function fetchFreshBaseSnapshot() {
    let orcaFallbackSnapshot = null;
    if (sourceMode === "auto" || sourceMode === "orca") {
      const orcaPath = findOrcaBinaryFn(env);
      if (orcaPath) {
        const orcaSnap = await runOrcaAccountList(orcaPath);
        if (orcaSnap && orcaSnap.quotas.length > 0) {
          return orcaSnap;
        }
        if (orcaSnap) {
          orcaFallbackSnapshot = orcaSnap;
        }
      }
      if (sourceMode === "orca") {
        return (
          orcaFallbackSnapshot ||
          buildErrorSnapshot({
            status: "cli_missing",
            message: "未检测到 `orca` CLI 或 Orca 运行时未就绪。",
            hints: ["请先启动 Orca 应用并确保 `orca` CLI 在 PATH 中可用。"],
          })
        );
      }
    }

    const agyPath = findBinaryFn(env);
    if (!agyPath) {
      if (orcaFallbackSnapshot) {
        return orcaFallbackSnapshot;
      }
      return buildErrorSnapshot({
        status: "cli_missing",
        message: "未检测到本机 `agy` CLI，无法直接拉取实时额度（当前 Antigravity 桌面端插件暂未提供公开的宿主额度读取 API）。",
        hints: [
          "macOS / Linux 安装 Antigravity CLI：`curl -fsSL https://antigravity.google/cli/install.sh | bash`；Windows 请按官方指引安装 `agy` 并确保其在 PATH 中。",
          "安装后在终端运行一次 `agy` 完成账号登录，即可在本插件中查看实时剩余额度与重置时间。",
          "在完成 CLI 安装前，你也可以先点击「示例预览」查看面板布局与样式效果，或在 Antigravity Settings 页面查看官方额度。",
        ],
      });
    }

    const cliResult = await runCliUsage(agyPath);
    if (!cliResult.ok) {
      const combined = stripAnsi(`${cliResult.stdout}\n${cliResult.stderr}`);
      const status = cliResult.timedOut ? "error" : classifyCliError(combined);

      if (status === "auth_required") {
        return buildErrorSnapshot({
          status,
          message: "本机 `agy` CLI 尚未登录或登录态已失效。",
          hints: [
            "请在终端执行 `agy` 并按提示完成 Google 账号登录。",
            "登录完成后回到本面板点击「刷新」。",
          ],
          errorDetail: truncateText(combined, MAX_ERROR_LEN),
          rawExcerpt: truncateText(combined, MAX_EXCERPT_LEN),
        });
      }

      if (status === "api_key_mode") {
        return buildErrorSnapshot({
          status,
          message: "当前 `agy` 使用 Gemini API Key 模式，官方 `agy usage` 不支持该模式的套餐额度查询。",
          hints: [
            "请前往 Google AI Studio (https://aistudio.google.com/usage) 查看 API Key 用量。",
            "如需使用订阅套餐额度，请在 `~/.gemini/antigravity-cli/settings.json` 中移除 `modelProvider: \"gemini\"` 并使用 Google OAuth 登录。",
          ],
          errorDetail: truncateText(combined, MAX_ERROR_LEN),
          rawExcerpt: truncateText(combined, MAX_EXCERPT_LEN),
        });
      }

      return buildErrorSnapshot({
        status: "error",
        message: cliResult.timedOut
          ? "`agy usage` 查询超时，请稍后重试。"
          : "执行 `agy usage` 查询额度失败。",
        hints: [
          "可在终端手动运行 `agy usage` 检查输出与网络状态。",
          "请勿高频连续刷新，避免触发账号接口限流。",
        ],
        errorDetail: truncateText(combined || "Unknown CLI error", MAX_ERROR_LEN),
        rawExcerpt: truncateText(combined, MAX_EXCERPT_LEN),
      });
    }

    const parsed = parseQuotaPayload(cliResult.stdout || cliResult.stderr, cliResult.formatHint);
    const hasUsefulData =
      parsed.quotas.length > 0 || parsed.credits !== null || Boolean(parsed.plan);

    if (!hasUsefulData) {
      return buildErrorSnapshot({
        status: "error",
        message: "`agy usage` 已执行，但未解析到可识别的额度或 Credits 字段。",
        hints: [
          "已保留截断后的原始输出供排查；你可在 `src/quota-provider.mjs` 中补充字段映射。",
        ],
        errorDetail: "Unrecognized `agy usage` output schema",
        rawExcerpt: parsed.rawExcerpt || truncateText(cliResult.stdout, MAX_EXCERPT_LEN),
      });
    }

    return {
      status: "ok",
      isDemo: false,
      source: "agy-cli",
      checkedAt: new Date(nowFn()).toISOString(),
      cached: false,
      throttled: false,
      cacheAgeSec: 0,
      cooldownRemainingSec: 0,
      plan: parsed.plan,
      credits: parsed.credits,
      quotas: parsed.quotas,
      message: null,
      hints: [],
      errorDetail: null,
      rawExcerpt: parsed.rawExcerpt,
    };
  }

  return {
    invalidateCache() {
      cachedSnapshot = null;
      cachedAtMs = 0;
    },
    async getQuota({ forceRefresh = false, preview = false } = {}) {
      if (preview) {
        return getDemoSnapshot(nowFn());
      }

      const now = nowFn();
      if (cachedSnapshot) {
        const ageMs = Math.max(0, now - cachedAtMs);
        if (!forceRefresh && ageMs < cacheTtlMs) {
          return {
            ...cachedSnapshot,
            cached: true,
            throttled: false,
            cacheAgeSec: Math.floor(ageMs / 1000),
            cooldownRemainingSec: 0,
          };
        }
        if (forceRefresh && ageMs < minCooldownMs) {
          const remainingSec = Math.max(1, Math.ceil((minCooldownMs - ageMs) / 1000));
          return {
            ...cachedSnapshot,
            cached: true,
            throttled: true,
            cacheAgeSec: Math.floor(ageMs / 1000),
            cooldownRemainingSec: remainingSec,
            message: `刷新过于频繁，已返回缓存数据（冷却保护剩余 ${remainingSec} 秒，避免高频请求）。`,
          };
        }
      }

      if (!inFlight) {
        inFlight = (async () => {
          const snapshot = await fetchFreshSnapshot();
          cachedSnapshot = snapshot;
          cachedAtMs = nowFn();
          return snapshot;
        })().finally(() => {
          inFlight = null;
        });
      }

      return inFlight;
    },
  };
}

/**
 * Format a quota snapshot into concise Markdown/plain text for the model and CLI clients.
 */
export function formatQuotaSummaryText(snapshot) {
  if (!snapshot) return "无法获取额度状态。";

  const lines = [];
  const headerTag = snapshot.isDemo
    ? "[示例预览]"
    : snapshot.throttled
      ? `[冷却缓存 · ${snapshot.cooldownRemainingSec}s]`
      : snapshot.cached
        ? `[缓存 · ${snapshot.cacheAgeSec}s 前]`
        : "[实时查询]";

  lines.push(`AI 额度状态 ${headerTag}`);
  if (snapshot.plan) lines.push(`- 订阅方案: ${snapshot.plan}`);
  if (snapshot.credits && snapshot.credits.remaining !== null) {
    const creditDetail =
      snapshot.credits.total !== null
        ? `${snapshot.credits.remaining} / ${snapshot.credits.total}`
        : String(snapshot.credits.remaining);
    lines.push(`- AI Credits 剩余: ${creditDetail}`);
  }

  if (Array.isArray(snapshot.quotas) && snapshot.quotas.length > 0) {
    lines.push("- 模型额度:");
    for (const item of snapshot.quotas) {
      const pct =
        item.kind === "credits" && item.remainingText
          ? `${item.remainingText} (${item.remainingPercent}%)`
          : item.remainingPercent !== null
            ? `${item.remainingPercent}%`
            : item.remainingText || "未知";
      const win = item.window ? ` (${item.window})` : "";
      const reset = item.resetAt
        ? ` · 重置: ${item.resetAt}`
        : item.kind !== "credits" && item.remainingPercent === 100
          ? " · 满额未消耗"
          : "";
      lines.push(`  - ${item.group}${win}: 剩余 ${pct}${reset}`);
    }
  }

  if (snapshot.message) {
    lines.push(`- 说明: ${snapshot.message}`);
  }
  if (Array.isArray(snapshot.hints) && snapshot.hints.length > 0) {
    for (const hint of snapshot.hints) {
      lines.push(`  - ${hint}`);
    }
  }
  if (snapshot.errorDetail) {
    lines.push(`- 详情: ${snapshot.errorDetail}`);
  }

  return lines.join("\n");
}
