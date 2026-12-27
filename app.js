(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const PAIRS = [
    { sym: "XAUUSD", name: "Gold / US Dollar", cat: "METALS", digits: 2, base: 2648.30, chg: 0.42 },
    { sym: "XAGUSD", name: "Silver / US Dollar", cat: "METALS", digits: 3, base: 30.420, chg: 0.28 },
    { sym: "WTIUSD", name: "WTI Crude Oil", cat: "METALS", digits: 2, base: 70.85, chg: -0.25 },
    { sym: "BRENTUSD", name: "Brent Crude Oil", cat: "METALS", digits: 2, base: 74.12, chg: -0.18 },
    { sym: "EURUSD", name: "Euro / US Dollar", cat: "MAJORS", digits: 4, base: 1.0842, chg: 0.34 },
    { sym: "GBPUSD", name: "British Pound / USD", cat: "MAJORS", digits: 4, base: 1.2715, chg: 0.21 },
    { sym: "USDJPY", name: "US Dollar / Yen", cat: "MAJORS", digits: 2, base: 151.36, chg: -0.18 },
    { sym: "USDCHF", name: "US Dollar / Franc", cat: "MAJORS", digits: 4, base: 0.8814, chg: 0.12 },
    { sym: "USDCAD", name: "US Dollar / CAD", cat: "MAJORS", digits: 4, base: 1.3628, chg: -0.10 },
    { sym: "AUDUSD", name: "Aussie / US Dollar", cat: "MAJORS", digits: 4, base: 0.6587, chg: 0.27 },
    { sym: "NZDUSD", name: "Kiwi / US Dollar", cat: "MAJORS", digits: 4, base: 0.5993, chg: 0.24 },
    { sym: "EURGBP", name: "Euro / Pound", cat: "CROSSES", digits: 4, base: 0.8527, chg: 0.08 },
    { sym: "EURJPY", name: "Euro / Yen", cat: "CROSSES", digits: 2, base: 164.10, chg: 0.31 },
    { sym: "EURCHF", name: "Euro / Franc", cat: "CROSSES", digits: 4, base: 0.9556, chg: 0.03 },
    { sym: "EURAUD", name: "Euro / Aussie", cat: "CROSSES", digits: 4, base: 1.6460, chg: 0.26 },
    { sym: "EURCAD", name: "Euro / CAD", cat: "CROSSES", digits: 4, base: 1.4775, chg: 0.14 },
    { sym: "EURNZD", name: "Euro / Kiwi", cat: "CROSSES", digits: 4, base: 1.8091, chg: 0.09 },
    { sym: "GBPJPY", name: "Pound / Yen", cat: "CROSSES", digits: 2, base: 192.45, chg: 0.19 },
    { sym: "GBPCHF", name: "Pound / Franc", cat: "CROSSES", digits: 4, base: 1.1207, chg: -0.11 },
    { sym: "GBPAUD", name: "Pound / Aussie", cat: "CROSSES", digits: 4, base: 1.9302, chg: 0.17 },
    { sym: "GBPCAD", name: "Pound / CAD", cat: "CROSSES", digits: 4, base: 1.7328, chg: 0.05 },
    { sym: "GBPNZD", name: "Pound / Kiwi", cat: "CROSSES", digits: 4, base: 2.1216, chg: -0.04 },
    { sym: "AUDJPY", name: "Aussie / Yen", cat: "CROSSES", digits: 2, base: 99.70, chg: -0.12 },
    { sym: "AUDCHF", name: "Aussie / Franc", cat: "CROSSES", digits: 4, base: 0.5805, chg: 0.15 },
    { sym: "AUDCAD", name: "Aussie / CAD", cat: "CROSSES", digits: 4, base: 0.8976, chg: 0.07 },
    { sym: "AUDNZD", name: "Aussie / Kiwi", cat: "CROSSES", digits: 4, base: 1.0991, chg: 0.02 },
    { sym: "NZDJPY", name: "Kiwi / Yen", cat: "CROSSES", digits: 2, base: 90.71, chg: 0.11 },
    { sym: "NZDCHF", name: "Kiwi / Franc", cat: "CROSSES", digits: 4, base: 0.5282, chg: -0.06 },
    { sym: "NZDCAD", name: "Kiwi / CAD", cat: "CROSSES", digits: 4, base: 0.8167, chg: 0.03 },
    { sym: "CADJPY", name: "CAD / Yen", cat: "CROSSES", digits: 2, base: 111.06, chg: 0.16 },
    { sym: "CADCHF", name: "CAD / Franc", cat: "CROSSES", digits: 4, base: 0.6467, chg: -0.09 },
    { sym: "CHFJPY", name: "Franc / Yen", cat: "CROSSES", digits: 2, base: 171.72, chg: 0.22 },
    { sym: "USDSGD", name: "USD / Singapore Dollar", cat: "EXOTICS", digits: 4, base: 1.3412, chg: 0.05 },
    { sym: "USDHKD", name: "USD / Hong Kong Dollar", cat: "EXOTICS", digits: 4, base: 7.7780, chg: 0.01 },
    { sym: "USDNOK", name: "USD / Norwegian Krone", cat: "EXOTICS", digits: 4, base: 10.9420, chg: -0.14 },
    { sym: "USDSEK", name: "USD / Swedish Krona", cat: "EXOTICS", digits: 4, base: 10.6810, chg: -0.08 },
    { sym: "USDMXN", name: "USD / Mexican Peso", cat: "EXOTICS", digits: 4, base: 20.1450, chg: 0.31 },
    { sym: "USDZAR", name: "USD / South African Rand", cat: "EXOTICS", digits: 4, base: 18.2140, chg: 0.19 },
    { sym: "USDTRY", name: "USD / Turkish Lira", cat: "EXOTICS", digits: 4, base: 34.8520, chg: 0.12 }
  ];

  const RUNNING_SIGNALS = [
    { sym: "XAUUSD", dir: "BUY", conf: 91, entry: "2648.30", sl: "2639.50", tp1: "2655.00", tp4: "2671.20" },
    { sym: "EURUSD", dir: "BUY", conf: 88, entry: "1.0842", sl: "1.0815", tp1: "1.0868", tp4: "1.0915" },
    { sym: "GBPJPY", dir: "SELL", conf: 84, entry: "192.45", sl: "193.10", tp1: "191.80", tp4: "190.50" },
    { sym: "USDJPY", dir: "SELL", conf: 82, entry: "151.36", sl: "151.90", tp1: "150.82", tp4: "149.74" }
  ];

  const AGENTS = ["GPT", "CLD", "GEM", "GRQ", "DSK", "GRK", "PPL", "MST", "QWN", "COH"];

  const MOCK_NEWS = [
    { time: "13:30 UTC", cur: "USD", impact: "HIGH", title: "Core CPI (MoM)", forecast: "0.3%", prev: "0.3%", actual: "--" },
    { time: "15:00 UTC", cur: "USD", impact: "HIGH", title: "Fed Chair Powell Remarks", forecast: "--", prev: "--", actual: "--" },
    { time: "07:00 UTC", cur: "GBP", impact: "MEDIUM", title: "UK GDP (QoQ)", forecast: "0.2%", prev: "0.1%", actual: "0.2%" },
    { time: "12:15 UTC", cur: "EUR", impact: "HIGH", title: "ECB Rate Statement", forecast: "3.00%", prev: "3.25%", actual: "--" }
  ];

  const state = {
    view: "viewOverview",
    marketCat: "ALL",
    newsImp: "ALL",
    pair: PAIRS[4],
    tf: 15,
    candles: [],
    panOffset: 0,
    visibleCount: 42,
    yScale: 1.0,
    dragging: false,
    dragMode: "pan",
    dragStartX: 0,
    dragStartY: 0,
    dragStartOffset: 0,
    dragStartYScale: 1.0,
    activeSignal: null,
    councilModels: [],
    feedSource: "BOOTING",
    logs: []
  };

  function logEvent(msg) {
    const t = new Date().toLocaleTimeString("en-GB", { hour12: false });
    state.logs.unshift(`[${t}] ${msg}`);
    if (state.logs.length > 40) state.logs.pop();
    const box = $("runLogList");
    if (box) box.innerHTML = state.logs.map((l) => `<div>${l}</div>`).join("");
  }

  window.addEventListener("error", (ev) => logEvent(`UI Error: ${ev.message || "unknown"} @ ${ev.lineno || 0}`));
  window.addEventListener("unhandledrejection", (ev) => logEvent(`Async Error: ${ev.reason?.message || ev.reason || "rejected"}`));

  function fmtPrice(p, digits = state.pair.digits) {
    return p == null || Number.isNaN(Number(p)) ? "--" : Number(p).toFixed(digits);
  }

  function switchView(viewId) {
    state.view = viewId;
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("is-active", v.id === viewId));
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.nav === viewId));
    if (viewId === "viewPair") {
      drawIndicatorChart();
      drawSignalChart();
    }
  }

  function setupCardHtml(s) {
    return `
      <button type="button" class="setup-card ${s.dir}" data-open="${s.sym}">
        <div class="setup-top">
          <span class="setup-pair tabular">${s.sym}</span>
          <span class="dir-pill is-${s.dir.toLowerCase()}">${s.dir} · ${s.conf}%</span>
        </div>
        <div class="setup-levels tabular">
          <div>ENTRY<strong>${s.entry}</strong></div>
          <div>SL<strong class="bear">${s.sl}</strong></div>
          <div>TP1 → TP4<strong class="bull">${s.tp1} → ${s.tp4}</strong></div>
        </div>
      </button>
    `;
  }

  function pairCardHtml(p) {
    const up = p.chg >= 0;
    return `
      <button type="button" class="pair-card" data-open="${p.sym}">
        <div class="pair-sym tabular">${p.sym}</div>
        <div class="pair-name">${p.name}</div>
        <div class="pair-mid tabular">
          <span class="pair-price">${fmtPrice(p.base, p.digits)}</span>
          <span class="pair-chg ${up ? "bull" : "bear"}">${up ? "+" : ""}${p.chg.toFixed(2)}%</span>
        </div>
      </button>
    `;
  }

  function renderAgentDots() {
    const map = new Map((state.councilModels || []).map((m) => [m.name, m]));
    $("homeAgentDots").innerHTML = AGENTS.map((a) => {
      const m = map.get(a);
      const ok = m ? Boolean(m.configured || m.online) : true;
      return `<div class="agent-dot-item"><span class="agent-dot ${ok ? "" : "is-offline"}"></span><span class="agent-lbl">${a}</span></div>`;
    }).join("");
  }

  function renderHome() {
    renderAgentDots();
    $("kpiRunningCount").textContent = RUNNING_SIGNALS.length;
    $("kpi24hAcc").textContent = "84.6%";
    $("kpi24hPairs").textContent = `${PAIRS.length} Pairs`;
    $("runningBadgeCount").textContent = `${RUNNING_SIGNALS.length} Live`;
    $("homeSetupsList").innerHTML = RUNNING_SIGNALS.slice(0, 2).map(setupCardHtml).join("");
    $("runningMarketsList").innerHTML = RUNNING_SIGNALS.map(setupCardHtml).join("");
    const q = ($("homeSearchInput").value || "").trim().toLowerCase();
    const list = PAIRS.filter((p) => !q || p.sym.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)).slice(0, 8);
    $("homePairGrid").innerHTML = list.map(pairCardHtml).join("");
    $("tickerText").textContent = `${MOCK_NEWS[0].cur}: ${MOCK_NEWS[0].title} (${MOCK_NEWS[0].time})`;
    bindPairClicks();
  }

  function renderMarkets() {
    const q = ($("marketsSearchInput").value || "").trim().toLowerCase();
    const list = PAIRS.filter((p) => {
      const catOk = state.marketCat === "ALL" || p.cat === state.marketCat;
      const qOk = !q || p.sym.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
      return catOk && qOk;
    });
    $("marketsCountPill").textContent = `${list.length} Pairs`;
    $("marketsPairGrid").innerHTML = list.map(pairCardHtml).join("");
    bindPairClicks();
  }

  function bindPairClicks() {
    document.querySelectorAll("[data-open]").forEach((el) => {
      el.onclick = () => openPair(el.dataset.open);
    });
  }

  async function openPair(sym) {
    const found = PAIRS.find((p) => p.sym === sym) || PAIRS[0];
    state.pair = found;
    state.panOffset = 0;
    state.yScale = 1.0;
    $("yScaleVal").textContent = "1.0x";
    $("wsSymbol").textContent = found.sym;
    $("wsPairName").textContent = found.name;
    switchView("viewPair");
    await loadPairAndAutoAnalyze();
  }

  async function loadPairAndAutoAnalyze() {
    const sym = state.pair.sym, tf = state.tf;
    $("wsAutoState").textContent = "SYNCING";
    try {
      const [cRes, sRes] = await Promise.all([
        fetch(`/api/forex/candles?pair=${sym}&tf=${tf}`, { cache: "no-store" }),
        fetch(`/api/forex/stats-24h?pair=${sym}`, { cache: "no-store" })
      ]);
      const cData = await cRes.json();
      state.candles = Array.isArray(cData.candles) ? cData.candles : [];
      state.feedSource = cData.source || "FALLBACK";
      const stats = await sRes.json();
      $("statTotal").textContent = stats.total ?? 0;
      $("statWins").textContent = stats.wins ?? 0;
      $("statLosses").textContent = stats.losses ?? 0;
      $("statsWinRatio").textContent = `RATIO ${stats.win_rate ?? 0}%`;
      const tp = stats.tp_hits || {};
      $("tpDistRow").textContent = `TP1: ${tp.tp1 ?? 0} · TP2: ${tp.tp2 ?? 0} · TP3: ${tp.tp3 ?? 0} · TP4: ${tp.tp4 ?? 0}`;

      const aRes = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pair: sym, tf, candles: state.candles.slice(-40) })
      });
      const sig = await aRes.json();
      state.activeSignal = sig;
      state.councilModels = Array.isArray(sig.council) ? sig.council : state.councilModels;
      updateSignalUI(sig);
      renderCouncil(state.councilModels);
      renderAgentDots();
      $("wsAutoState").textContent = state.feedSource.includes("LIVE") ? "LIVE AI" : "FALLBACK AI";
      logEvent(`Auto-synced ${sym} ${tf}M [${state.feedSource}] → ${sig.signal} (${sig.confidence}%)`);
    } catch (e) {
      $("wsAutoState").textContent = "OFFLINE";
      logEvent(`Pair sync failed for ${sym}: ${e.message || e}`);
    }
    drawIndicatorChart();
    drawSignalChart();
  }

  function updateSignalUI(data) {
    const dir = data.signal || "HOLD";
    const pill = $("boxDirection");
    pill.textContent = dir;
    pill.className = `dir-pill is-${dir.toLowerCase()}`;
    const mini = $("miniSigBadge");
    mini.textContent = `${dir} · ${data.confidence || 0}%`;
    mini.className = `dir-pill-xs is-${dir.toLowerCase()}`;
    $("boxConfidence").textContent = `${data.confidence || 0}%`;
    $("boxConfBar").style.width = `${Math.min(100, data.confidence || 0)}%`;
    $("lvlEntry").textContent = fmtPrice(data.entry);
    $("lvlSL").textContent = fmtPrice(data.sl);
    $("lvlTP1").textContent = fmtPrice(data.tp1);
    $("lvlTP2").textContent = fmtPrice(data.tp2);
    $("lvlTP3").textContent = fmtPrice(data.tp3);
    $("lvlTP4").textContent = fmtPrice(data.tp4);
    $("boxSynthesisNote").textContent = data.summary || "Auto AI structure analysis active.";
  }

  function getSlice() {
    const total = state.candles.length;
    const count = Math.max(15, Math.min(total, state.visibleCount));
    state.panOffset = Math.max(0, Math.min(total - count, state.panOffset));
    const end = total - state.panOffset;
    const start = Math.max(0, end - count);
    return state.candles.slice(start, end);
  }

  function drawIndicatorChart() {
    const canvas = $("indicatorCanvas");
    if (!canvas || !state.candles.length) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = "#0a0f18";
    ctx.fillRect(0, 0, w, h);

    const slice = getSlice();
    $("liveSnapBtn").classList.toggle("is-hidden", state.panOffset === 0);

    const maxP = Math.max(...slice.map((c) => c.high));
    const minP = Math.min(...slice.map((c) => c.low));
    const mid = (maxP + minP) / 2;
    const half = ((maxP - minP) / 2) * 1.15 * state.yScale || mid * 0.002;
    const topP = mid + half, botP = mid - half, range = topP - botP || 1;
    const toY = (p) => h - 24 - ((p - botP) / range) * (h - 48);

    const chartW = w - 70;
    const slot = chartW / slice.length;
    const bodyW = Math.max(3, slot * 0.62);

    ctx.strokeStyle = "rgba(32, 42, 61, 0.55)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      const y = (h / 5) * i;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(chartW, y); ctx.stroke();
      const priceAtY = topP - ((y - 24) / (h - 48)) * range;
      ctx.fillStyle = "#8b96ab";
      ctx.font = "10px monospace";
      ctx.fillText(fmtPrice(priceAtY), chartW + 6, y + 3);
    }
    ctx.beginPath(); ctx.moveTo(chartW, 0); ctx.lineTo(chartW, h); ctx.stroke();

    ctx.fillStyle = "rgba(212, 93, 110, 0.12)";
    ctx.fillRect(0, toY(maxP) - 4, chartW, 10);
    ctx.fillStyle = "rgba(56, 178, 141, 0.12)";
    ctx.fillRect(0, toY(minP) - 4, chartW, 10);

    slice.forEach((c, i) => {
      const x = 8 + i * slot + slot / 2;
      const bull = c.close >= c.open;
      ctx.strokeStyle = ctx.fillStyle = bull ? "#38b28d" : "#d45d6e";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, toY(c.high)); ctx.lineTo(x, toY(c.low)); ctx.stroke();
      const y1 = toY(c.open), y2 = toY(c.close);
      ctx.fillRect(x - bodyW / 2, Math.min(y1, y2), bodyW, Math.max(2, Math.abs(y2 - y1)));
    });

    ctx.strokeStyle = "#c9a96a";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let ema = slice[0].close;
    slice.forEach((c, i) => {
      ema = c.close * 0.2 + ema * 0.8;
      const x = 8 + i * slot + slot / 2;
      if (i === 0) ctx.moveTo(x, toY(ema));
      else ctx.lineTo(x, toY(ema));
    });
    ctx.stroke();

    $("indicatorSummary").textContent = `Auto S/R (${fmtPrice(minP)} – ${fmtPrice(maxP)}) · EMA Trend`;
  }

  function drawSignalChart() {
    const canvas = $("signalCanvas");
    if (!canvas || !state.candles.length) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = "#0a0f18";
    ctx.fillRect(0, 0, w, h);

    const slice = state.candles.slice(-34);
    let maxP = Math.max(...slice.map((c) => c.high));
    let minP = Math.min(...slice.map((c) => c.low));
    const sig = state.activeSignal;
    if (sig && sig.entry != null) {
      [sig.entry, sig.sl, sig.tp1, sig.tp4].forEach((v) => {
        if (v != null) { maxP = Math.max(maxP, v); minP = Math.min(minP, v); }
      });
    }
    const pad = (maxP - minP) * 0.12 || maxP * 0.001;
    const topP = maxP + pad, botP = minP - pad, range = topP - botP || 1;
    const toY = (p) => h - 22 - ((p - botP) / range) * (h - 44);
    const chartW = w - 70;
    const slot = chartW / slice.length;
    const bodyW = Math.max(3, slot * 0.6);

    slice.forEach((c, i) => {
      const x = 8 + i * slot + slot / 2;
      const bull = c.close >= c.open;
      ctx.strokeStyle = ctx.fillStyle = bull ? "#38b28d" : "#d45d6e";
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, toY(c.high)); ctx.lineTo(x, toY(c.low)); ctx.stroke();
      const y1 = toY(c.open), y2 = toY(c.close);
      ctx.fillRect(x - bodyW / 2, Math.min(y1, y2), bodyW, Math.max(2, Math.abs(y2 - y1)));
    });

    if (sig && sig.entry != null) {
      const lines = [
        ["ENTRY", sig.entry, "#7aa7ff"],
        ["SL", sig.sl, "#d45d6e"],
        ["TP1", sig.tp1, "#38b28d"],
        ["TP2", sig.tp2, "#38b28d"],
        ["TP3", sig.tp3, "#38b28d"],
        ["TP4", sig.tp4, "#38b28d"]
      ];
      lines.forEach(([label, price, color]) => {
        if (price == null) return;
        const y = toY(price);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.setLineDash(label === "ENTRY" ? [] : [5, 4]);
        ctx.lineWidth = label === "ENTRY" ? 1.8 : 1.2;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(chartW, y); ctx.stroke();
        ctx.restore();
        ctx.fillStyle = color;
        ctx.fillRect(chartW + 2, y - 9, 64, 18);
        ctx.fillStyle = "#080c13";
        ctx.font = "bold 10px monospace";
        ctx.fillText(label, chartW + 7, y + 3);
      });
    }
  }

  function bindChartGestures() {
    const canvas = $("indicatorCanvas");
    canvas.addEventListener("pointerdown", (e) => {
      const rect = canvas.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      state.dragging = true;
      state.dragStartX = e.clientX;
      state.dragStartY = e.clientY;
      if (relX > rect.width - 70) {
        state.dragMode = "yscale";
        state.dragStartYScale = state.yScale;
      } else {
        state.dragMode = "pan";
        state.dragStartOffset = state.panOffset;
      }
    });
    window.addEventListener("pointermove", (e) => {
      if (!state.dragging) return;
      if (state.dragMode === "yscale") {
        const dy = e.clientY - state.dragStartY;
        state.yScale = Math.max(0.4, Math.min(3.0, state.dragStartYScale + dy * 0.008));
        $("yScaleVal").textContent = `${state.yScale.toFixed(1)}x`;
      } else {
        const dx = e.clientX - state.dragStartX;
        state.panOffset = state.dragStartOffset + Math.round(dx / 8);
      }
      drawIndicatorChart();
    });
    window.addEventListener("pointerup", () => { state.dragging = false; });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      state.visibleCount = Math.max(15, Math.min(120, state.visibleCount + (e.deltaY > 0 ? 5 : -5)));
      drawIndicatorChart();
    }, { passive: false });
    $("liveSnapBtn").onclick = () => { state.panOffset = 0; state.yScale = 1.0; $("yScaleVal").textContent = "1.0x"; drawIndicatorChart(); };
  }

  function renderNews() {
    const list = MOCK_NEWS.filter((n) => state.newsImp === "ALL" || n.impact === state.newsImp);
    $("newsList").innerHTML = list.map((n) => `
      <div class="news-card">
        <div class="news-top">
          <span class="tabular muted">${n.time} · ${n.cur}</span>
          <span class="${n.impact === "HIGH" ? "imp-high" : "imp-medium"}">${n.impact}</span>
        </div>
        <div class="news-title">${n.title}</div>
        <div class="news-meta tabular">Forecast: ${n.forecast} · Prev: ${n.prev} · Actual: ${n.actual}</div>
      </div>
    `).join("");
  }

  function renderCouncil(models = []) {
    if (!models.length) models = state.councilModels;
    $("cBull").textContent = models.filter((m) => m.stance === "BUY").length;
    $("cBear").textContent = models.filter((m) => m.stance === "SELL").length;
    $("cNeutral").textContent = models.filter((m) => m.stance === "HOLD" || m.stance === "NEUTRAL").length;
    $("councilGrid").innerHTML = models.map((m, i) => `
      <div class="council-card" data-midx="${i}">
        <div class="council-top">
          <div>
            <strong>${m.name}</strong>
            <div class="council-role">${m.role} · ${m.latencyMs || 0}ms</div>
          </div>
          <span class="dir-pill is-${m.stance === "BUY" ? "buy" : m.stance === "SELL" ? "sell" : "hold"}">${m.stance}</span>
        </div>
        <div class="news-meta" style="margin-top:6px;">${m.status} · ${m.reason || "Ready"}</div>
      </div>
    `).join("");
    document.querySelectorAll("[data-midx]").forEach((el) => {
      el.onclick = () => {
        const m = models[Number(el.dataset.midx)];
        $("drawerTitle").textContent = `${m.name} (${m.role})`;
        $("drawerJson").textContent = JSON.stringify(m, null, 2);
        $("jsonDrawerBackdrop").classList.remove("is-hidden");
      };
    });
  }

  async function loadSystem() {
    try {
      const [hRes, kRes, cRes] = await Promise.all([
        fetch("/health", { cache: "no-store" }),
        fetch("/api/keys/status", { cache: "no-store" }),
        fetch("/api/council/status", { cache: "no-store" })
      ]);
      if (!hRes.ok || !kRes.ok || !cRes.ok) throw new Error("Bad status response");
      const h = await hRes.json();
      const k = await kRes.json();
      const c = await cRes.json();
      const serverOk = h.status === "online" || h.status === "ok";
      $("serverStatusPill").classList.toggle("is-offline", !serverOk);
      $("serverStatusText").textContent = serverOk ? `Online · ${c.configured_count || 0}/10 AI` : "Offline";
      $("sysHealthText").textContent = `OK (${h.status}) · Feed: ${h.feed_status || "READY"}`;
      $("agentsDoneCount").textContent = `${c.configured_count || 0}/10 READY`;
      $("keyVaultList").innerHTML = (k.keys || []).map((item) => `
        <div class="vault-card">
          <div class="vault-top">
            <div><strong>${item.label}</strong><div class="council-role tabular">${item.env}</div></div>
            <span class="${item.configured ? "pill-gold" : "pill-muted"}">${item.configured ? "CONFIGURED" : "MISSING"}</span>
          </div>
        </div>
      `).join("");
      state.councilModels = Array.isArray(c.models) ? c.models : [];
      renderAgentDots();
      renderCouncil(state.councilModels);
    } catch (e) {
      $("serverStatusPill").classList.add("is-offline");
      $("serverStatusText").textContent = "Offline";
      $("sysHealthText").textContent = "Unreachable";
      logEvent(`Health check failed: ${e.message || e}`);
    }
  }

  function updateRoundTimer() {
    const now = Date.now();
    const len = state.tf * 60 * 1000;
    const round = Math.floor(now / len);
    const rem = Math.max(0, Math.floor((len - (now % len)) / 1000));
    const mm = String(Math.floor(rem / 60)).padStart(2, "0");
    const ss = String(rem % 60).padStart(2, "0");
    if (state.view === "viewPair") {
      $("wsRoundBadge").textContent = `ROUND #${round}`;
      $("wsCountdown").textContent = `${mm}:${ss}`;
    }
  }

  function bindEvents() {
    document.querySelectorAll("[data-nav]").forEach((b) => { b.onclick = () => switchView(b.dataset.nav); });
    $("openRunningBtn").onclick = () => switchView("viewRunning");
    $("viewAllRunningBtn").onclick = () => switchView("viewRunning");
    $("homeSearchInput").oninput = renderHome;
    $("marketsSearchInput").oninput = renderMarkets;
    document.querySelectorAll("#marketFilters .filter-btn").forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll("#marketFilters .filter-btn").forEach((x) => x.classList.remove("is-active"));
        b.classList.add("is-active");
        state.marketCat = b.dataset.cat;
        renderMarkets();
      };
    });
    document.querySelectorAll("#newsFilters .filter-btn").forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll("#newsFilters .filter-btn").forEach((x) => x.classList.remove("is-active"));
        b.classList.add("is-active");
        state.newsImp = b.dataset.imp;
        renderNews();
      };
    });
    document.querySelectorAll("#tfStrip .tf-btn").forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll("#tfStrip .tf-btn").forEach((x) => x.classList.remove("is-active"));
        b.classList.add("is-active");
        state.tf = Number(b.dataset.tf);
        loadPairAndAutoAnalyze();
      };
    });
    $("wsBackBtn").onclick = () => switchView("viewMarkets");
    $("pingServerBtn").onclick = loadSystem;
    $("testCouncilBtn").onclick = async () => {
      try {
        const res = await fetch("/api/council/status?test=1", { cache: "no-store" });
        const data = await res.json();
        state.councilModels = Array.isArray(data.models) ? data.models : [];
        renderAgentDots();
        renderCouncil(state.councilModels);
        logEvent(`Council refreshed (${data.online_count || 0}/10 online)`);
      } catch (e) {
        logEvent(`Council refresh failed: ${e.message || e}`);
      }
    };
    $("drawerCloseBtn").onclick = () => $("jsonDrawerBackdrop").classList.add("is-hidden");
    $("jsonDrawerBackdrop").onclick = (e) => { if (e.target.id === "jsonDrawerBackdrop") $("jsonDrawerBackdrop").classList.add("is-hidden"); };
    bindChartGestures();
  }

  renderHome();
  renderMarkets();
  renderNews();
  bindEvents();
  loadSystem();
  setInterval(loadSystem, 25000);
  setInterval(updateRoundTimer, 500);
})();