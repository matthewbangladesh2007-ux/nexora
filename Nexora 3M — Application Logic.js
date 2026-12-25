(() => {
  "use strict";

  const APP_CONFIG = {
    brand: {
      name: "Nexora 3M",
      owner: "MATTHEW",
    },
    roundSeconds: 180,
    pollIntervalMs: 12000,
    ringCircumference: 2 * Math.PI * 92,
    pairs: ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "NZDUSD", "EURJPY", "GBPJPY", "XAUUSD"],
    colors: {
      bull: "#10d98a",
      bear: "#ff4d6d",
      grid: "rgba(148, 163, 184, 0.09)",
      text: "#94a3b8",
      crosshair: "rgba(241, 245, 249, 0.45)",
      refLine: "rgba(56, 189, 248, 0.65)",
    },
  };

  const state = {
    pair: "EURUSD",
    activeView: "chart",
    candles: [],
    source: "--",
    stale: false,
    lastUpdated: null,
    feedLatencyMs: null,
    roundRefPrice: null,
    roundStartEpoch: Math.floor(Date.now() / 1000 / APP_CONFIG.roundSeconds) * APP_CONFIG.roundSeconds,
    analysisUnlocked: false,
    lastAnalysis: null,
    councilHealth: [],
    hoverIndex: -1,
    compact: false,
  };

  const dom = {};

  function cacheDom() {
    dom.brandTitle = document.getElementById("brandTitle");
    dom.livePill = document.getElementById("livePill");
    dom.livePillText = document.getElementById("livePillText");
    dom.utcClock = document.getElementById("utcClock");
    dom.lastUpdated = document.getElementById("lastUpdated");
    dom.pairSelect = document.getElementById("pairSelect");

    dom.tabChart = document.getElementById("tabChart");
    dom.tabAnalysis = document.getElementById("tabAnalysis");
    dom.tabHealth = document.getElementById("tabHealth");
    dom.analysisGateBadge = document.getElementById("analysisGateBadge");

    dom.menuTrigger = document.getElementById("menuTrigger");
    dom.moreMenu = document.getElementById("moreMenu");

    dom.feedStrip = document.getElementById("feedStrip");
    dom.feedStripText = document.getElementById("feedStripText");
    dom.feedStripSource = document.getElementById("feedStripSource");

    dom.viewChart = document.getElementById("viewChart");
    dom.viewAnalysis = document.getElementById("viewAnalysis");
    dom.viewHealth = document.getElementById("viewHealth");

    dom.activePairLabel = document.getElementById("activePairLabel");
    dom.livePrice = document.getElementById("livePrice");
    dom.priceChange = document.getElementById("priceChange");
    dom.ohlcO = document.getElementById("ohlcO");
    dom.ohlcH = document.getElementById("ohlcH");
    dom.ohlcL = document.getElementById("ohlcL");
    dom.ohlcC = document.getElementById("ohlcC");
    dom.ohlcV = document.getElementById("ohlcV");

    dom.chartContainer = document.getElementById("chartContainer");
    dom.candleCanvas = document.getElementById("candleCanvas");
    dom.chartTooltip = document.getElementById("chartTooltip");

    dom.roundRefLabel = document.getElementById("roundRefLabel");
    dom.ringProfitArc = document.getElementById("ringProfitArc");
    dom.ringLossArc = document.getElementById("ringLossArc");
    dom.countdownTimer = document.getElementById("countdownTimer");
    dom.roundLabel = document.getElementById("roundLabel");
    dom.ringVerdict = document.getElementById("ringVerdict");
    dom.bullPressurePct = document.getElementById("bullPressurePct");
    dom.bearPressurePct = document.getElementById("bearPressurePct");
    dom.analyzeBtn = document.getElementById("analyzeBtn");
    dom.analyzeHint = document.getElementById("analyzeHint");

    dom.sourceLabel = document.getElementById("sourceLabel");
    dom.roundDelta = document.getElementById("roundDelta");
    dom.candleCount = document.getElementById("candleCount");
    dom.feedLatency = document.getElementById("feedLatency");

    dom.analysisEmptyState = document.getElementById("analysisEmptyState");
    dom.analysisContent = document.getElementById("analysisContent");

    dom.testConnectionsBtn = document.getElementById("testConnectionsBtn");
    dom.healthGrid = document.getElementById("healthGrid");

    dom.diagnosticsModal = document.getElementById("diagnosticsModal");
    dom.diagnosticsBody = document.getElementById("diagnosticsBody");
    dom.closeDiagBtn = document.getElementById("closeDiagBtn");

    dom.footerStatus = document.getElementById("footerStatus");
    dom.footerProvider = document.getElementById("footerProvider");
  }

  function formatPair(pair) {
    if (pair.length === 6) return `${pair.slice(0, 3)}/${pair.slice(3)}`;
    return pair;
  }

  function decimalsFor(pair) {
    if (pair.includes("JPY")) return 3;
    if (pair === "XAUUSD") return 2;
    return 5;
  }

  function fmtPrice(value, pair = state.pair) {
    if (!Number.isFinite(value)) return "--";
    return value.toFixed(decimalsFor(pair));
  }

  function updateClock() {
    const now = new Date();
    dom.utcClock.textContent = now.toISOString().slice(11, 19) + " UTC";

    const epoch = Math.floor(now.getTime() / 1000);
    const currentRoundStart = Math.floor(epoch / APP_CONFIG.roundSeconds) * APP_CONFIG.roundSeconds;

    if (currentRoundStart !== state.roundStartEpoch) {
      state.roundStartEpoch = currentRoundStart;
      if (state.candles.length) {
        state.roundRefPrice = state.candles[state.candles.length - 1].close;
      }
      if (!state.analysisUnlocked) {
        setRingVerdict("READY");
      }
    }

    const remaining = Math.max(0, currentRoundStart + APP_CONFIG.roundSeconds - epoch);
    const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
    const ss = String(remaining % 60).padStart(2, "0");
    dom.countdownTimer.textContent = `${mm}:${ss}`;
  }

  function setRingVerdict(verdict) {
    const v = String(verdict || "READY").toUpperCase();
    dom.ringVerdict.textContent = v;
    dom.ringVerdict.className = "ring-verdict";
    if (v === "BUY") dom.ringVerdict.classList.add("verdict-buy");
    else if (v === "SELL") dom.ringVerdict.classList.add("verdict-sell");
    else if (v === "HOLD") dom.ringVerdict.classList.add("verdict-hold");
    else dom.ringVerdict.classList.add("verdict-ready");
  }

  function updateRoundRing() {
    if (!state.candles.length) return;
    const latest = state.candles[state.candles.length - 1];
    if (!Number.isFinite(state.roundRefPrice)) {
      state.roundRefPrice = state.candles[Math.max(0, state.candles.length - 4)].open;
    }

    const ref = state.roundRefPrice;
    const deltaPct = ref ? ((latest.close - ref) / ref) * 100 : 0;
    const clampedBull = Math.max(5, Math.min(95, Math.round(50 + deltaPct * 180)));
    const clampedBear = 100 - clampedBull;

    dom.roundRefLabel.textContent = `REF ${fmtPrice(ref)}`;
    dom.bullPressurePct.textContent = `${clampedBull}%`;
    dom.bearPressurePct.textContent = `${clampedBear}%`;
    dom.roundDelta.textContent = `${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(3)}%`;
    dom.roundDelta.style.color = deltaPct >= 0 ? APP_CONFIG.colors.bull : APP_CONFIG.colors.bear;

    const c = APP_CONFIG.ringCircumference;
    const bullLen = (clampedBull / 100) * c;
    const bearLen = (clampedBear / 100) * c;

    dom.ringProfitArc.setAttribute("stroke-dasharray", c.toFixed(2));
    dom.ringProfitArc.setAttribute("stroke-dashoffset", (c - bullLen).toFixed(2));

    dom.ringLossArc.setAttribute("stroke-dasharray", c.toFixed(2));
    dom.ringLossArc.setAttribute("stroke-dashoffset", (c - bearLen).toFixed(2));
    dom.ringLossArc.style.transformOrigin = "110px 110px";
    dom.ringLossArc.style.transform = `rotate(${(clampedBull / 100) * 360}deg)`;
  }

  function updateOHLCReadout(candle) {
    if (!candle) return;
    dom.ohlcO.textContent = fmtPrice(candle.open);
    dom.ohlcH.textContent = fmtPrice(candle.high);
    dom.ohlcL.textContent = fmtPrice(candle.low);
    dom.ohlcC.textContent = fmtPrice(candle.close);
    dom.ohlcV.textContent = Number.isFinite(candle.volume) ? Math.round(candle.volume).toString() : "--";
  }

  function drawChart() {
    const canvas = dom.candleCanvas;
    const rect = dom.chartContainer.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));

    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, w, h);

    if (!state.candles.length) {
      ctx.fillStyle = APP_CONFIG.colors.text;
      ctx.font = "13px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Loading live market candles...", w / 2, h / 2);
      return;
    }

    const pad = { top: 20, right: 68, bottom: 28, left: 14 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;
    const visible = state.candles.slice(-60);

    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of visible) {
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
    }
    if (Number.isFinite(state.roundRefPrice)) {
      minP = Math.min(minP, state.roundRefPrice);
      maxP = Math.max(maxP, state.roundRefPrice);
    }
    const range = Math.max(maxP - minP, minP * 0.0005, 1e-6);
    minP -= range * 0.08;
    maxP += range * 0.08;
    const totalRange = maxP - minP;

    const yOf = (price) => pad.top + ((maxP - price) / totalRange) * plotH;
    const step = plotW / visible.length;
    const bodyW = Math.max(3, step * 0.62);

    // Horizontal grid & price axis
    ctx.strokeStyle = APP_CONFIG.colors.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = APP_CONFIG.colors.text;
    ctx.font = "11px JetBrains Mono, monospace";
    ctx.textAlign = "left";

    const gridLines = 5;
    for (let i = 0; i <= gridLines; i++) {
      const p = minP + (totalRange * i) / gridLines;
      const y = yOf(p);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillText(fmtPrice(p), w - pad.right + 8, y + 4);
    }

    // Round reference line
    if (Number.isFinite(state.roundRefPrice)) {
      const ry = yOf(state.roundRefPrice);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = APP_CONFIG.colors.refLine;
      ctx.beginPath();
      ctx.moveTo(pad.left, ry);
      ctx.lineTo(w - pad.right, ry);
      ctx.stroke();
      ctx.restore();
    }

    // Candles
    visible.forEach((c, idx) => {
      const cx = pad.left + idx * step + step / 2;
      const isBull = c.close >= c.open;
      const color = isBull ? APP_CONFIG.colors.bull : APP_CONFIG.colors.bear;

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(c.high));
      ctx.lineTo(cx, yOf(c.low));
      ctx.stroke();

      const yOpen = yOf(c.open);
      const yClose = yOf(c.close);
      const top = Math.min(yOpen, yClose);
      const bh = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyW / 2, top, bodyW, bh);
    });

    // Latest price badge
    const last = visible[visible.length - 1];
    const lastY = yOf(last.close);
    const lastBull = last.close >= last.open;
    ctx.fillStyle = lastBull ? APP_CONFIG.colors.bull : APP_CONFIG.colors.bear;
    ctx.fillRect(w - pad.right + 2, lastY - 9, pad.right - 6, 18);
    ctx.fillStyle = "#04110c";
    ctx.font = "bold 10.5px JetBrains Mono, monospace";
    ctx.fillText(fmtPrice(last.close), w - pad.right + 6, lastY + 4);

    // Crosshair
    if (state.hoverIndex >= 0 && state.hoverIndex < visible.length) {
      const c = visible[state.hoverIndex];
      const cx = pad.left + state.hoverIndex * step + step / 2;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = APP_CONFIG.colors.crosshair;
      ctx.beginPath();
      ctx.moveTo(cx, pad.top);
      ctx.lineTo(cx, h - pad.bottom);
      ctx.stroke();
      ctx.restore();
      updateOHLCReadout(c);
    } else {
      updateOHLCReadout(last);
    }
  }

  function handleCanvasMove(ev) {
    const visible = state.candles.slice(-60);
    if (!visible.length) return;
    const rect = dom.candleCanvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const padLeft = 14;
    const padRight = 68;
    const plotW = rect.width - padLeft - padRight;
    if (x < padLeft || x > rect.width - padRight) {
      state.hoverIndex = -1;
      dom.chartTooltip.hidden = true;
      drawChart();
      return;
    }
    const idx = Math.max(0, Math.min(visible.length - 1, Math.floor(((x - padLeft) / plotW) * visible.length)));
    state.hoverIndex = idx;
    const c = visible[idx];
    const t = new Date(c.time * 1000).toISOString().slice(11, 16) + " UTC";
    dom.chartTooltip.textContent = `${t} | O ${fmtPrice(c.open)} H ${fmtPrice(c.high)} L ${fmtPrice(c.low)} C ${fmtPrice(c.close)}`;
    dom.chartTooltip.style.left = `${Math.min(rect.width - 260, Math.max(12, x + 12))}px`;
    dom.chartTooltip.style.top = "14px";
    dom.chartTooltip.hidden = false;
    drawChart();
  }

  async function fetchCandles(force = false) {
    const t0 = performance.now();
    try {
      const qs = new URLSearchParams({ pair: state.pair, interval: "3min" });
      if (force) qs.set("force", "1");
      const res = await fetch(`/api/candles?${qs.toString()}`);
      const data = await res.json();
      state.feedLatencyMs = Math.round(performance.now() - t0);

      if (!res.ok || !Array.isArray(data.candles)) {
        throw new Error(data.error || "Unable to load candles");
      }

      state.candles = data.candles;
      state.source = data.source || "Live Feed";
      state.stale = Boolean(data.stale);
      state.lastUpdated = new Date();

      if (!Number.isFinite(state.roundRefPrice) && state.candles.length) {
        state.roundRefPrice = state.candles[Math.max(0, state.candles.length - 2)].open;
      }

      const last = state.candles[state.candles.length - 1];
      const prev = state.candles[Math.max(0, state.candles.length - 2)];
      const pct = prev && prev.close ? ((last.close - prev.close) / prev.close) * 100 : 0;

      dom.activePairLabel.textContent = formatPair(state.pair);
      dom.livePrice.textContent = fmtPrice(last.close);
      dom.priceChange.textContent = `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
      dom.priceChange.className = "ticker-change " + (pct > 0 ? "is-up" : pct < 0 ? "is-down" : "is-flat");

      dom.lastUpdated.textContent = "Updated " + state.lastUpdated.toISOString().slice(11, 19);
      dom.sourceLabel.textContent = state.source;
      dom.candleCount.textContent = String(state.candles.length);
      dom.feedLatency.textContent = `${state.feedLatencyMs} ms`;
      dom.footerProvider.textContent = `Feed: ${state.source}`;
      dom.footerStatus.textContent = state.stale ? "Delayed / Fallback" : "Live";

      dom.livePill.classList.toggle("is-stale", state.stale);
      dom.livePillText.textContent = state.stale ? "DELAYED" : "LIVE";

      if (state.stale) {
        dom.feedStrip.hidden = false;
        dom.feedStripText.textContent = "Primary feed delayed — displaying latest verified fallback candles.";
        dom.feedStripSource.textContent = state.source;
      } else {
        dom.feedStrip.hidden = true;
      }

      updateRoundRing();
      drawChart();
    } catch (err) {
      dom.feedStrip.hidden = false;
      dom.feedStripText.textContent = `Feed notice: ${err.message}`;
      dom.feedStripSource.textContent = "Retrying";
      dom.livePill.classList.add("is-stale");
      dom.livePillText.textContent = "STALE";
      dom.footerStatus.textContent = "Feed Error";
    }
  }

  function switchView(view) {
    if (view === "analysis" && !state.analysisUnlocked) {
      view = "chart";
    }
    state.activeView = view;

    dom.viewChart.hidden = view !== "chart";
    dom.viewChart.classList.toggle("is-active", view === "chart");
    dom.viewAnalysis.hidden = view !== "analysis";
    dom.viewAnalysis.classList.toggle("is-active", view === "analysis");
    dom.viewHealth.hidden = view !== "health";
    dom.viewHealth.classList.toggle("is-active", view === "health");

    dom.tabChart.classList.toggle("is-active", view === "chart");
    dom.tabAnalysis.classList.toggle("is-active", view === "analysis");
    dom.tabHealth.classList.toggle("is-active", view === "health");

    if (view === "chart") drawChart();
    if (view === "health" && !state.councilHealth.length) fetchCouncilStatus(false);
  }

  function renderAnalysis(data) {
    const verdict = (data.verdict || "HOLD").toUpperCase();
    const verdictClass = verdict === "BUY" ? "is-buy" : verdict === "SELL" ? "is-sell" : "is-hold";
    const confidence = Number.isFinite(data.confidence) ? `${data.confidence}%` : "--";
    const members = Array.isArray(data.council) ? data.council : [];

    dom.analysisEmptyState.hidden = true;
    dom.analysisContent.hidden = false;
    dom.analysisContent.innerHTML = `
      <div class="analysis-hero">
        <div>
          <div class="panel-label">BINARY 3M CONSENSUS · ${formatPair(data.pair || state.pair)}</div>
          <div class="hero-verdict ${verdictClass}">${verdict}</div>
          <div style="color: var(--text-secondary); font-size: 12.5px; margin-top: 4px;">
            ${data.summary || "Technical momentum and round pressure evaluated."}
          </div>
        </div>
        <div style="display:flex; gap:18px;">
          <div>
            <div class="panel-label">CONFIDENCE</div>
            <strong style="font-family:var(--font-mono); font-size:20px;">${confidence}</strong>
          </div>
          <div>
            <div class="panel-label">REF PRICE</div>
            <strong style="font-family:var(--font-mono); font-size:20px;">${fmtPrice(data.reference_price)}</strong>
          </div>
        </div>
      </div>
      <div class="council-grid">
        ${members.map((m) => `
          <div class="council-card">
            <div class="card-top">
              <strong>${m.name}</strong>
              <span class="badge ${m.status === "CONNECTED" ? "badge-ok" : "badge-neutral"}">${m.status}</span>
            </div>
            <div style="font-size:12px; color:var(--text-secondary); font-family:var(--font-mono);">
              Model: ${m.model || "Not configured"}
            </div>
            <div style="font-size:12.5px;">
              Signal: <strong>${m.vote || "HOLD"}</strong>
            </div>
            <div style="font-size:12px; color:var(--text-secondary);">
              ${m.rationale || "Waiting for provider credentials."}
            </div>
          </div>
        `).join("")}
      </div>
    `;
  }

  async function runAnalysis() {
    const spinner = dom.analyzeBtn.querySelector(".btn-spinner");
    dom.analyzeBtn.disabled = true;
    spinner.hidden = false;
    dom.footerStatus.textContent = "Analyzing 3M round...";

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pair: state.pair,
          interval: "3min",
          reference_price: state.roundRefPrice,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Analysis failed");

      state.lastAnalysis = data;
      state.analysisUnlocked = true;
      dom.tabAnalysis.disabled = false;
      dom.tabAnalysis.setAttribute("aria-disabled", "false");
      dom.analysisGateBadge.textContent = "Ready";
      dom.analysisGateBadge.classList.add("is-open");
      dom.analyzeHint.textContent = "Analysis complete. View council breakdown in Analysis tab.";

      setRingVerdict(data.verdict || "HOLD");
      renderAnalysis(data);
      switchView("analysis");
      dom.footerStatus.textContent = `Verdict: ${data.verdict}`;
    } catch (err) {
      dom.analyzeHint.textContent = `Error: ${err.message}`;
      dom.footerStatus.textContent = "Analysis error";
    } finally {
      dom.analyzeBtn.disabled = false;
      spinner.hidden = true;
    }
  }

  function renderHealthGrid(providers) {
    const badgeClass = (status) => {
      if (status === "CONNECTED") return "badge-ok";
      if (status === "MISSING_KEY" || status === "MISSING_MODEL") return "badge-warn";
      return "badge-err";
    };

    dom.healthGrid.innerHTML = providers.map((p) => `
      <div class="health-card">
        <div class="card-top">
          <strong>${p.name}</strong>
          <span class="badge ${badgeClass(p.status)}">${p.status}</span>
        </div>
        <div class="stat-row">
          <span>Model</span>
          <strong>${p.model || "Not set"}</strong>
        </div>
        <div class="stat-row">
          <span>Latency</span>
          <strong>${Number.isFinite(p.latency_ms) ? `${p.latency_ms} ms` : "--"}</strong>
        </div>
        <div class="stat-row">
          <span>API Key</span>
          <strong>${p.key_configured ? "Configured" : "Missing"}</strong>
        </div>
      </div>
    `).join("");
  }

  async function fetchCouncilStatus(activeTest = false) {
    dom.testConnectionsBtn.disabled = true;
    dom.testConnectionsBtn.textContent = activeTest ? "Testing..." : "Test Connections";
    try {
      const url = activeTest ? "/api/council/status?test=1" : "/api/council/status";
      const res = await fetch(url);
      const data = await res.json();
      state.councilHealth = Array.isArray(data.providers) ? data.providers : [];
      renderHealthGrid(state.councilHealth);
    } catch (err) {
      dom.healthGrid.innerHTML = `<div class="health-card">Failed to load council status: ${err.message}</div>`;
    } finally {
      dom.testConnectionsBtn.disabled = false;
      dom.testConnectionsBtn.textContent = "Test Connections";
    }
  }

  function toggleMenu(forceState) {
    const open = typeof forceState === "boolean" ? forceState : dom.moreMenu.hidden;
    dom.moreMenu.hidden = !open;
    dom.menuTrigger.setAttribute("aria-expanded", String(open));
  }

  function openDiagnostics() {
    dom.diagnosticsBody.innerHTML = `
      <div class="stat-row"><span>Terminal</span><strong>${APP_CONFIG.brand.name}</strong></div>
      <div class="stat-row"><span>Owner</span><strong>${APP_CONFIG.brand.owner}</strong></div>
      <div class="stat-row"><span>Pair</span><strong>${formatPair(state.pair)}</strong></div>
      <div class="stat-row"><span>Feed Source</span><strong>${state.source}</strong></div>
      <div class="stat-row"><span>Candles</span><strong>${state.candles.length}</strong></div>
      <div class="stat-row"><span>Feed Latency</span><strong>${state.feedLatencyMs ?? "--"} ms</strong></div>
      <div class="stat-row"><span>Analysis Unlocked</span><strong>${state.analysisUnlocked ? "Yes" : "No"}</strong></div>
    `;
    dom.diagnosticsModal.hidden = false;
  }

  function bindEvents() {
    dom.pairSelect.addEventListener("change", () => {
      state.pair = dom.pairSelect.value;
      state.roundRefPrice = null;
      state.analysisUnlocked = false;
      dom.tabAnalysis.disabled = true;
      dom.tabAnalysis.setAttribute("aria-disabled", "true");
      dom.analysisGateBadge.textContent = "Locked";
      dom.analysisGateBadge.classList.remove("is-open");
      dom.analysisEmptyState.hidden = false;
      dom.analysisContent.hidden = true;
      dom.analysisContent.innerHTML = "";
      setRingVerdict("READY");
      fetchCandles(true);
    });

    dom.tabChart.addEventListener("click", () => switchView("chart"));
    dom.tabAnalysis.addEventListener("click", () => switchView("analysis"));
    dom.tabHealth.addEventListener("click", () => switchView("health"));

    dom.analyzeBtn.addEventListener("click", runAnalysis);
    dom.testConnectionsBtn.addEventListener("click", () => fetchCouncilStatus(true));

    dom.menuTrigger.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMenu();
    });

    document.addEventListener("click", (e) => {
      if (!dom.moreMenu.hidden && !dom.moreMenu.contains(e.target) && e.target !== dom.menuTrigger) {
        toggleMenu(false);
      }
      if (e.target.matches("[data-action]")) {
        const action = e.target.getAttribute("data-action");
        toggleMenu(false);
        if (action === "view-chart") switchView("chart");
        if (action === "view-analysis") switchView("analysis");
        if (action === "view-health") switchView("health");
        if (action === "force-refresh") fetchCandles(true);
        if (action === "test-connections") {
          switchView("health");
          fetchCouncilStatus(true);
        }
        if (action === "toggle-compact") {
          state.compact = !state.compact;
          document.body.classList.toggle("is-compact", state.compact);
          drawChart();
        }
        if (action === "show-diagnostics") openDiagnostics();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        toggleMenu(false);
        dom.diagnosticsModal.hidden = true;
      }
    });

    dom.closeDiagBtn.addEventListener("click", () => {
      dom.diagnosticsModal.hidden = true;
    });

    dom.candleCanvas.addEventListener("mousemove", handleCanvasMove);
    dom.candleCanvas.addEventListener("mouseleave", () => {
      state.hoverIndex = -1;
      dom.chartTooltip.hidden = true;
      drawChart();
    });

    window.addEventListener("resize", () => {
      if (state.activeView === "chart") drawChart();
    });
  }

  function init() {
    cacheDom();
    document.title = `${APP_CONFIG.brand.name} — Binary (3M) Market Analysis Terminal`;
    dom.brandTitle.textContent = APP_CONFIG.brand.name;
    bindEvents();
    updateClock();
    setInterval(updateClock, 1000);
    fetchCandles(false);
    setInterval(() => fetchCandles(false), APP_CONFIG.pollIntervalMs);
  }

  document.addEventListener("DOMContentLoaded", init);
})();