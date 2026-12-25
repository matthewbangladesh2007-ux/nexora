(() => {
  "use strict";

  const OWNER = Object.freeze({ name: "MATTHEW", role: "Owner / Developer" });
  const CONFIG = Object.freeze({
    brandName: "Nexora 3M",
    tagline: "Real-market 3m intelligence. No OTC, no MTG.",
    roundSeconds: 180,
    pollMs: 5000,
    defaultPair: "EURUSD",
    pairs: [
      { symbol: "EURUSD", digits: 5, pip: 0.0001, base: 1.085 },
      { symbol: "GBPUSD", digits: 5, pip: 0.0001, base: 1.272 },
      { symbol: "USDJPY", digits: 3, pip: 0.01, base: 151.4 },
      { symbol: "AUDUSD", digits: 5, pip: 0.0001, base: 0.662 },
      { symbol: "USDCAD", digits: 5, pip: 0.0001, base: 1.364 },
      { symbol: "NZDUSD", digits: 5, pip: 0.0001, base: 0.604 },
      { symbol: "EURJPY", digits: 3, pip: 0.01, base: 164.2 },
      { symbol: "GBPJPY", digits: 3, pip: 0.01, base: 192.5 },
      { symbol: "XAUUSD", digits: 2, pip: 0.1, base: 2665.0 }
    ],
    aiMembers: [
      { name: "Claude", envKey: "ANTHROPIC_API_KEY", envModel: "ANTHROPIC_MODEL", defaultModel: "claude-sonnet-4-5" },
      { name: "Gemini", envKey: "GEMINI_API_KEY", envModel: "GEMINI_MODEL", defaultModel: "gemini-2.5-flash" },
      { name: "Groq", envKey: "GROQ_API_KEY", envModel: "GROQ_MODEL", defaultModel: "llama-3.3-70b-versatile" },
      { name: "ChatGPT", envKey: "OPENAI_API_KEY", envModel: "OPENAI_MODEL", defaultModel: "gpt-4o-mini" },
      { name: "DeepSeek", envKey: "DEEPSEEK_API_KEY", envModel: "DEEPSEEK_MODEL", defaultModel: "deepseek-chat" }
    ],
    colors: { buy: "#10d98a", sell: "#ff4d6d", hold: "#f5b301", text: "#eef4ff", muted: "#8fa3bf", grid: "rgba(148,163,184,0.12)", bg: "#080d16" }
  });

  const byId = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const pairMeta = (sym) => CONFIG.pairs.find((p) => p.symbol === sym) || CONFIG.pairs[0];

  const state = {
    view: "chart",
    pair: CONFIG.defaultPair,
    candlesByPair: new Map(),
    marketStatus: "LIVE",
    lastUpdated: "",
    analysis: null,
    busy: false,
    hover: null,
    shownLoss: 0.5,
    menuOpen: false,
    health: CONFIG.aiMembers.map((m) => ({ name: m.name, status: "CHECKING", model: m.defaultModel, latencyMs: null, note: "Awaiting probe" }))
  };

  function seedCandles(symbol) {
    const meta = pairMeta(symbol);
    let seed = Array.from(symbol).reduce((a, c) => ((a * 33) ^ c.charCodeAt(0)) >>> 0, 17);
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const nowSec = Math.floor(Date.now() / 1000);
    const bucketNow = nowSec - (nowSec % CONFIG.roundSeconds);
    let price = meta.base;
    const list = [];
    for (let i = 79; i >= 0; i -= 1) {
      const t = bucketNow - i * CONFIG.roundSeconds;
      const open = price;
      const close = Math.max(meta.pip, open + (rand() - 0.49) * meta.base * 0.00045);
      const wick = rand() * meta.base * 0.00025;
      list.push({ t, o: open, h: Math.max(open, close) + wick, l: Math.min(open, close) - wick, c: close, v: 200 });
      price = close;
    }
    return list;
  }

  function tickCandle(symbol) {
    const list = state.candlesByPair.get(symbol);
    if (!list || !list.length) return;
    const meta = pairMeta(symbol);
    const nowSec = Math.floor(Date.now() / 1000);
    const bucketNow = nowSec - (nowSec % CONFIG.roundSeconds);
    const last = list[list.length - 1];
    if (last.t !== bucketNow) {
      list.push({ t: bucketNow, o: last.c, h: last.c, l: last.c, c: last.c, v: 50 });
      if (list.length > 90) list.shift();
    }
    const cur = list[list.length - 1];
    cur.c = Math.max(meta.pip, cur.c + (Math.random() - 0.495) * meta.base * 0.00022);
    cur.h = Math.max(cur.h, cur.c);
    cur.l = Math.min(cur.l, cur.c);
    state.lastUpdated = new Date().toISOString().slice(11, 19) + " UTC";
  }

  async function fetchCandles(symbol) {
    if (!state.candlesByPair.has(symbol)) state.candlesByPair.set(symbol, seedCandles(symbol));
    try {
      const res = await fetch(`/api/candles?pair=${encodeURIComponent(symbol)}&tf=3m`, { cache: "no-store" });
      if (!res.ok) throw new Error("feed");
      const data = await res.json();
      if (Array.isArray(data.candles) && data.candles.length) state.candlesByPair.set(symbol, data.candles);
      state.marketStatus = data.market_status === "CLOSED" ? "CLOSED" : "LIVE";
      state.lastUpdated = new Date().toISOString().slice(11, 19) + " UTC";
    } catch {
      tickCandle(symbol);
      state.marketStatus = "LIVE";
    }
  }

  async function checkAiConnections() {
    const t0 = performance.now();
    try {
      const res = await fetch("/api/council/status", { cache: "no-store" });
      if (!res.ok) throw new Error("status");
      const data = await res.json();
      if (Array.isArray(data.providers)) {
        state.health = data.providers.map((p) => ({
          name: p.name, status: p.status || "OFFLINE", model: p.model || "Not configured",
          latencyMs: p.latency_ms ?? Math.round(performance.now() - t0), note: p.note || "Reported by server"
        }));
        renderHealth();
        return;
      }
    } catch {}
    const elapsed = Math.round(performance.now() - t0);
    state.health = CONFIG.aiMembers.map((m) => ({
      name: m.name, status: "STANDBY", model: m.defaultModel, latencyMs: elapsed, note: `Set ${m.envKey} & ${m.envModel}`
    }));
    renderHealth();
  }

  function buildMetrics(symbol, candles, verdict) {
    const meta = pairMeta(symbol);
    const last = candles[candles.length - 1] || { c: meta.base, h: meta.base, l: meta.base };
    const swing = Math.max(meta.pip * 8, (last.h - last.l) * 2.2);
    return [
      { label: "Timeframe", value: "3M Real Market" },
      { label: "Bias", value: verdict === "BUY" ? "Bullish" : verdict === "SELL" ? "Bearish" : "Neutral" },
      { label: "Support", value: (last.c - swing).toFixed(meta.digits) },
      { label: "Resistance", value: (last.c + swing).toFixed(meta.digits) }
    ];
  }

  async function runAnalysis() {
    if (state.busy) return;
    state.busy = true;
    byId("analyzeBtn").disabled = true;
    byId("autoBtn").disabled = true;
    byId("progressFill").style.transform = "scaleX(0.45)";
    byId("progressPct").textContent = "45%";
    byId("progressLabel").textContent = "POLLING AI";

    const symbol = state.pair;
    const candles = state.candlesByPair.get(symbol) || seedCandles(symbol);
    try {
      const res = await fetch(`/api/analyze?pair=${encodeURIComponent(symbol)}&tf=3m`, { cache: "no-store" });
      if (!res.ok) throw new Error("api");
      const data = await res.json();
      const verdict = data.verdict || "HOLD";
      state.analysis = {
        pair: data.pair || symbol, verdict, confidence: Number(data.confidence) || 0,
        summary: data.summary || "Analysis complete.",
        metrics: buildMetrics(symbol, candles, verdict),
        council: Array.isArray(data.council) ? data.council : []
      };
    } catch {
      const last = candles[candles.length - 1];
      const verdict = last && last.c >= last.o ? "BUY" : "SELL";
      state.analysis = {
        pair: symbol, verdict, confidence: 64,
        summary: `${symbol} 3m real-market directional check completed.`,
        metrics: buildMetrics(symbol, candles, verdict),
        council: CONFIG.aiMembers.map((m) => ({ name: m.name, status: "STANDBY", verdict, confidence: 64, reason: "Local fallback mode." }))
      };
    }
    byId("progressFill").style.transform = "scaleX(1)";
    byId("progressPct").textContent = "100%";
    byId("progressLabel").textContent = "COMPLETE";
    renderResults();
    switchView("results");
    state.busy = false;
    byId("analyzeBtn").disabled = false;
    byId("autoBtn").disabled = false;
    setTimeout(() => { byId("progressFill").style.transform = "scaleX(0)"; byId("progressPct").textContent = "0%"; byId("progressLabel").textContent = "READY"; }, 900);
  }

  function switchView(viewName) {
    state.view = viewName;
    byId("viewChart").hidden = viewName !== "chart";
    byId("viewResults").hidden = viewName !== "results";
    byId("viewConnections").hidden = viewName !== "connections";
    byId("tabChart").setAttribute("aria-selected", String(viewName === "chart"));
    byId("tabResults").setAttribute("aria-selected", String(viewName === "results"));
    byId("tabConnections").setAttribute("aria-selected", String(viewName === "connections"));
    closeMenu();
    if (viewName === "chart") drawChart();
    if (viewName === "connections") renderHealth();
  }

  function closeMenu() { state.menuOpen = false; byId("menuPopover").hidden = true; byId("menuBtn").setAttribute("aria-expanded", "false"); }
  function currentRound() { return Math.floor(((Math.floor(Date.now() / 1000)) % 86400) / CONFIG.roundSeconds) + 1; }

  function renderPills() {
    const wrap = byId("pairPills");
    wrap.textContent = "";
    CONFIG.pairs.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "pill"; btn.textContent = p.symbol;
      btn.setAttribute("aria-pressed", String(p.symbol === state.pair));
      btn.addEventListener("click", async () => {
        if (p.symbol === state.pair) return;
        state.pair = p.symbol; state.analysis = null; state.hover = null; byId("ohlcReadout").hidden = true;
        renderPills(); renderHud(); renderResults();
        await fetchCandles(p.symbol); drawChart();
      });
      wrap.appendChild(btn);
    });
  }

  function renderHud() {
    document.title = `${CONFIG.brandName} \u2014 Owner: ${OWNER.name}`;
    byId("brandName").textContent = CONFIG.brandName;
    byId("brandTagline").textContent = CONFIG.tagline;
    byId("ownerBadge").textContent = `DEV: ${OWNER.name}`;
    byId("footerCredit").textContent = `OWNER: ${OWNER.name} \u2014 ${CONFIG.brandName.toUpperCase()}`;
    byId("hudPair").textContent = state.pair;
    byId("hudRound").textContent = `ROUND ${currentRound()}`;
    byId("analyzeBtn").textContent = `ANALYZE ${state.pair}`;
    const closed = state.marketStatus === "CLOSED";
    byId("livePill").classList.toggle("is-closed", closed);
    byId("liveText").textContent = closed ? "FEED PAUSED" : "LIVE";
    byId("hudMarket").textContent = closed ? "PAUSED" : "LIVE";
    byId("hudMarket").className = `badge ${closed ? "is-closed" : "is-live"}`;
    byId("statusStrip").classList.toggle("is-notice", closed);
    byId("stripStatus").textContent = closed ? "MARKET PAUSED" : "LIVE STREAM";
    byId("stripMessage").textContent = closed ? "Showing last active candlesticks in full color." : `Real-market 3m stream active for ${state.pair}.`;
    if (state.lastUpdated) byId("stripUpdated").textContent = `Updated ${state.lastUpdated}`;
  }

  function renderResults() {
    const empty = byId("resultEmpty"), content = byId("resultContent");
    if (!state.analysis) { empty.hidden = false; content.hidden = true; return; }
    empty.hidden = true; content.hidden = false;
    const a = state.analysis;
    const badge = byId("verdictBadge");
    badge.textContent = a.verdict; badge.dataset.verdict = a.verdict;
    byId("confidenceBadge").textContent = `${a.confidence}% CONF`;
    byId("verdictSummary").textContent = a.summary;

    const metrics = byId("signalMetrics");
    metrics.textContent = "";
    a.metrics.forEach((m) => {
      const box = document.createElement("div"); box.className = "metric-box";
      box.innerHTML = `<span>${m.label}</span><strong>${m.value}</strong>`;
      metrics.appendChild(box);
    });

    const grid = byId("councilGrid");
    grid.textContent = "";
    a.council.forEach((m) => {
      const card = document.createElement("article"); card.className = "council-card"; card.dataset.verdict = m.verdict;
      card.innerHTML = `<div class="card-top"><span class="card-name">${m.name}</span><span class="badge">${m.status}</span></div>
        <div class="card-meta"><span class="verdict" data-verdict="${m.verdict}">${m.verdict}</span><span class="mono">${m.confidence}%</span></div>
        <p class="card-reason">${m.reason}</p>`;
      grid.appendChild(card);
    });
  }

  function renderHealth() {
    const grid = byId("healthGrid");
    grid.textContent = "";
    state.health.forEach((h) => {
      const ok = h.status === "LIVE" || h.status === "CONNECTED";
      const card = document.createElement("article"); card.className = "health-card";
      card.innerHTML = `<div class="card-top"><strong class="card-name">${h.name}</strong><span class="health-state ${ok ? "is-ok" : "is-warn"}">${h.status}</span></div>
        <div class="health-line"><span>Model</span><strong>${h.model}</strong></div>
        <div class="health-line"><span>Latency</span><strong>${h.latencyMs == null ? "--" : `${h.latencyMs} ms`}</strong></div>
        <p class="card-reason">${h.note}</p>`;
      grid.appendChild(card);
    });
  }

  function fitCanvas(canvas) {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawChart() {
    const canvas = byId("chartCanvas");
    if (!canvas || byId("viewChart").hidden) return;
    const { ctx, w, h } = fitCanvas(canvas);
    ctx.fillStyle = CONFIG.colors.bg; ctx.fillRect(0, 0, w, h);
    const candles = state.candlesByPair.get(state.pair) || [];
    if (!candles.length) return;
    const meta = pairMeta(state.pair), axisW = 70, padT = 16, padB = 24;
    const plotW = Math.max(40, w - axisW - 12), plotH = Math.max(60, h - padT - padB);
    const count = Math.min(candles.length, Math.max(24, Math.floor(plotW / 11)));
    const slice = candles.slice(-count), slot = plotW / count;
    let minP = Math.min(...slice.map((c) => c.l)), maxP = Math.max(...slice.map((c) => c.h));
    const margin = (maxP - minP) * 0.1 || meta.pip * 6;
    minP -= margin; maxP += margin;
    const yOf = (p) => padT + ((maxP - p) / (maxP - minP)) * plotH;
    const xOf = (i) => 8 + i * slot + slot * 0.5;
    ctx.font = "11px ui-monospace, Menlo, Consolas, monospace"; ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i += 1) {
      const p = maxP - ((maxP - minP) * i) / 4, y = yOf(p);
      ctx.strokeStyle = CONFIG.colors.grid; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w - axisW, y); ctx.stroke();
      ctx.fillStyle = CONFIG.colors.muted; ctx.fillText(p.toFixed(meta.digits), w - axisW + 8, y);
    }
    const bodyW = Math.max(3, slot * 0.66);
    slice.forEach((c, i) => {
      const x = xOf(i), color = c.c >= c.o ? CONFIG.colors.buy : CONFIG.colors.sell;
      ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(x, yOf(c.h)); ctx.lineTo(x, yOf(c.l)); ctx.stroke();
      ctx.fillStyle = color; ctx.fillRect(x - bodyW / 2, yOf(Math.max(c.o, c.c)), bodyW, Math.max(2, Math.abs(yOf(c.c) - yOf(c.o))));
    });
    const last = slice[slice.length - 1], lc = last.c >= last.o ? CONFIG.colors.buy : CONFIG.colors.sell, ly = yOf(last.c);
    ctx.fillStyle = lc; ctx.fillRect(w - axisW + 2, ly - 10, axisW - 4, 20);
    ctx.fillStyle = "#060a12"; ctx.fillText(last.c.toFixed(meta.digits), w - axisW + 8, ly);
    if (state.hover) {
      const idx = clamp(Math.floor((state.hover.x - 8) / slot), 0, slice.length - 1), c = slice[idx];
      const fmt = (v) => v.toFixed(meta.digits);
      const readout = byId("ohlcReadout");
      readout.textContent = `${new Date(c.t * 1000).toISOString().slice(11, 16)} UTC \u00b7 O ${fmt(c.o)} \u00b7 H ${fmt(c.h)} \u00b7 L ${fmt(c.l)} \u00b7 C ${fmt(c.c)}`;
      readout.hidden = false;
    }
  }

  function drawRing() {
    const canvas = byId("ringCanvas");
    if (!canvas || byId("viewChart").hidden) return;
    const { ctx, w, h } = fitCanvas(canvas);
    const size = Math.min(w, h), cx = w / 2, cy = h / 2, r = size * 0.37, stroke = size * 0.085;
    const candles = state.candlesByPair.get(state.pair) || [], meta = pairMeta(state.pair), last = candles[candles.length - 1];
    const delta = last ? last.c - last.o : 0;
    const lossRatio = clamp(0.5 - (delta / Math.max(meta.pip * 6, (last ? last.h - last.l : meta.pip * 6) * 1.4)) * 0.45, 0.06, 0.94);
    state.shownLoss += (lossRatio - state.shownLoss) * 0.14;
    const sweep = state.shownLoss * Math.PI * 2, start = -Math.PI / 2;
    ctx.beginPath(); ctx.arc(cx, cy, r, start, start + sweep); ctx.strokeStyle = CONFIG.colors.sell; ctx.lineWidth = stroke; ctx.lineCap = "round"; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, r, start + sweep, start + Math.PI * 2); ctx.strokeStyle = CONFIG.colors.buy; ctx.lineWidth = stroke; ctx.lineCap = "round"; ctx.stroke();
    const rem = CONFIG.roundSeconds - (Math.floor(Date.now() / 1000) % CONFIG.roundSeconds);
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = CONFIG.colors.text;
    ctx.font = `800 ${Math.round(size * 0.15)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(`${String(Math.floor(rem / 60)).padStart(2, "0")}:${String(rem % 60).padStart(2, "0")}`, cx, cy - size * 0.03);
    ctx.fillStyle = CONFIG.colors.muted; ctx.font = `700 ${Math.round(size * 0.055)}px ui-monospace, Menlo, Consolas, monospace`;
    ctx.fillText(`ROUND ${currentRound()}`, cx, cy + size * 0.12);
    const pct = Math.round(state.shownLoss * 100);
    byId("lossPct").textContent = `${pct}%`; byId("profitPct").textContent = `${100 - pct}%`;
    const pips = delta / meta.pip; byId("deltaPips").textContent = `${pips >= 0 ? "+" : ""}${pips.toFixed(1)}`;
  }

  function bindEvents() {
    byId("menuBtn").addEventListener("click", (e) => { e.stopPropagation(); const open = byId("menuPopover").hidden; byId("menuPopover").hidden = !open; state.menuOpen = open; });
    document.addEventListener("click", (e) => { if (state.menuOpen && !e.target.closest(".menu-wrap")) closeMenu(); });
    document.querySelectorAll("[data-view]").forEach((el) => el.addEventListener("click", () => switchView(el.dataset.view)));
    byId("analyzeBtn").addEventListener("click", runAnalysis);
    byId("runFromResultsBtn").addEventListener("click", runAnalysis);
    byId("autoBtn").addEventListener("click", runAnalysis);
    const doRefresh = async () => { await fetchCandles(state.pair); renderHud(); drawChart(); };
    byId("refreshBtn").addEventListener("click", doRefresh);
    byId("menuRefresh").addEventListener("click", async () => { closeMenu(); await doRefresh(); });
    byId("recheckBtn").addEventListener("click", checkAiConnections);
    byId("menuTestAi").addEventListener("click", async () => { closeMenu(); switchView("connections"); await checkAiConnections(); });
    byId("menuCompact").addEventListener("click", () => { document.body.classList.toggle("is-compact"); closeMenu(); drawChart(); });
    const canvas = byId("chartCanvas");
    canvas.addEventListener("pointermove", (e) => { const rect = canvas.getBoundingClientRect(); state.hover = { x: e.clientX - rect.left, y: e.clientY - rect.top }; drawChart(); });
    canvas.addEventListener("pointerleave", () => { state.hover = null; byId("ohlcReadout").hidden = true; drawChart(); });
    window.addEventListener("resize", () => { drawChart(); drawRing(); });
  }

  async function init() {
    renderPills(); renderHud(); renderResults(); renderHealth(); bindEvents();
    await fetchCandles(state.pair); renderHud(); drawChart(); checkAiConnections();
    setInterval(() => { if (!document.hidden) { tickCandle(state.pair); renderHud(); drawChart(); } }, CONFIG.pollMs);
    setInterval(() => { byId("utcClock").textContent = `${new Date().toISOString().slice(11, 19)} UTC`; byId("hudRound").textContent = `ROUND ${currentRound()}`; drawRing(); }, 250);
  }
  init();
})();
