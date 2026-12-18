const PRESET_RING_OPTIONS = [
  { value: "antigravity:gemini-5h", label: "Antigravity · Gemini 5h" },
  { value: "antigravity:gemini-weekly", label: "Antigravity · Gemini 周" },
  { value: "antigravity:3p-5h", label: "Antigravity · Claude/GPT 5h" },
  { value: "antigravity:3p-weekly", label: "Antigravity · Claude/GPT 周" },
  { value: "codex:session", label: "Codex · 5h" },
  { value: "codex:weekly", label: "Codex · 周" },
  { value: "codex:monthly", label: "Codex · 月" },
  { value: "claude:session", label: "Claude · 5h" },
  { value: "claude:weekly", label: "Claude · 周" },
  { value: "copilot:chat", label: "Copilot · Chat" },
  { value: "copilot:completions", label: "Copilot · Completions" },
  { value: "gemini:session", label: "Gemini CLI · 5h" },
  { value: "gemini:weekly", label: "Gemini CLI · 周" },
  { value: "cursor:session", label: "Cursor · 5h" },
  { value: "cursor:weekly", label: "Cursor · 周" },
  { value: "deepseek:session", label: "DeepSeek · 5h" },
  { value: "deepseek:weekly", label: "DeepSeek · 周" },
  { value: "kimi:session", label: "Kimi · 5h" },
  { value: "kimi:weekly", label: "Kimi · 周" },
  { value: "minimax:session", label: "MiniMax · 5h" },
  { value: "minimax:weekly", label: "MiniMax · 周" },
  { value: "grok:session", label: "Grok · 5h" },
  { value: "grok:weekly", label: "Grok · 周" },
  { value: "opencode-go:session", label: "OpenCode Go · 5h" },
  { value: "opencode-go:weekly", label: "OpenCode Go · 周" },
  { value: "zcode:session", label: "ZCode · 5h" },
  { value: "zcode:weekly", label: "ZCode · 周" },
  { value: "muse:session", label: "Muse · 5h" },
  { value: "muse:weekly", label: "Muse · 周" },
  { value: "codebuddy:credits", label: "CodeBuddy · 剩余积分" },
  { value: "doubao:credits", label: "豆包 · 剩余积分" },
];

const FALLBACK_CREDIT_PRESETS = {
  codebuddy: {
    id: "codebuddy",
    name: "CodeBuddy",
    color: "#06b6d4",
    unit: "积分",
    regions: {
      cn: { label: "国内版 (codebuddy.cn)" },
      workbuddy: { label: "WorkBuddy (workbuddy.cn)" },
      global: { label: "国际版 (codebuddy.ai)" },
      custom: { label: "自定义网址" },
    },
  },
  doubao: {
    id: "doubao",
    name: "豆包",
    color: "#ec4899",
    unit: "积分",
    regions: {
      cn: { label: "国内版 (doubao.com)" },
      global: { label: "国际版 (cici.com)" },
      custom: { label: "自定义网址" },
    },
  },
};

const state = {
  snapshot: null,
  ringConfig: ["auto", "auto", "auto", "auto"],
  creditConfig: null,
  creditCache: {},
  dailyClaim: {},
  creditPresets: FALLBACK_CREDIT_PRESETS,
  creditBusy: {},
  claimBusy: {},
  loading: false,
  hudRunning: false,
  hudBusy: false,
  isDemoMode: false,
  trendRange: "24h",
};

const el = {
  subtitle: document.getElementById("qm-subtitle"),
  statusBadge: document.getElementById("qm-status-badge"),
  hudBtn: document.getElementById("qm-hud-btn"),
  demoBtn: document.getElementById("qm-demo-btn"),
  refreshBtn: document.getElementById("qm-refresh-btn"),
  summary: document.getElementById("qm-summary"),
  planValue: document.getElementById("qm-plan-value"),
  creditsValue: document.getElementById("qm-credits-value"),
  checkedValue: document.getElementById("qm-checked-value"),
  notice: document.getElementById("qm-notice"),
  providersStrip: document.getElementById("qm-providers-strip"),
  ringsStatus: document.getElementById("qm-rings-status"),
  ringsResetBtn: document.getElementById("qm-rings-reset"),
  ringSelects: [
    document.getElementById("qm-ring-0"),
    document.getElementById("qm-ring-1"),
    document.getElementById("qm-ring-2"),
    document.getElementById("qm-ring-3"),
  ],
  creditsStatus: document.getElementById("qm-credits-status"),
  claimSummary: document.getElementById("qm-claim-summary"),
  claimAllBtn: document.getElementById("qm-claim-all-btn"),
  creditsList: document.getElementById("qm-credits-list"),
  trendBar: document.getElementById("qm-trend-bar"),
  range24hBtn: document.getElementById("qm-range-24h"),
  range7dBtn: document.getElementById("qm-range-7d"),
  exportJsonBtn: document.getElementById("qm-export-json"),
  exportCsvBtn: document.getElementById("qm-export-csv"),
  content: document.getElementById("qm-content"),
  rawDetails: document.getElementById("qm-raw-details"),
  rawPre: document.getElementById("qm-raw-pre"),
};

function syncTheme(themePayload) {
  const isDark =
    themePayload?.colorScheme === "dark" ||
    themePayload === "dark" ||
    document.documentElement.classList.contains("dark");
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
}

