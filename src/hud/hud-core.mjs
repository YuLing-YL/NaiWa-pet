export const DEFAULT_LOW_THRESHOLD = 15;
export const ALLOWED_LOW_THRESHOLDS = [10, 15, 20];
export const DEFAULT_RING_SLOTS = ["auto", "auto", "auto", "auto"];

export const SLOT_DEFAULTS = [
  { key: "g5h", label: "圆环 1" },
  { key: "gw", label: "圆环 2" },
  { key: "c5h", label: "圆环 3" },
  { key: "cw", label: "圆环 4" },
];

export const AUTO_RING_PRIORITY = [
  "antigravity:gemini-5h",
  "antigravity:gemini-weekly",
  "antigravity:3p-5h",
  "antigravity:3p-weekly",
  "codex:session",
  "codex:weekly",
  "claude:session",
  "claude:weekly",
  "copilot:chat",
  "copilot:completions",
  "gemini:session",
  "gemini:weekly",
  "cursor:session",
  "deepseek:session",
  "kimi:session",
  "minimax:session",
  "grok:session",
  "opencode-go:session",
  "zcode:session",
  "muse:session",
  "codebuddy:credits",
  "doubao:credits",
];

const LEGACY_ID_MAP = {
  "gemini-5h": "antigravity:gemini-5h",
  "gemini-weekly": "antigravity:gemini-weekly",
  "3p-5h": "antigravity:3p-5h",
  "3p-weekly": "antigravity:3p-weekly",
};

const SLOT_FALLBACK_COLORS = ["#38bdf8", "#2563eb", "#fb923c", "#d97706"];

const SLOT_COLOR_TABLE = {
  "antigravity:gemini-5h": "#38bdf8",
  "antigravity:gemini-weekly": "#2563eb",
  "antigravity:3p-5h": "#fb923c",
  "antigravity:3p-weekly": "#d97706",
  "gemini-5h": "#38bdf8",
  "gemini-weekly": "#2563eb",
  "3p-5h": "#fb923c",
  "3p-weekly": "#d97706",
  "codex:session": "#10b981",
  "codex:weekly": "#059669",
  "codex:monthly": "#047857",
  "claude:session": "#f97316",
  "claude:weekly": "#ea580c",
  "copilot:chat": "#a855f7",
  "copilot:completions": "#7c3aed",
  "gemini:session": "#38bdf8",
  "gemini:weekly": "#2563eb",
  "cursor:session": "#ec4899",
  "cursor:weekly": "#db2777",
  "deepseek:session": "#6366f1",
  "deepseek:weekly": "#4f46e5",
  "kimi:session": "#14b8a6",
  "kimi:weekly": "#0d9488",
  "minimax:session": "#f43f5e",
  "minimax:weekly": "#e11d48",
  "grok:session": "#eab308",
  "grok:weekly": "#ca8a04",
  "opencode-go:session": "#06b6d4",
  "opencode-go:weekly": "#0891b2",
  "zcode:session": "#84cc16",
  "zcode:weekly": "#65a30d",
  "muse:session": "#8b5cf6",
  "muse:weekly": "#7c3aed",
  "codebuddy:credits": "#06b6d4",
  "doubao:credits": "#ec4899",
};

const SLOT_LABEL_TABLE = {
  "antigravity:gemini-5h": "G 5h",
  "antigravity:gemini-weekly": "G 周",
  "antigravity:3p-5h": "C 5h",
  "antigravity:3p-weekly": "C 周",
  "gemini-5h": "G 5h",
  "gemini-weekly": "G 周",
  "3p-5h": "C 5h",
  "3p-weekly": "C 周",
  "codex:session": "Codex 5h",
  "codex:weekly": "Codex 周",
  "codex:monthly": "Codex 月",
  "claude:session": "Claude 5h",
  "claude:weekly": "Claude 周",
  "copilot:chat": "Copilot Chat",
  "copilot:completions": "Copilot 补全",
  "gemini:session": "Gemini 5h",
  "gemini:weekly": "Gemini 周",
  "cursor:session": "Cursor 5h",
  "cursor:weekly": "Cursor 周",
  "deepseek:session": "DeepSeek 5h",
  "deepseek:weekly": "DeepSeek 周",
  "kimi:session": "Kimi 5h",
  "kimi:weekly": "Kimi 周",
  "minimax:session": "MiniMax 5h",
  "minimax:weekly": "MiniMax 周",
  "grok:session": "Grok 5h",
  "grok:weekly": "Grok 周",
  "opencode-go:session": "OpenCode Go 5h",
  "opencode-go:weekly": "OpenCode Go 周",
  "zcode:session": "ZCode 5h",
  "zcode:weekly": "ZCode 周",
  "muse:session": "Muse 5h",
  "muse:weekly": "Muse 周",
  "codebuddy:credits": "CodeBuddy",
  "doubao:credits": "豆包",
};

