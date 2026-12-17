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
];

const state = {
  snapshot: null,
  ringConfig: ["auto", "auto", "auto", "auto"],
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
        const pct = q.remainingPercent !== null && q.remainingPercent !== undefined ? `${q.remainingPercent}%` : "—";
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

function renderQuotaCards(quotas, history) {
  const grid = document.createElement("div");
  grid.className = "qm-grid";

  for (const item of quotas) {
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
    pct.textContent =
      item.remainingPercent !== null && item.remainingPercent !== undefined
        ? `${item.remainingPercent}%`
        : item.remainingText || "—";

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
    leftMeta.textContent = item.remainingText ? `余量: ${item.remainingText}` : "Orca 账户实时额度";

    const rightMeta = document.createElement("span");
    rightMeta.textContent = formatResetLabel(item.resetAt, item.remainingPercent);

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

    grid.appendChild(card);
  }

  return grid;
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
    "type,bucket_id,group,window,timestamp,remaining_percent,burn_rate_per_hour,eta_text,reset_at",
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
  }
  void requestQuota({ forceRefresh: false, preview: false });
}

init();