function clearElement(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function formatTime(isoStr) {
  if (!isoStr) return "—";
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return String(isoStr);
  return date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatResetLabel(resetAt, remainingPercent) {
  if (!resetAt) {
    return remainingPercent === 100 ? "满额 · 暂未开始计时" : "重置时间: 未知";
  }
  const target = new Date(resetAt);
  if (Number.isNaN(target.getTime())) {
    return `重置: ${resetAt}`;
  }
  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) {
    return `重置: ${target.toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  }
  const totalMin = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMin / (24 * 60));
  const hours = Math.floor((totalMin % (24 * 60)) / 60);
  const mins = totalMin % 60;
  const rel =
    days > 0
      ? `${days} 天 ${hours} 小时后`
      : hours > 0
        ? `${hours} 小时 ${mins} 分钟后`
        : `${mins} 分钟后`;
  return `${rel}重置 (${target.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  })})`;
}

function getBadgeInfo(snapshot) {
  if (!snapshot) return { text: "等待数据", cls: "qm-badge--neutral" };
  if (snapshot.isDemo || snapshot.status === "demo") {
    return { text: "示例预览", cls: "qm-badge--info" };
  }
  if (snapshot.throttled) {
    return { text: `冷却缓存 · ${snapshot.cooldownRemainingSec}s`, cls: "qm-badge--warn" };
  }
  if (snapshot.status === "ok") {
    return snapshot.cached
      ? { text: `缓存 · ${snapshot.cacheAgeSec}s 前`, cls: "qm-badge--ok" }
      : { text: "实时数据", cls: "qm-badge--ok" };
  }
  if (
    snapshot.status === "cli_missing" ||
    snapshot.status === "auth_required" ||
    snapshot.status === "api_key_mode" ||
    snapshot.status === "unavailable"
  ) {
    return { text: "未绑定 AI", cls: "qm-badge--warn" };
  }
  return { text: "查询异常", cls: "qm-badge--danger" };
}

function updateHudButton(hudStatus) {
  if (hudStatus && typeof hudStatus.running === "boolean") {
    state.hudRunning = hudStatus.running;
  }
  if (!el.hudBtn) return;
  el.hudBtn.disabled = state.hudBusy;
  if (state.hudBusy) {
    el.hudBtn.textContent = state.hudRunning ? "关闭中..." : "启动中...";
  } else {
    el.hudBtn.textContent = state.hudRunning ? "关闭桌宠" : "打开桌宠";
  }
}

function setButtonsBusy(busy) {
  state.loading = busy;
  el.refreshBtn.disabled = busy;
  el.demoBtn.disabled = busy;
  el.refreshBtn.textContent = busy ? "查询中..." : "刷新";
}

function renderProvidersStrip(providers) {
  if (!el.providersStrip) return;
  clearElement(el.providersStrip);
  if (!Array.isArray(providers) || providers.length === 0) {
    el.providersStrip.hidden = true;
    return;
  }
  const activeProviders = providers.filter((p) => p.status === "ok" && p.bucketCount > 0);
  if (activeProviders.length === 0) {
    el.providersStrip.hidden = true;
    return;
  }
  el.providersStrip.hidden = false;
  for (const prov of activeProviders) {
    const pill = document.createElement("span");
    pill.className = "qm-provider-pill is-ok";
    const dot = document.createElement("span");
    dot.className = "qm-provider-dot";
    const matchingQuota = state.snapshot?.quotas?.find((q) => q.provider === prov.id);
    if (matchingQuota?.color) {
      dot.style.background = matchingQuota.color;
    }
    pill.appendChild(dot);
    const label = document.createElement("span");
    label.textContent = prov.planType ? `${prov.name} (${prov.planType})` : prov.name;
    pill.appendChild(label);
    el.providersStrip.appendChild(pill);
  }
}

function renderRingSelectOptions(statusMsg = null) {
  const quotas = Array.isArray(state.snapshot?.quotas) ? state.snapshot.quotas : [];
  const liveById = new Map();
  for (const q of quotas) {
    if (q.id) liveById.set(q.id, q);
  }

  el.ringSelects.forEach((selectEl, idx) => {
    if (!selectEl) return;
    const currentValue = state.ringConfig[idx] || "auto";
    clearElement(selectEl);

    const autoOpt = document.createElement("option");
    autoOpt.value = "auto";
    autoOpt.textContent = "自动分配 (Auto)";
    selectEl.appendChild(autoOpt);

    if (quotas.length > 0) {
      const liveGroup = document.createElement("optgroup");
      liveGroup.label = "当前已绑定 AI 额度";
      for (const q of quotas) {
        const opt = document.createElement("option");
        opt.value = q.id;
        const pct =
          q.kind === "credits" && q.remainingText
            ? `${q.remainingText}`
            : q.remainingPercent !== null && q.remainingPercent !== undefined
              ? `${q.remainingPercent}%`
              : "—";
        opt.textContent = `${q.group || q.providerName || q.id} · ${q.window || ""} (${pct})`;
        liveGroup.appendChild(opt);
      }
      selectEl.appendChild(liveGroup);
    }

    const otherPresets = PRESET_RING_OPTIONS.filter((p) => !liveById.has(p.value));
    if (otherPresets.length > 0) {
      const presetGroup = document.createElement("optgroup");
      presetGroup.label = "其他 Orca 支持的 AI";
      for (const preset of otherPresets) {
        const opt = document.createElement("option");
        opt.value = preset.value;
        opt.textContent = preset.label;
        presetGroup.appendChild(opt);
      }
      selectEl.appendChild(presetGroup);
    }

    if (
      currentValue !== "auto" &&
      currentValue !== "none" &&
      !liveById.has(currentValue) &&
      !PRESET_RING_OPTIONS.some((p) => p.value === currentValue)
    ) {
      const customOpt = document.createElement("option");
      customOpt.value = currentValue;
      customOpt.textContent = currentValue;
      selectEl.appendChild(customOpt);
    }

    const noneOpt = document.createElement("option");
    noneOpt.value = "none";
    noneOpt.textContent = "隐藏该圆环";
    selectEl.appendChild(noneOpt);

    selectEl.value = currentValue;
  });

  if (el.ringsStatus) {
    if (statusMsg) {
      el.ringsStatus.textContent = statusMsg;
    } else {
      const allAuto = state.ringConfig.every((v) => v === "auto");
      el.ringsStatus.textContent = allAuto ? "自动分配" : "已自定义";
    }
  }
}

function getCreditStatusBadge(entry) {
  if (!entry) return { text: "未抓取", cls: "qm-badge--neutral" };
  if (entry.status === "ok" && typeof entry.remaining === "number") {
    const rem = entry.remaining.toLocaleString("en-US");
    const tot = typeof entry.total === "number" && entry.total > 0 ? ` / ${entry.total.toLocaleString("en-US")}` : "";
    return { text: `剩余 ${rem}${tot} 积分`, cls: "qm-badge--ok" };
  }
  if (entry.status === "login_required") {
    return { text: "需要登录", cls: "qm-badge--warn" };
  }
  if (entry.status === "parse_needed") {
    return { text: "未识别到积分", cls: "qm-badge--warn" };
  }
  return { text: "抓取异常", cls: "qm-badge--danger" };
}

function getTodayDateKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isDailyClaimedToday(claimEntry) {
  if (!claimEntry || typeof claimEntry !== "object") return false;
  return (
    claimEntry.date === getTodayDateKey() &&
    (claimEntry.status === "claimed" || claimEntry.status === "already_claimed")
  );
}

function renderCreditAccounts() {
  if (!el.creditsList) return;
  clearElement(el.creditsList);

  const presets = state.creditPresets || FALLBACK_CREDIT_PRESETS;
  const config = state.creditConfig || {};
  const providerIds = Object.keys(presets);
  const anyClaimBusy = Boolean(state.claimBusy.all) || providerIds.some((id) => state.claimBusy[id]);
  const claimedCount = providerIds.filter((id) => isDailyClaimedToday(state.dailyClaim?.[id])).length;

  if (el.claimSummary) {
    el.claimSummary.textContent = `今日每日额度：已领 ${claimedCount}/${providerIds.length}（WorkBuddy · 豆包）`;
  }
  if (el.claimAllBtn) {
    el.claimAllBtn.disabled = anyClaimBusy;
    el.claimAllBtn.textContent = state.claimBusy.all ? "领取中..." : "一键领每日额度";
  }

  for (const [providerId, preset] of Object.entries(presets)) {
    const cfg = config[providerId] || {
      region: "cn",
      customUrl: "",
      maxBaseline: 0,
      lowAlertThreshold: 0,
    };
    const entry = state.creditCache?.[providerId] || null;
    const claimEntry = state.dailyClaim?.[providerId] || null;
    const claimedToday = isDailyClaimedToday(claimEntry);
    const isBusy = Boolean(state.creditBusy[providerId]);
    const isClaimBusy = Boolean(state.claimBusy[providerId] || state.claimBusy.all);

    const item = document.createElement("div");
    item.className = "qm-credit-item";

    const head = document.createElement("div");
    head.className = "qm-credit-head";

    const title = document.createElement("span");
    title.className = "qm-credit-title";
    const dot = document.createElement("span");
    dot.className = "qm-provider-dot";
    dot.style.background = preset.color || "#38bdf8";
    title.appendChild(dot);
    title.appendChild(document.createTextNode(preset.name));

    const badgeInfo = getCreditStatusBadge(entry);
    const badge = document.createElement("span");
    badge.className = `qm-badge ${badgeInfo.cls}`;
    badge.textContent = badgeInfo.text;

    head.appendChild(title);
    head.appendChild(badge);
    item.appendChild(head);

    const controls = document.createElement("div");
    controls.className = "qm-credit-controls";

    // Region select
    const regionField = document.createElement("label");
    regionField.className = "qm-credit-field";
    regionField.textContent = "平台版本";
    const regionSelect = document.createElement("select");
    regionSelect.className = "qm-ring-select";
    for (const [rKey, rMeta] of Object.entries(preset.regions || {})) {
      const opt = document.createElement("option");
      opt.value = rKey;
      opt.textContent = rMeta.label || rKey;
      regionSelect.appendChild(opt);
    }
    regionSelect.value = cfg.region || "cn";
    regionSelect.addEventListener("change", () => {
      void saveCreditConfig(providerId, { region: regionSelect.value });
    });
    regionField.appendChild(regionSelect);
    controls.appendChild(regionField);

    // Max baseline input
    const baseField = document.createElement("label");
    baseField.className = "qm-credit-field";
    baseField.textContent = "满环基准(0=自动)";
    const baseInput = document.createElement("input");
    baseInput.type = "number";
    baseInput.min = "0";
    baseInput.className = "qm-credit-input";
    baseInput.value = String(cfg.maxBaseline || 0);
    baseInput.addEventListener("change", () => {
      const v = Math.max(0, Math.floor(Number(baseInput.value) || 0));
      void saveCreditConfig(providerId, { maxBaseline: v });
    });
    baseField.appendChild(baseInput);
    controls.appendChild(baseField);

    // Low alert input
    const alertField = document.createElement("label");
    alertField.className = "qm-credit-field";
    alertField.textContent = "低分预警(0=按%)";
    const alertInput = document.createElement("input");
    alertInput.type = "number";
    alertInput.min = "0";
    alertInput.className = "qm-credit-input";
    alertInput.value = String(cfg.lowAlertThreshold || 0);
    alertInput.addEventListener("change", () => {
      const v = Math.max(0, Math.floor(Number(alertInput.value) || 0));
      void saveCreditConfig(providerId, { lowAlertThreshold: v });
    });
    alertField.appendChild(alertInput);
    controls.appendChild(alertField);

    item.appendChild(controls);

    if (cfg.region === "custom" || cfg.customUrl) {
      const urlRow = document.createElement("div");
      urlRow.className = "qm-credit-url-row";
      const urlInput = document.createElement("input");
      urlInput.type = "url";
      urlInput.className = "qm-credit-input";
      urlInput.placeholder = "自定义页面地址 (https://...)";
      urlInput.value = cfg.customUrl || "";
      urlInput.addEventListener("change", () => {
        void saveCreditConfig(providerId, { customUrl: urlInput.value.trim() });
      });
      urlRow.appendChild(urlInput);
      item.appendChild(urlRow);
    }

    const actions = document.createElement("div");
    actions.className = "qm-credit-actions";

    const timeNote = document.createElement("span");
    timeNote.className = "qm-rings-tip";
    timeNote.textContent = entry?.checkedAt ? `更新: ${formatTime(entry.checkedAt)}` : "需先在 Orca 浏览器登录";
    actions.appendChild(timeNote);

    const btns = document.createElement("div");
    btns.className = "qm-credit-btns";

    const loginBtn = document.createElement("button");
    loginBtn.type = "button";
    loginBtn.className = "qm-btn qm-btn--ghost qm-btn--xs";
    loginBtn.textContent = "登录账号";
    loginBtn.disabled = isBusy || isClaimBusy;
    loginBtn.addEventListener("click", () => void triggerCreditLogin(providerId));

    const claimBtn = document.createElement("button");
    claimBtn.type = "button";
    claimBtn.className = claimedToday ? "qm-btn qm-btn--ghost qm-btn--xs" : "qm-btn qm-btn--secondary qm-btn--xs";
    claimBtn.textContent = isClaimBusy ? "领取中..." : claimedToday ? "今日已领" : "领每日额度";
    claimBtn.disabled = isBusy || isClaimBusy;
    claimBtn.addEventListener("click", () => void triggerDailyClaim(providerId));

    const fetchBtn = document.createElement("button");
    fetchBtn.type = "button";
    fetchBtn.className = "qm-btn qm-btn--primary qm-btn--xs";
    fetchBtn.textContent = isBusy ? "抓取中..." : "抓取积分";
    fetchBtn.disabled = isBusy || isClaimBusy;
    fetchBtn.addEventListener("click", () => void triggerCreditRefresh(providerId));

    btns.appendChild(loginBtn);
    btns.appendChild(claimBtn);
    btns.appendChild(fetchBtn);
    actions.appendChild(btns);
    item.appendChild(actions);

    if (claimEntry?.message && (claimEntry.date === getTodayDateKey() || claimEntry.status === "error" || claimEntry.status === "opened_for_manual" || claimEntry.status === "app_not_running")) {
      const claimMsg = document.createElement("p");
      claimMsg.className = "qm-claim-msg";
      claimMsg.textContent = claimEntry.message;
      item.appendChild(claimMsg);
    }

    if (entry?.message) {
      const msg = document.createElement("p");
      msg.className = "qm-credit-msg";
      msg.textContent = entry.message;
      item.appendChild(msg);
    }

    if (entry?.status === "parse_needed" && entry?.rawExcerpt) {
      const det = document.createElement("details");
      det.className = "qm-credit-excerpt";
      const sum = document.createElement("summary");
      sum.textContent = "查看抓取到的页面文本片段";
      const pre = document.createElement("pre");
      pre.textContent = entry.rawExcerpt;
      det.appendChild(sum);
      det.appendChild(pre);
      item.appendChild(det);
    }

    el.creditsList.appendChild(item);
  }
}

function buildSparklineSvg(points, statusKey) {
  const svgNs = "http://www.w3.org/2000/svg";
  const width = 96;
  const height = 26;
  const padY = 3;
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("class", "qm-sparkline");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("aria-hidden", "true");

  const vals = points.map((p) => Number(p.pct));
  const minVal = Math.max(0, Math.min(...vals) - 4);
  const maxVal = Math.min(100, Math.max(...vals) + 4);
  const span = Math.max(8, maxVal - minVal);

  const coords = points
    .map((pt, idx) => {
      const x = points.length === 1 ? width / 2 : (idx / (points.length - 1)) * (width - 4) + 2;
      const y = height - padY - ((Number(pt.pct) - minVal) / span) * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const line = document.createElementNS(svgNs, "polyline");
  line.setAttribute("class", `qm-sparkline-line qm-sparkline-line--${statusKey}`);
  line.setAttribute("points", coords);
  svg.appendChild(line);
  return svg;
}

function buildQuotaCardNode(item, history) {
  const card = document.createElement("article");
  card.className = "qm-card";

  const top = document.createElement("div");
  top.className = "qm-card-top";

  const titleBox = document.createElement("div");
  const title = document.createElement("h3");
  title.className = "qm-card-title";
  if (item.color) {
    const dot = document.createElement("span");
    dot.className = "qm-provider-dot";
    dot.style.background = item.color;
    title.appendChild(dot);
  }
  title.appendChild(document.createTextNode(item.group || "未知模型分组"));
  titleBox.appendChild(title);

  if (item.window || item.bucketName) {
    const win = document.createElement("span");
    win.className = "qm-card-window";
    win.textContent =
      item.bucketName && item.window && item.bucketName !== item.window
        ? `${item.window} · ${item.bucketName}`
        : item.bucketName || item.window;
    titleBox.appendChild(win);
  }

  const pct = document.createElement("span");
  const statusKey = item.status || "unknown";
  pct.className = `qm-pct qm-pct--${statusKey}`;
  if (item.kind === "credits" && item.remainingText) {
    pct.textContent = item.remainingText;
  } else {
    pct.textContent =
      item.remainingPercent !== null && item.remainingPercent !== undefined
        ? `${item.remainingPercent}%`
        : item.remainingText || "—";
  }

  top.appendChild(titleBox);
  top.appendChild(pct);
  card.appendChild(top);

  const track = document.createElement("div");
  track.className = "qm-bar-track";
  const fill = document.createElement("div");
  fill.className = `qm-bar-fill qm-bar-fill--${statusKey}`;
  const widthVal =
    item.remainingPercent !== null && item.remainingPercent !== undefined
      ? Math.max(0, Math.min(100, item.remainingPercent))
      : 0;
  fill.style.width = `${widthVal}%`;
  track.appendChild(fill);
  card.appendChild(track);

  const meta = document.createElement("div");
  meta.className = "qm-card-meta";

  const leftMeta = document.createElement("span");
  if (item.kind === "credits") {
    leftMeta.textContent = `满环比例: ${item.remainingPercent ?? "—"}%（基准 ${item.creditsBaseline ?? "自动"}）`;
  } else {
    leftMeta.textContent = item.remainingText ? `余量: ${item.remainingText}` : "Orca 账户实时额度";
  }

  const rightMeta = document.createElement("span");
  if (item.kind === "credits") {
    if (typeof item.creditsExpiringSoon === "number" && item.creditsExpiringSoon > 0) {
      const expPill = document.createElement("span");
      expPill.className = "qm-expiry-pill";
      expPill.textContent = `近期到期 ${item.creditsExpiringSoon.toLocaleString("en-US")}`;
      rightMeta.appendChild(expPill);
    } else {
      rightMeta.textContent = "积分余额";
    }
  } else {
    rightMeta.textContent = formatResetLabel(item.resetAt, item.remainingPercent);
  }

  meta.appendChild(leftMeta);
  meta.appendChild(rightMeta);
  card.appendChild(meta);

  const trend =
    item.id && history
      ? history.ranges?.[state.trendRange]?.[item.id] ||
        history.ranges?.[state.trendRange]?.[item.legacyId] ||
        history.buckets?.[item.id] ||
        history.buckets?.[item.legacyId] ||
        null
      : null;
  if (trend && Array.isArray(trend.points) && trend.points.length >= 2) {
    const trendRow = document.createElement("div");
    trendRow.className = "qm-trend-row";
    trendRow.appendChild(buildSparklineSvg(trend.points, statusKey));

    const etaPill = document.createElement("span");
    etaPill.className = "qm-eta-pill";
    if (trend.burnRatePerHour && trend.etaText) {
      etaPill.textContent = `-${trend.burnRatePerHour}%/h · ${trend.etaText}`;
      if (trend.willExhaustBeforeReset === false) {
        etaPill.classList.add("qm-eta-pill--ok");
      } else if (trend.etaMinutes !== null && trend.etaMinutes <= 60) {
        etaPill.classList.add("qm-eta-pill--critical");
      } else if (trend.etaMinutes !== null && trend.etaMinutes <= 180) {
        etaPill.classList.add("qm-eta-pill--warn");
      }
    } else {
      etaPill.textContent = `近 ${trend.points.length} 次采样 · 消耗平稳`;
    }
    trendRow.appendChild(etaPill);
    card.appendChild(trendRow);
  }

  if (item.modelsSummary) {
    const desc = document.createElement("p");
    desc.className = "qm-card-desc";
    desc.textContent = item.modelsSummary;
    card.appendChild(desc);
  }

  return card;
}

function renderQuotaCards(quotas, history) {
  const wrap = document.createElement("div");
  wrap.className = "qm-content";

  const creditItems = quotas.filter((q) => q.kind === "credits");
  const rateItems = quotas.filter((q) => q.kind !== "credits");

  if (rateItems.length > 0 && creditItems.length > 0) {
    const rateLabel = document.createElement("div");
    rateLabel.className = "qm-section-label";
    rateLabel.textContent = "周期限额型 AI";
    wrap.appendChild(rateLabel);
  }
  if (rateItems.length > 0) {
    const grid = document.createElement("div");
    grid.className = "qm-grid";
    for (const item of rateItems) {
      grid.appendChild(buildQuotaCardNode(item, history));
    }
    wrap.appendChild(grid);
  }

  if (creditItems.length > 0) {
    if (rateItems.length > 0) {
      const creditLabel = document.createElement("div");
      creditLabel.className = "qm-section-label";
      creditLabel.textContent = "积分余额型 AI";
      wrap.appendChild(creditLabel);
    }
    const creditGrid = document.createElement("div");
    creditGrid.className = "qm-grid";
    for (const item of creditItems) {
      creditGrid.appendChild(buildQuotaCardNode(item, history));
    }
    wrap.appendChild(creditGrid);
  }

  return wrap;
}

function renderDiagnosticCard(snapshot) {
  const box = document.createElement("section");
  box.className = "qm-diag";

  const heading = document.createElement("h2");
  if (snapshot.status === "cli_missing") {
    heading.textContent = "未检测到 `orca` / `agy` CLI";
  } else if (snapshot.status === "unavailable") {
    heading.textContent = "暂未检测到已绑定的 AI 额度";
  } else if (snapshot.status === "auth_required") {
    heading.textContent = "需要登录对应 AI CLI";
  } else if (snapshot.status === "api_key_mode") {
    heading.textContent = "当前处于 API Key 计费模式";
  } else {
    heading.textContent = "未能读取实时额度";
  }
  box.appendChild(heading);

  if (snapshot.message) {
    const desc = document.createElement("p");
    desc.textContent = snapshot.message;
    box.appendChild(desc);
  }

  if (Array.isArray(snapshot.hints) && snapshot.hints.length > 0) {
    const list = document.createElement("ul");
    list.className = "qm-hints";
    for (const hint of snapshot.hints) {
      const li = document.createElement("li");
      li.textContent = hint;
      list.appendChild(li);
    }
    box.appendChild(list);
  }

  const actions = document.createElement("div");
  actions.className = "qm-diag-actions";

  const previewBtn = document.createElement("button");
  previewBtn.type = "button";
  previewBtn.className = "qm-btn qm-btn--ghost";
  previewBtn.textContent = "预览示例界面效果";
  previewBtn.addEventListener("click", () => {
    void requestQuota({ preview: true });
  });
  actions.appendChild(previewBtn);

  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.className = "qm-btn qm-btn--primary";
  retryBtn.textContent = "重新检测";
  retryBtn.addEventListener("click", () => {
    void requestQuota({ forceRefresh: true });
  });
  actions.appendChild(retryBtn);

  box.appendChild(actions);
  return box;
}

function renderSnapshot(snapshot) {
  state.snapshot = snapshot;
  state.isDemoMode = Boolean(snapshot?.isDemo);
  el.demoBtn.textContent = state.isDemoMode ? "返回实时" : "示例预览";

  const badge = getBadgeInfo(snapshot);
  el.statusBadge.textContent = badge.text;
  el.statusBadge.className = `qm-badge ${badge.cls}`;

  const hasSummaryData =
    Boolean(snapshot.plan) ||
    Boolean(snapshot.credits && snapshot.credits.remaining !== null) ||
    (Array.isArray(snapshot.quotas) && snapshot.quotas.length > 0);

  if (hasSummaryData) {
    el.summary.hidden = false;
    el.planValue.textContent = snapshot.plan || "未提供";
    if (snapshot.credits && snapshot.credits.remaining !== null) {
      el.creditsValue.textContent =
        snapshot.credits.total !== null
          ? `${snapshot.credits.remaining} / ${snapshot.credits.total}`
          : String(snapshot.credits.remaining);
    } else {
      el.creditsValue.textContent = "暂无数据";
    }
    el.checkedValue.textContent = formatTime(snapshot.checkedAt);
  } else {
    el.summary.hidden = true;
  }

  if (snapshot.message && (snapshot.isDemo || snapshot.throttled || snapshot.status === "ok")) {
    el.notice.hidden = false;
    el.notice.className = `qm-notice ${
      snapshot.throttled ? "qm-notice--warn" : snapshot.isDemo ? "qm-notice--info" : ""
    }`;
    el.notice.textContent = snapshot.message;
  } else {
    el.notice.hidden = true;
    el.notice.textContent = "";
  }

  renderProvidersStrip(snapshot.providers);
  renderRingSelectOptions();

  clearElement(el.content);
  const hasQuotas = Array.isArray(snapshot.quotas) && snapshot.quotas.length > 0;
  el.trendBar.hidden = !hasQuotas;
  if (hasQuotas) {
    el.content.appendChild(renderQuotaCards(snapshot.quotas, snapshot.history));
  } else {
    el.content.appendChild(renderDiagnosticCard(snapshot));
  }

  const rawParts = [];
  if (snapshot.errorDetail) rawParts.push(`错误详情: ${snapshot.errorDetail}`);
  if (snapshot.rawExcerpt) rawParts.push(snapshot.rawExcerpt);

  if (rawParts.length > 0) {
    el.rawDetails.hidden = false;
    el.rawPre.textContent = rawParts.join("\n\n");
  } else {
    el.rawDetails.hidden = true;
    el.rawPre.textContent = "";
  }
}

function renderLoading(message = "正在查询剩余额度...") {
  clearElement(el.content);
  const loading = document.createElement("div");
  loading.className = "qm-loading";
  loading.textContent = message;
  el.content.appendChild(loading);
}

async function requestWorker(name, input = {}) {
  const orcaApi = window.orca;
  if (!orcaApi?.plugin?.request) {
    throw new Error("当前运行环境未挂载 Orca 插件桥接 (orca.plugin.request)");
  }
  return orcaApi.plugin.request(name, input);
}

async function loadCreditState() {
  try {
    const res = await requestWorker("credits.get", {});
    if (res?.presets) state.creditPresets = res.presets;
    if (res?.config) state.creditConfig = res.config;
    if (res?.cache) state.creditCache = res.cache;
    if (res?.dailyClaim) state.dailyClaim = res.dailyClaim;
    renderCreditAccounts();
  } catch {
    renderCreditAccounts();
  }
}

async function saveCreditConfig(providerId, patch) {
  try {
    if (el.creditsStatus) el.creditsStatus.textContent = "保存中...";
    const res = await requestWorker("credits.saveConfig", { providerId, patch });
    if (res?.config) state.creditConfig = res.config;
    if (res?.cache) state.creditCache = res.cache;
    if (res?.dailyClaim) state.dailyClaim = res.dailyClaim;
    if (res?.snapshot) renderSnapshot(res.snapshot);
    renderCreditAccounts();
    if (el.creditsStatus) el.creditsStatus.textContent = "已保存";
  } catch (err) {
    if (el.creditsStatus) {
      el.creditsStatus.textContent = `保存失败: ${err?.message || "未知错误"}`;
    }
  }
}

async function triggerCreditLogin(providerId) {
  try {
    if (el.creditsStatus) el.creditsStatus.textContent = "正在打开浏览器...";
    const res = await requestWorker("credits.login", { providerId });
    if (el.creditsStatus) {
      el.creditsStatus.textContent = res?.ok
        ? "请在打开的网页中登录，完成后点「抓取积分」"
        : res?.error || "打开失败";
    }
  } catch (err) {
    if (el.creditsStatus) {
      el.creditsStatus.textContent = `打开失败: ${err?.message || "未知错误"}`;
    }
  }
}

async function triggerCreditRefresh(providerId) {
  state.creditBusy[providerId] = true;
  renderCreditAccounts();
  if (el.creditsStatus) el.creditsStatus.textContent = "正在读取页面积分...";
  try {
    const res = await requestWorker("credits.refresh", { providerId });
    if (res?.config) state.creditConfig = res.config;
    if (res?.cache) state.creditCache = res.cache;
    if (res?.dailyClaim) state.dailyClaim = res.dailyClaim;
    if (res?.snapshot) renderSnapshot(res.snapshot);
    if (el.creditsStatus) el.creditsStatus.textContent = "抓取完成";
  } catch (err) {
    if (el.creditsStatus) {
      el.creditsStatus.textContent = `抓取失败: ${err?.message || "未知错误"}`;
    }
  } finally {
    state.creditBusy[providerId] = false;
    renderCreditAccounts();
  }
}

async function triggerDailyClaim(providerId = "all") {
  state.claimBusy[providerId] = true;
  renderCreditAccounts();
  if (el.creditsStatus) el.creditsStatus.textContent = "正在后台领取每日额度...";
  try {
    const res = await requestWorker("credits.claimDaily", { providerId });
    if (res?.config) state.creditConfig = res.config;
    if (res?.cache) state.creditCache = res.cache;
    if (res?.dailyClaim) state.dailyClaim = res.dailyClaim;
    if (res?.snapshot) renderSnapshot(res.snapshot);
    const results = Object.values(res?.results || {}).filter(Boolean);
    const summaryMsg = results.map((r) => r.message).filter(Boolean).join("；");
    if (el.creditsStatus) {
      el.creditsStatus.textContent = summaryMsg || "每日额度操作完成";
    }
  } catch (err) {
    if (el.creditsStatus) {
      el.creditsStatus.textContent = `领取失败: ${err?.message || "未知错误"}`;
    }
  } finally {
    state.claimBusy[providerId] = false;
    renderCreditAccounts();
  }
}

async function requestQuota(args = {}) {
  if (state.loading) return;
  setButtonsBusy(true);
  if (!state.snapshot) {
    renderLoading(args.preview ? "正在生成示例预览..." : "正在读取 Orca 已绑定 AI 额度...");
  }
  try {
    const res = await requestWorker("quota.get", args);
    if (Array.isArray(res?.ringConfig)) {
      state.ringConfig = res.ringConfig;
    }
    if (res?.hud) {
      updateHudButton(res.hud);
    }
    if (res?.snapshot) {
      renderSnapshot(res.snapshot);
    }
  } catch (err) {
    renderSnapshot({
      status: "error",
      isDemo: false,
      checkedAt: new Date().toISOString(),
      quotas: [],
      message: "调用 Orca 插件后台查询额度失败，请确认插件已启用。",
      hints: ["可在 Orca Settings > Plugins 中确认 NaiWa Pet 已启用并授权。"],
      errorDetail: err?.message || String(err),
    });
  } finally {
    setButtonsBusy(false);
  }
}

async function saveRingSlots(nextSlots) {
  state.ringConfig = nextSlots;
  renderRingSelectOptions("保存中...");
  try {
    const res = await requestWorker("rings.set", { slots: nextSlots });
    if (Array.isArray(res?.slots)) {
      state.ringConfig = res.slots;
    }
    renderRingSelectOptions("已同步到桌宠");
  } catch (err) {
    renderRingSelectOptions(`保存失败: ${err?.message || "未知错误"}`);
  }
}

async function toggleHud() {
  if (state.hudBusy) return;
  state.hudBusy = true;
  updateHudButton();
  try {
    const res = await requestWorker("hud.toggle", {});
    if (res?.hud) {
      updateHudButton(res.hud);
      if (res.hud.error) {
        el.notice.hidden = false;
        el.notice.className = "qm-notice qm-notice--warn";
        el.notice.textContent = res.hud.error;
      }
    }
  } catch (err) {
    el.notice.hidden = false;
    el.notice.className = "qm-notice qm-notice--danger";
    el.notice.textContent = `切换悬浮桌宠失败: ${err?.message || String(err)}`;
  } finally {
    state.hudBusy = false;
    updateHudButton();
  }
}

function setTrendRange(nextRange) {
  state.trendRange = nextRange === "7d" ? "7d" : "24h";
  el.range24hBtn.classList.toggle("is-active", state.trendRange === "24h");
  el.range7dBtn.classList.toggle("is-active", state.trendRange === "7d");
  if (state.snapshot) {
    renderSnapshot(state.snapshot);
  }
}

async function downloadExportFile(filename, mimeType, textContent) {
  if (window.orca?.files?.saveAs) {
    try {
      await window.orca.files.saveAs({
        suggestedName: filename,
        mimeType,
        data: textContent,
      });
      return;
    } catch {
      // Fall back to browser download if saveAs is unavailable
    }
  }
  const blob = new Blob([textContent], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportQuotaData(format) {
  const snap = state.snapshot;
  if (!snap) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  if (format === "json") {
    void downloadExportFile(
      `naiwa-pet-quota-${stamp}.json`,
      "application/json;charset=utf-8",
      `${JSON.stringify({ range: state.trendRange, ringConfig: state.ringConfig, snapshot: snap }, null, 2)}\n`,
    );
    return;
  }

  const rows = [
    "type,bucket_id,group,window,timestamp,remaining_percent,remaining_text,burn_rate_per_hour,eta_text,reset_at",
  ];
  const escapeCsv = (val) => {
    const s = val === null || val === undefined ? "" : String(val);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rangeBuckets = snap.history?.ranges?.[state.trendRange] || snap.history?.buckets || {};
  for (const q of Array.isArray(snap.quotas) ? snap.quotas : []) {
    const trend = q.id ? rangeBuckets[q.id] || rangeBuckets[q.legacyId] : null;
    rows.push(
      [
        "current",
        q.id || "",
        q.group || "",
        q.window || q.bucketName || "",
        snap.checkedAt || new Date().toISOString(),
        q.remainingPercent ?? "",
        q.remainingText || "",
        trend?.burnRatePerHour ?? "",
        trend?.etaText ?? "",
        q.resetAt || "",
      ]
        .map(escapeCsv)
        .join(","),
    );
    for (const pt of Array.isArray(trend?.points) ? trend.points : []) {
      rows.push(
        [
          `history_${state.trendRange}`,
          q.id || "",
          q.group || "",
          q.window || q.bucketName || "",
          new Date(pt.ts).toISOString(),
          pt.pct,
          "",
          "",
          "",
          q.resetAt || "",
        ]
          .map(escapeCsv)
          .join(","),
      );
    }
  }
  void downloadExportFile(
    `naiwa-pet-quota-${state.trendRange}-${stamp}.csv`,
    "text/csv;charset=utf-8",
    `${rows.join("\n")}\n`,
  );
}

el.range24hBtn.addEventListener("click", () => setTrendRange("24h"));
el.range7dBtn.addEventListener("click", () => setTrendRange("7d"));
el.exportJsonBtn.addEventListener("click", () => exportQuotaData("json"));
el.exportCsvBtn.addEventListener("click", () => exportQuotaData("csv"));
el.hudBtn?.addEventListener("click", () => void toggleHud());

el.ringSelects.forEach((selectEl, idx) => {
  selectEl?.addEventListener("change", () => {
    const nextSlots = [...state.ringConfig];
    nextSlots[idx] = selectEl.value || "auto";
    void saveRingSlots(nextSlots);
  });
});

el.ringsResetBtn?.addEventListener("click", () => {
  void saveRingSlots(["auto", "auto", "auto", "auto"]);
});

el.refreshBtn.addEventListener("click", () => {
  void requestQuota({ forceRefresh: true, preview: false });
});

el.claimAllBtn?.addEventListener("click", () => {
  void triggerDailyClaim("all");
});

el.demoBtn.addEventListener("click", () => {
  if (state.isDemoMode) {
    void requestQuota({ forceRefresh: false, preview: false });
  } else {
    void requestQuota({ preview: true });
  }
});

function init() {
  syncTheme();
  renderRingSelectOptions();
  renderCreditAccounts();
  if (window.orca?.on) {
    window.orca.on("theme", (theme) => syncTheme(theme));
  }
  if (window.orca?.plugin?.on) {
    window.orca.plugin.on("hud.changed", (hud) => {
      updateHudButton(hud);
    });
    window.orca.plugin.on("quota.updated", (snapshot) => {
      if (snapshot) {
        renderSnapshot(snapshot);
      }
    });
    window.orca.plugin.on("ringConfig.changed", (payload) => {
      if (Array.isArray(payload?.slots)) {
        state.ringConfig = payload.slots;
        renderRingSelectOptions();
      }
    });
    window.orca.plugin.on("credits.updated", (payload) => {
      if (payload?.config) state.creditConfig = payload.config;
      if (payload?.cache) state.creditCache = payload.cache;
      if (payload?.dailyClaim) state.dailyClaim = payload.dailyClaim;
      renderCreditAccounts();
    });
  }
  void Promise.all([requestQuota({ forceRefresh: false, preview: false }), loadCreditState()]);
}

init();