export function normalizeLowThreshold(val) {
  const num = Number(val);
  if (ALLOWED_LOW_THRESHOLDS.includes(num)) return num;
  return DEFAULT_LOW_THRESHOLD;
}

export function normalizeRingConfig(raw) {
  const arr = Array.isArray(raw) ? raw : [];
  return [0, 1, 2, 3].map((idx) => {
    const val = arr[idx];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
    return "auto";
  });
}

export function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

export function formatCompactReset(resetAt, pct, nowMs = Date.now()) {
  if (!resetAt) {
    return pct === 100 ? "满额" : "重置未知";
  }
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) return String(resetAt);
  const diffMs = target.getTime() - nowMs;
  if (diffMs <= 0) return "即将重置";
  const mins = Math.floor(diffMs / 60000);
  const days = Math.floor(mins / (24 * 60));
  const hours = Math.floor((mins % (24 * 60)) / 60);
  const remMins = mins % 60;
  if (days > 0) return `${days}d${hours}h`;
  if (hours > 0) return `${hours}h${remMins}m`;
  return `${remMins}m`;
}

export function formatDeadCountdown(resetAt, nowMs = Date.now()) {
  if (!resetAt) return "等待额度重置";
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) return "等待额度重置";
  const diffSec = Math.floor((target.getTime() - nowMs) / 1000);
  if (diffSec <= 0) return "即将重置";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}d${pad2(hours)}h${pad2(mins)}m${pad2(secs)}s 后重置`;
  if (hours > 0) return `${hours}h${pad2(mins)}m${pad2(secs)}s 后重置`;
  if (mins > 0) return `${mins}m${pad2(secs)}s 后重置`;
  return `${secs}s 后重置`;
}

function matchesTargetId(item, targetId) {
  if (!item || !targetId) return false;
  if (item.id === targetId || item.legacyId === targetId) return true;
  if (LEGACY_ID_MAP[targetId] && item.id === LEGACY_ID_MAP[targetId]) return true;
  if (item.id && LEGACY_ID_MAP[item.id] === targetId) return true;
  return false;
}

export function resolveSlotMetadata(slotValue, item, index, slotDefaults = SLOT_DEFAULTS) {
  const defaultMeta = slotDefaults[index] || { key: `slot-${index}`, label: `圆环 ${index + 1}` };
  if (slotValue === "none") {
    return {
      key: defaultMeta.key,
      label: "",
      color: "",
      hidden: true,
      configValue: "none",
      item: null,
    };
  }

  let label = defaultMeta.label;
  if (item) {
    label =
      item.shortLabel ||
      SLOT_LABEL_TABLE[item.id] ||
      SLOT_LABEL_TABLE[item.legacyId] ||
      (item.group ? `${item.group}${item.window ? ` ${item.window}` : ""}` : defaultMeta.label);
  } else if (slotValue && slotValue !== "auto") {
    label = SLOT_LABEL_TABLE[slotValue] || slotValue;
  }

  const color =
    item?.color ||
    SLOT_COLOR_TABLE[item?.id] ||
    SLOT_COLOR_TABLE[item?.legacyId] ||
    SLOT_COLOR_TABLE[slotValue] ||
    SLOT_FALLBACK_COLORS[index] ||
    "#38bdf8";

  return {
    key: defaultMeta.key,
    label,
    color,
    hidden: false,
    configValue: slotValue || "auto",
    item: item || null,
  };
}

export function mapBucketsToFourGauges(
  quotas,
  slotDefaults = SLOT_DEFAULTS,
  ringConfig = DEFAULT_RING_SLOTS,
) {
  const list = Array.isArray(quotas) ? quotas : [];
  const config = normalizeRingConfig(ringConfig);
  const usedItems = new Set();
  const matchedItems = [null, null, null, null];

  // Pass 1: Bind explicit non-auto, non-none slots first so they are never stolen by auto slots
  for (let i = 0; i < 4; i += 1) {
    const val = config[i];
    if (val === "auto" || val === "none") continue;
    const found = list.find((q) => !usedItems.has(q) && matchesTargetId(q, val)) || null;
    if (found) {
      usedItems.add(found);
      matchedItems[i] = found;
    }
  }

  // Pass 2: Fill "auto" slots using priority list, then any remaining live buckets
  for (let i = 0; i < 4; i += 1) {
    if (config[i] !== "auto") continue;
    let picked = null;
    for (const prioId of AUTO_RING_PRIORITY) {
      const candidate = list.find((q) => !usedItems.has(q) && matchesTargetId(q, prioId));
      if (candidate) {
        picked = candidate;
        break;
      }
    }
    if (!picked) {
      picked = list.find((q) => !usedItems.has(q)) || null;
    }
    if (picked) {
      usedItems.add(picked);
      matchedItems[i] = picked;
    }
  }

  return [0, 1, 2, 3].map((i) => resolveSlotMetadata(config[i], matchedItems[i], i, slotDefaults));
}

function getSlotResetPriority(slot) {
  const item = slot?.item;
  if (!item) return 0;
  if (typeof item.windowMinutes === "number" && Number.isFinite(item.windowMinutes)) {
    return item.windowMinutes;
  }
  const idAndWin = `${item.id || ""} ${item.window || ""} ${item.bucketName || ""}`;
  if (/month|月/i.test(idAndWin)) return 43200;
  if (/week|周/i.test(idAndWin)) return 10080;
  if (/5h|five\s*hour/i.test(idAndWin)) return 300;
  return 1;
}

function isSlotLow(slot, threshold) {
  const item = slot?.item;
  if (!item || slot?.hidden) return false;
  if (
    item.kind === "credits" &&
    typeof item.creditsRemaining === "number" &&
    typeof item.creditsLowThreshold === "number" &&
    item.creditsLowThreshold > 0
  ) {
    return item.creditsRemaining <= item.creditsLowThreshold;
  }
  const pct = item.remainingPercent;
  return typeof pct === "number" && pct <= threshold;
}

function isSlotZero(slot) {
  const item = slot?.item;
  if (!item || slot?.hidden) return false;
  if (item.kind === "credits" && typeof item.creditsRemaining === "number") {
    return item.creditsRemaining <= 0;
  }
  const pct = item.remainingPercent;
  return typeof pct === "number" && pct <= 0;
}

export function evaluateQuotaVisualState(slots, lowThreshold = DEFAULT_LOW_THRESHOLD) {
  const threshold = normalizeLowThreshold(lowThreshold);
  const safeSlots = Array.isArray(slots) ? slots : [];
  const alertFlags = safeSlots.map((slot) => isSlotLow(slot, threshold));

  const visibleSlots = safeSlots.filter((slot) => {
    if (slot?.hidden || !slot?.item) return false;
    return (
      typeof slot.item.remainingPercent === "number" ||
      typeof slot.item.creditsRemaining === "number"
    );
  });

  const isQuotaWeak = visibleSlots.some((slot) => isSlotLow(slot, threshold));

  const zeroSlots = visibleSlots.filter((slot) => isSlotZero(slot));
  const isQuotaDead = zeroSlots.length > 0;
  let deadResetAt = null;
  if (isQuotaDead) {
    const sorted = [...zeroSlots].sort((a, b) => getSlotResetPriority(b) - getSlotResetPriority(a));
    deadResetAt = sorted[0]?.item?.resetAt || null;
  }

  return {
    threshold,
    alertFlags,
    isQuotaWeak,
    isQuotaDead,
    deadResetAt,
  };
}

export function mergeSnapshotWithFallback(
  prevState,
  nextSnap,
  lowThreshold = DEFAULT_LOW_THRESHOLD,
  slotDefaults = SLOT_DEFAULTS,
  ringConfig = DEFAULT_RING_SLOTS,
) {
  const threshold = normalizeLowThreshold(lowThreshold);
  const normalizedRing = normalizeRingConfig(ringConfig);
  const quotas = Array.isArray(nextSnap?.quotas) ? nextSnap.quotas : [];
  const isHealthy = Boolean(nextSnap && (nextSnap.status === "ok" || nextSnap.isDemo) && quotas.length > 0);

  if (isHealthy) {
    const slots = mapBucketsToFourGauges(quotas, slotDefaults, normalizedRing);
    const evalState = evaluateQuotaVisualState(slots, threshold);
    return {
      snapshot: nextSnap,
      slots,
      ringConfig: normalizedRing,
      hasValidSnapshot: true,
      isStale: false,
      lastGoodCheckedAt: nextSnap.checkedAt || new Date().toISOString(),
      lastGoodCredits: nextSnap.credits || null,
      lastErrorMessage: "",
      ...evalState,
    };
  }

  if (prevState?.hasValidSnapshot && Array.isArray(prevState.slots) && prevState.slots.length === 4) {
    const prevQuotas = Array.isArray(prevState.snapshot?.quotas) ? prevState.snapshot.quotas : [];
    const slots =
      prevQuotas.length > 0
        ? mapBucketsToFourGauges(prevQuotas, slotDefaults, normalizedRing)
        : prevState.slots;
    const evalState = evaluateQuotaVisualState(slots, threshold);
    return {
      snapshot: prevState.snapshot,
      slots,
      ringConfig: normalizedRing,
      hasValidSnapshot: true,
      isStale: true,
      lastGoodCheckedAt: prevState.lastGoodCheckedAt || null,
      lastGoodCredits: prevState.lastGoodCredits || null,
      lastErrorMessage: nextSnap?.message || "查询失败",
      ...evalState,
    };
  }

  const slots = mapBucketsToFourGauges([], slotDefaults, normalizedRing);
  const evalState = evaluateQuotaVisualState(slots, threshold);
  return {
    snapshot: nextSnap || { status: "error", quotas: [] },
    slots,
    ringConfig: normalizedRing,
    hasValidSnapshot: false,
    isStale: false,
    lastGoodCheckedAt: null,
    lastGoodCredits: null,
    lastErrorMessage: nextSnap?.message || "",
    ...evalState,
  };
}

export function formatCreditsCompact(credits) {
  if (!credits || typeof credits.remaining !== "number") return "";
  if (typeof credits.total === "number") {
    return `Credits ${credits.remaining}/${credits.total}`;
  }
  return `Credits ${credits.remaining}`;
}

function formatClockHHMM(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatCreditNumber(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "";
  return Number.isInteger(n) ? n.toLocaleString("en-US") : String(n);
}

export function formatGaugeTooltip(
  slot,
  { isStale = false, lastGoodCheckedAt = null, lastErrorMessage = "", credits = null, nowMs = Date.now() } = {},
) {
  if (!slot || slot.hidden) return "";
  const parts = [];
  if (slot.item?.kind === "credits" && typeof slot.item.creditsRemaining === "number") {
    const remTxt = formatCreditNumber(slot.item.creditsRemaining);
    const totalTxt =
      typeof slot.item.creditsTotal === "number" && slot.item.creditsTotal > 0
        ? ` / ${formatCreditNumber(slot.item.creditsTotal)}`
        : "";
    const unit = slot.item.creditsUnit || "积分";
    const pctSuffix =
      typeof slot.item.remainingPercent === "number" ? ` (${slot.item.remainingPercent}%)` : "";
    let line = `${slot.label} · 剩余 ${remTxt}${totalTxt} ${unit}${pctSuffix}`;
    if (typeof slot.item.creditsExpiringSoon === "number" && slot.item.creditsExpiringSoon > 0) {
      line += ` · 近期到期 ${formatCreditNumber(slot.item.creditsExpiringSoon)}`;
    }
    parts.push(line);
  } else if (slot.item && typeof slot.item.remainingPercent === "number") {
    const resetTxt = formatCompactReset(slot.item.resetAt, slot.item.remainingPercent, nowMs);
    parts.push(`${slot.label} · ${slot.item.remainingPercent}% · ${resetTxt}`);
  } else {
    parts.push(`${slot.label} · 暂无数据`);
  }

  if (slot.item?.kind !== "credits") {
    const creditsTxt = formatCreditsCompact(credits);
    if (creditsTxt) {
      parts.push(creditsTxt);
    }
  }

  if (isStale) {
    const hhmm = formatClockHHMM(lastGoodCheckedAt);
    const errSuffix = lastErrorMessage && !lastErrorMessage.includes("超时") ? "查询失败" : "数据过期";
    parts.push(hhmm ? `${errSuffix}(${hhmm})` : errSuffix);
  }

  return parts.join(" · ");
}

if (typeof globalThis !== "undefined") {
  globalThis.__HUD_CORE = {
    DEFAULT_LOW_THRESHOLD,
    ALLOWED_LOW_THRESHOLDS,
    DEFAULT_RING_SLOTS,
    SLOT_DEFAULTS,
    AUTO_RING_PRIORITY,
    normalizeLowThreshold,
    normalizeRingConfig,
    resolveSlotMetadata,
    pad2,
    formatCompactReset,
    formatDeadCountdown,
    mapBucketsToFourGauges,
    evaluateQuotaVisualState,
    mergeSnapshotWithFallback,
    formatCreditsCompact,
    formatGaugeTooltip,
  };
}
