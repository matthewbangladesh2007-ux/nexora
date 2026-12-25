/* 3M Command Terminal - front end. Owner: MATTHEW. No build step, no dependencies. */
"use strict";

/* Attribution block. Object.freeze stops runtime mutation; it is not DRM. */
const OWNER_IDENTITY = Object.freeze({ owner: "MATTHEW", role: "Owner / Developer", locked: true });

function deepFreeze(value) {
  Object.values(value).forEach((child) => {
    if (child && typeof child === "object") deepFreeze(child);
  });
  return Object.freeze(value);
}

/* All branding, pairs, endpoints and feature flags. No API keys belong in this file. */
const APP_CONFIG = deepFreeze({
  brand: { name: "3M Command Terminal", tagline: "Live candle intelligence. View only.", fileSlug: "terminal" },
  timeframe: "3m",
  roundSeconds: 180,
  defaultPair: "EURUSD",
  pairs: [
    { symbol: "EURUSD", digits: 5, pip: 0.0001, previewBase: 1.085 },
    { symbol: "GBPUSD", digits: 5, pip: 0.0001, previewBase: 1.27 },
    { symbol: "USDJPY", digits: 3, pip: 0.01, previewBase: 150 },
    { symbol: "AUDUSD", digits: 5, pip: 0.0001, previewBase: 0.66 },
    { symbol: "USDCAD", digits: 5, pip: 0.0001, previewBase: 1.36 },
    { symbol: "NZDUSD", digits: 5, pip: 0.0001, previewBase: 0.6 },
    { symbol: "EURJPY", digits: 3, pip: 0.01, previewBase: 163 },
    { symbol: "GBPJPY", digits: 3, pip: 0.01, previewBase: 190 },
    { symbol: "XAUUSD", digits: 2, pip: 0.1, previewBase: 2650 }
  ],
  endpoints: { candles: "/api/candles", analyze: "/api/analyze" },
  aiMembers: ["Groq", "Gemini", "ChatGPT", "Claude", "DeepSeek"],
  timing: { pollMs: 5000, requestTimeoutMs: 25000, analyzeTimeoutMs: 75000, revealMs: 450, linkLostMs: 30000 },
  chart: { maxCandles: 80, minCandles: 28, pixelsPerCandle: 9 },
  features: { autoAnalyze: true, exportPng: true, ecg: true, offlinePreview: true, scanlines: true },
  colors: {
    buy: "#10d98a", sell: "#ff3b5c", hold: "#f5b301", cyan: "#00e5ff", sky: "#0ea5e9",
    ice: "#38bdf8", text: "#dbeafe", muted: "#7c93b3", grid: "rgba(56,189,248,0.10)", bg: "#020812"
  }
});

const C = APP_CONFIG.colors;
const HALTED_STATES = ["CLOSED", "NO_FEED", "LINK_LOST"];
const VERDICTS = ["BUY", "SELL", "HOLD"];
const REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const byId = (id) => document.getElementById(id);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const pairMeta = (symbol) => APP_CONFIG.pairs.find((p) => p.symbol === symbol);
const verdictColor = (verdict) => ({ BUY: C.buy, SELL: C.sell, HOLD: C.hold }[verdict] || C.muted);

const dom = {};
[
  "brandName", "brandTagline", "feedSource", "utcClock", "ownerBadge", "footerCredit", "autoBtn",
  "pairPills", "aiStrip", "chartStage", "hudPair", "hudRound", "hudStatus", "analyzeBtn",
  "refreshBtn", "exportBtn", "verdictPill", "verdictConfidence", "verdictSummary", "chartWrap",
  "chartCanvas", "ohlcReadout", "previewFlag", "haltOverlay", "haltTitle", "haltRound", "haltNote",
  "ecgCanvas", "progressName", "progressTrack", "progressFill", "progressLabel", "ringStage",
  "ringCanvas", "bearPct", "openDelta", "bullPct", "councilGrid", "scanlines"
].forEach((id) => { dom[id] = byId(id); });

const state = {
  pair: APP_CONFIG.defaultPair,
  feed: null,
  linkLost: false,
  feedByPair: new Map(),
  okAtByPair: new Map(),
  analyses: new Map(),
  linkStatus: Object.fromEntries(APP_CONFIG.aiMembers.map((name) => [name, "OFFLINE"])),
  feedEpoch: 0,
  analyzeSeq: 0,
  feedController: null,
  analyzeController: null,
  busy: false,
  notice: "",
  clockOffsetMs: 0,
  hover: null,
  progress: 0,
  progressJob: 0,
  chartDirty: true,
  ringDirty: true,
  lastRemaining: 0,
  shownBull: 0.5,
  embers: []
};

function safeText(value, limit = 400) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, limit);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

class ApiError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

async function fetchJson(url, signal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = () => controller.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    /* AUTH HOOK: attach session headers here when authentication is added. */
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    const isJson = (response.headers.get("content-type") || "").includes("application/json");
    if (!isJson) throw new ApiError("unreachable", "The API did not return JSON.");
    const data = await response.json();
    if (!response.ok) throw new ApiError("http", safeText(data.error || `HTTP ${response.status}`, 160));
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (signal.aborted) throw new ApiError("aborted", "Request replaced.");
    if (timedOut) throw new ApiError("timeout", "The server took too long to answer.");
    throw new ApiError("unreachable", "The server is unreachable.");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}

function normalizePayload(data) {
  if (!data || !pairMeta(data.pair) || !Array.isArray(data.candles) || !Array.isArray(data.council)) {
    throw new ApiError("unreachable", "Unexpected response from the API.");
  }
  const candles = data.candles
    .filter((k) => k && [k.t, k.o, k.h, k.l, k.c].every(Number.isFinite))
    .sort((a, b) => a.t - b.t);
  const council = APP_CONFIG.aiMembers.map((name) => {
    const row = data.council.find((m) => m && m.name === name) || {};
    return {
      name,
      status: ["LIVE", "OFFLINE", "TIMEOUT"].includes(row.status) ? row.status : "OFFLINE",
      verdict: VERDICTS.includes(row.verdict) ? row.verdict : "HOLD",
      confidence: clamp(Math.round(Number(row.confidence) || 0), 0, 100),
      reason: safeText(row.reason)
    };
  });
  return {
    pair: data.pair,
    mode: data.mode === "auto" ? "auto" : "manual",
    market_status: ["LIVE", "CLOSED", "NO_FEED"].includes(data.market_status) ? data.market_status : "NO_FEED",
    feed_source: safeText(data.feed_source, 40),
    round_number: Number(data.round_number) || 0,
    last_updated_utc: safeText(data.last_updated_utc, 30),
    verdict: VERDICTS.includes(data.verdict) ? data.verdict : "HOLD",
    confidence: clamp(Math.round(Number(data.confidence) || 0), 0, 100),
    summary: safeText(data.summary, 600),
    candles,
    council,
    preview: false
  };
}

function buildPreview(symbol) {
  const meta = pairMeta(symbol);
  let seed = Array.from(symbol).reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const now = Math.floor(Date.now() / 1000);
  const start = now - (now % 180) - 79 * 180;
  let price = meta.previewBase;
  const candles = [];
  for (let i = 0; i < 80; i += 1) {
    const step = meta.previewBase * 0.0003;
    const open = price;
    const close = open + (random() - 0.5) * step * 2;
    candles.push({
      t: start + i * 180, o: open, c: close,
      h: Math.max(open, close) + random() * step * 0.6,
      l: Math.min(open, close) - random() * step * 0.6,
      v: 0
    });
    price = close;
  }
  return {
    pair: symbol, mode: "manual", market_status: "NO_FEED", feed_source: "OFFLINE PREVIEW",
    round_number: 0, last_updated_utc: "", verdict: "HOLD", confidence: 0,
    summary: "OFFLINE PREVIEW: sample candles for layout only. Start server.py to load market data.",
    candles,
    council: APP_CONFIG.aiMembers.map((name) => ({
      name, status: "OFFLINE", verdict: "HOLD", confidence: 0, reason: "Server unreachable."
    })),
    preview: true
  };
}

function viewStatus() {
  if (!state.feed) return "CONNECTING";
  if (state.feed.preview) return "PREVIEW";
  if (state.linkLost) return "LINK_LOST";
  return state.feed.market_status;
}

const serverNow = () => (Date.now() + state.clockOffsetMs) / 1000;
const roundOf = (seconds) => Math.floor((seconds % 86400) / APP_CONFIG.roundSeconds) + 1;
const currentAnalysis = () => state.analyses.get(state.pair) || null;

function displayedRound() {
  const status = viewStatus();
  if (status === "LIVE") return roundOf(serverNow());
  if (status === "PREVIEW" || !state.feed || !state.feed.round_number) return 0;
  return state.feed.round_number;
}

const roundLabel = (number) => (number ? `ROUND #${number}` : "ROUND #---");

function displayedSignal() {
  const status = viewStatus();
  const analysis = currentAnalysis();
  if (HALTED_STATES.includes(status)) {
    const why = status === "LINK_LOST"
      ? "Connection to the server was lost. Verdict forced to HOLD."
      : state.feed.summary;
    return { verdict: "HOLD", confidence: 0, summary: why, expired: false, label: "HOLD" };
  }
  if (status === "LIVE" && analysis) {
    const expired = analysis.round !== roundOf(serverNow());
    return {
      verdict: analysis.verdict, confidence: analysis.confidence, expired, label: analysis.verdict,
      summary: expired ? `Signal from round #${analysis.round} has expired. Analyze again. ${analysis.summary}` : analysis.summary
    };
  }
  return {
    verdict: status === "PREVIEW" ? "HOLD" : "NONE", confidence: 0, expired: false,
    label: status === "PREVIEW" ? "HOLD" : "AWAITING",
    summary: state.feed ? state.feed.summary : "Connecting to the market feed."
  };
}

const pillButtons = new Map();
const aiLinks = new Map();
const cards = new Map();

function buildControls() {
  document.title = APP_CONFIG.brand.name;
  dom.brandName.textContent = APP_CONFIG.brand.name;
  dom.brandTagline.textContent = APP_CONFIG.brand.tagline;
  dom.ownerBadge.textContent = `OWNER: ${OWNER_IDENTITY.owner}`;
  dom.footerCredit.textContent = `OWNER: ${OWNER_IDENTITY.owner} (${OWNER_IDENTITY.role})`;
  dom.autoBtn.hidden = !APP_CONFIG.features.autoAnalyze;
  dom.exportBtn.hidden = !APP_CONFIG.features.exportPng;
  dom.scanlines.hidden = !APP_CONFIG.features.scanlines;
  dom.ecgCanvas.parentElement.hidden = !APP_CONFIG.features.ecg;

  APP_CONFIG.pairs.forEach(({ symbol }) => {
    const button = element("button", "pill", symbol);
    button.type = "button";
    button.addEventListener("click", () => selectPair(symbol));
    dom.pairPills.append(button);
    pillButtons.set(symbol, button);
  });

  APP_CONFIG.aiMembers.forEach((name) => {
    const item = element("li", "ai-link");
    dom.aiStrip.append(item);
    aiLinks.set(name, item);

    const card = element("button", "card");
    card.type = "button";
    card.setAttribute("aria-expanded", "false");
    const head = element("span", "card-head");
    const status = element("span", "card-status");
    head.append(element("span", "card-name", name), status);
    const voteRow = element("span", "card-vote");
    const vote = element("span", "verdict");
    const confidence = element("span", "mono confidence");
    voteRow.append(vote, confidence);
    const reason = element("span", "card-reason");
    const more = element("span", "card-more", "SHOW FULL REASON");
    card.append(head, voteRow, reason, more);
    card.addEventListener("click", () => {
      const open = card.getAttribute("aria-expanded") !== "true";
      card.setAttribute("aria-expanded", String(open));
      more.textContent = open ? "SHOW LESS" : "SHOW FULL REASON";
    });
    dom.councilGrid.append(card);
    cards.set(name, { card, status, vote, confidence, reason });
  });
}

function councilRows() {
  const status = viewStatus();
  const analysis = currentAnalysis();
  return APP_CONFIG.aiMembers.map((name) => {
    const link = status === "PREVIEW" || status === "LINK_LOST" ? "OFFLINE" : state.linkStatus[name];
    if (HALTED_STATES.includes(status)) {
      return { name, status: link, verdict: "HOLD", confidence: 0, reason: "Market halted. The council vote is forced to HOLD." };
    }
    if (status === "LIVE" && analysis) return analysis.council.find((m) => m.name === name);
    return {
      name, status: link, verdict: null, confidence: null,
      reason: status === "PREVIEW" ? "Server unreachable. No vote is available." : "Run ANALYZE to collect this model's vote and reason."
    };
  });
}

function render() {
  const status = viewStatus();
  const halted = HALTED_STATES.includes(status);
  const signal = displayedSignal();
  const statusText = { LIVE: "LIVE", CLOSED: "CLOSED", NO_FEED: "NO FEED", LINK_LOST: "OFFLINE", PREVIEW: "OFFLINE PREVIEW", CONNECTING: "CONNECTING" };

  pillButtons.forEach((button, symbol) => button.setAttribute("aria-pressed", String(symbol === state.pair)));
  dom.hudPair.textContent = state.pair;
  dom.analyzeBtn.textContent = `ANALYZE ${state.pair}`;
  dom.analyzeBtn.disabled = state.busy;
  dom.autoBtn.disabled = state.busy;
  dom.hudStatus.textContent = statusText[status];
  dom.hudStatus.dataset.status = status;
  dom.hudRound.textContent = roundLabel(displayedRound());
  dom.feedSource.textContent = state.feed ? state.feed.feed_source : "NORMAL-LIVE-FEED";

  dom.verdictPill.textContent = signal.label;
  dom.verdictPill.dataset.verdict = signal.verdict;
  dom.verdictPill.classList.toggle("is-expired", signal.expired);
  dom.verdictConfidence.textContent = signal.confidence ? `${signal.confidence}% CONF` : "--";
  dom.verdictSummary.textContent = state.notice || signal.summary;

  dom.previewFlag.hidden = status !== "PREVIEW";
  dom.haltOverlay.hidden = !halted;
  dom.chartStage.classList.toggle("is-halted", halted);
  dom.ringStage.classList.toggle("is-halted", halted);
  if (halted) {
    dom.haltTitle.textContent = { CLOSED: "MARKET CLOSED", NO_FEED: "NO MARKET FEED", LINK_LOST: "FEED LINK LOST" }[status];
    const number = displayedRound();
    dom.haltRound.textContent = number ? `HALTED AT ${roundLabel(number)}` : "HALTED: NO CANDLE RECEIVED";
    dom.haltNote.textContent = status === "CLOSED"
      ? "The feed has no fresh prices. Candle movement is frozen."
      : "Waiting for market data. Candle movement is frozen.";
  }

  councilRows().forEach((row) => {
    const link = aiLinks.get(row.name);
    const liveLink = status === "PREVIEW" || status === "LINK_LOST" ? "OFFLINE" : state.linkStatus[row.name];
    link.textContent = `${row.name} ${liveLink}`;
    link.dataset.status = liveLink;

    const view = cards.get(row.name);
    view.status.textContent = row.status;
    view.status.dataset.status = row.status;
    view.vote.textContent = row.verdict || "PENDING";
    view.vote.dataset.verdict = row.verdict || "NONE";
    view.card.dataset.verdict = row.verdict || "NONE";
    view.confidence.textContent = row.confidence === null ? "--" : `${row.confidence}%`;
    view.reason.textContent = row.reason || "No rationale supplied.";
  });

  state.chartDirty = true;
  state.ringDirty = true;
}

function applyFeed(data) {
  const serverTime = Date.parse(data.last_updated_utc);
  if (Number.isFinite(serverTime)) state.clockOffsetMs = serverTime + 500 - Date.now();
  state.feed = data;
  state.linkLost = false;
  state.feedByPair.set(data.pair, data);
  state.okAtByPair.set(data.pair, Date.now());
  data.council.forEach((m) => { state.linkStatus[m.name] = m.status; });
  const analysis = state.analyses.get(data.pair);
  if (analysis && !analysis.live && data.market_status === "LIVE") state.analyses.delete(data.pair);
}

async function refreshFeed(force = false) {
  if (state.feedController && !force) return;
  if (state.feedController) state.feedController.abort();
  const controller = new AbortController();
  const epoch = state.feedEpoch;
  const symbol = state.pair;
  state.feedController = controller;
  const query = new URLSearchParams({ pair: symbol, tf: APP_CONFIG.timeframe });
  try {
    const data = normalizePayload(
      await fetchJson(`${APP_CONFIG.endpoints.candles}?${query}`, controller.signal, APP_CONFIG.timing.requestTimeoutMs)
    );
    if (epoch !== state.feedEpoch || data.pair !== state.pair) return;
    applyFeed(data);
    render();
  } catch (error) {
    if (error.kind === "aborted" || epoch !== state.feedEpoch) return;
    const cached = state.feedByPair.get(symbol);
    if (cached) {
      state.feed = cached;
      state.linkLost = Date.now() - state.okAtByPair.get(symbol) > APP_CONFIG.timing.linkLostMs;
    } else if (APP_CONFIG.features.offlinePreview) {
      if (!state.feed || !state.feed.preview) state.feed = buildPreview(symbol);
    }
    render();
  } finally {
    if (state.feedController === controller) state.feedController = null;
  }
}

function selectPair(symbol) {
  if (symbol === state.pair || !pairMeta(symbol)) return;
  cancelAnalysis();
  state.feedEpoch += 1;
  state.pair = symbol;
  state.feed = state.feedByPair.get(symbol) || null;
  state.linkLost = false;
  state.notice = "";
  state.hover = null;
  state.lastRemaining = 0;
  state.shownBull = 0.5;
  dom.ohlcReadout.hidden = true;
  render();
  refreshFeed(true);
}

function storeAnalysis(data) {
  const last = data.candles[data.candles.length - 1];
  const live = data.market_status === "LIVE";
  state.analyses.set(data.pair, {
    verdict: data.verdict, confidence: data.confidence, summary: data.summary, council: data.council,
    round: data.round_number, live, origin: live && last ? { t: last.t, price: last.o } : null
  });
}

async function runAnalysis(auto) {
  cancelAnalysis();
  const sequence = state.analyzeSeq;
  const controller = new AbortController();
  state.analyzeController = controller;
  state.busy = true;
  state.notice = auto ? "AUTO ANALYZE: scanning pairs and polling the council." : `Polling the council for ${state.pair}.`;
  startProgress(auto ? "AUTO SCAN" : "ANALYZING");
  render();
  const params = auto ? { mode: "auto", tf: APP_CONFIG.timeframe } : { pair: state.pair, tf: APP_CONFIG.timeframe };
  try {
    const data = normalizePayload(await fetchJson(
      `${APP_CONFIG.endpoints.analyze}?${new URLSearchParams(params)}`,
      controller.signal, APP_CONFIG.timing.analyzeTimeoutMs
    ));
    if (sequence !== state.analyzeSeq || (!auto && data.pair !== state.pair)) return;
    await finishProgress();
    if (sequence !== state.analyzeSeq) return;
    if (data.pair !== state.pair) {
      state.feedEpoch += 1;
      state.pair = data.pair;
      state.hover = null;
      state.lastRemaining = 0;
      state.shownBull = 0.5;
      dom.ohlcReadout.hidden = true;
      if (state.feedController) state.feedController.abort();
      state.feedController = null;
    }
    applyFeed(data);
    storeAnalysis(data);
    state.notice = "";
  } catch (error) {
    if (error.kind === "aborted" || sequence !== state.analyzeSeq) return;
    stopProgress("FAILED");
    state.notice = `Analysis unavailable. ${error.message}`;
  }
  state.busy = false;
  state.analyzeController = null;
  render();
}

function cancelAnalysis() {
  state.analyzeSeq += 1;
  if (state.analyzeController) state.analyzeController.abort();
  state.analyzeController = null;
  state.busy = false;
  stopProgress("IDLE");
}

function setProgress(value) {
  state.progress = clamp(value, 0, 100);
  const whole = Math.floor(state.progress);
  dom.progressFill.style.transform = `scaleX(${state.progress / 100})`;
  dom.progressLabel.textContent = `${whole}%`;
  dom.progressTrack.setAttribute("aria-valuenow", String(whole));
}

function startProgress(name) {
  const job = ++state.progressJob;
  const started = performance.now();
  dom.progressName.textContent = name;
  setProgress(0);
  const step = (now) => {
    if (job !== state.progressJob) return;
    setProgress(92 * (1 - Math.exp(-(now - started) / 2600)));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function finishProgress() {
  const job = ++state.progressJob;
  const from = state.progress;
  const started = performance.now();
  return new Promise((resolve) => {
    const step = (now) => {
      if (job !== state.progressJob) return resolve();
      const ratio = clamp((now - started) / APP_CONFIG.timing.revealMs, 0, 1);
      setProgress(from + (100 - from) * ratio);
      if (ratio < 1) return requestAnimationFrame(step);
      dom.progressName.textContent = "COMPLETE";
      return resolve();
    };
    requestAnimationFrame(step);
  });
}

function stopProgress(name) {
  state.progressJob += 1;
  dom.progressName.textContent = name;
  setProgress(0);
}

function fitCanvas(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function line(ctx, x1, y1, x2, y2, color, width = 1, dash = []) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

const timeLabel = (seconds) => new Date(seconds * 1000).toISOString().slice(11, 16);

function drawChart() {
  const { ctx, width, height } = fitCanvas(dom.chartCanvas);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, width, height);
  ctx.font = "10px ui-monospace, Menlo, Consolas, monospace";
  ctx.textBaseline = "middle";

  const feed = state.feed;
  if (!feed || !feed.candles.length) {
    ctx.fillStyle = C.muted;
    ctx.textAlign = "center";
    ctx.fillText(feed ? "NO CANDLES RECEIVED" : "CONNECTING TO FEED", width / 2, height * 0.18);
    return;
  }

  const meta = pairMeta(state.pair);
  const axis = 68;
  const top = 12;
  const bottom = 18;
  const plotWidth = width - axis - 6;
  const plotHeight = height - top - bottom;
  const volumeHeight = plotHeight * 0.16;
  const priceHeight = plotHeight - volumeHeight - 8;
  const count = clamp(Math.floor(plotWidth / APP_CONFIG.chart.pixelsPerCandle), APP_CONFIG.chart.minCandles, APP_CONFIG.chart.maxCandles);
  const candles = feed.candles.slice(-count);
  const slot = plotWidth / count;
  const xOf = (index) => 6 + plotWidth - (candles.length - index - 0.5) * slot;

  let low = Math.min(...candles.map((k) => k.l));
  let high = Math.max(...candles.map((k) => k.h));
  const pad = (high - low) * 0.09 || meta.pip * 5;
  low -= pad;
  high += pad;
  const yOf = (price) => top + ((high - price) / (high - low)) * priceHeight;

  ctx.textAlign = "left";
  for (let i = 0; i <= 4; i += 1) {
    const price = high - ((high - low) * i) / 4;
    const y = yOf(price);
    line(ctx, 0, y, width - axis, y, C.grid);
    ctx.fillStyle = C.muted;
    ctx.fillText(price.toFixed(meta.digits), width - axis + 6, y);
  }

  const every = Math.max(1, Math.ceil(64 / slot));
  ctx.textAlign = "center";
  for (let i = candles.length - 1; i >= 0; i -= every) {
    const x = xOf(i);
    line(ctx, x, top, x, top + plotHeight, C.grid);
    ctx.fillStyle = C.muted;
    if (x > 20) ctx.fillText(timeLabel(candles[i].t), Math.min(x, width - axis - 16), height - 8);
  }

  const hasVolume = candles.some((k) => k.v > 0);
  const measure = (k) => (hasVolume ? k.v : k.h - k.l);
  const peak = Math.max(...candles.map(measure)) || 1;
  const body = Math.max(2, slot * 0.66);
  candles.forEach((k, i) => {
    const x = xOf(i);
    const color = k.c >= k.o ? C.buy : C.sell;
    line(ctx, x, yOf(k.h), x, yOf(k.l), color, 1);
    ctx.fillStyle = color;
    ctx.fillRect(x - body / 2, yOf(Math.max(k.o, k.c)), body, Math.max(1, Math.abs(yOf(k.o) - yOf(k.c))));
    const bar = (measure(k) / peak) * volumeHeight;
    ctx.globalAlpha = 0.32;
    ctx.fillRect(x - body / 2, top + plotHeight - bar, body, bar);
    ctx.globalAlpha = 1;
  });
  ctx.textAlign = "left";
  ctx.fillStyle = C.muted;
  ctx.fillText(hasVolume ? "VOLUME" : "CANDLE RANGE (NO VOLUME IN FEED)", 8, top + plotHeight - volumeHeight - 2);

  const status = viewStatus();
  const halted = HALTED_STATES.includes(status);
  const analysis = currentAnalysis();
  if (status === "LIVE" && analysis && analysis.origin) {
    const index = candles.findIndex((k) => k.t === analysis.origin.t);
    const { price } = analysis.origin;
    if (index >= 0 && price >= low && price <= high) {
      const x = xOf(index);
      const y = yOf(price);
      const color = verdictColor(analysis.verdict);
      line(ctx, x, y, width - axis, y, color, 1.4, [3, 3]);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 6, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.fill();
      const text = `SIGNAL OPEN ${price.toFixed(meta.digits)} ${analysis.verdict}`;
      const textWidth = ctx.measureText(text).width + 10;
      const left = clamp(x - textWidth - 8, 4, width - axis - textWidth - 4);
      const textY = clamp(y - 14, top + 8, top + priceHeight - 8);
      ctx.fillStyle = "rgba(2,8,18,0.9)";
      ctx.fillRect(left, textY - 8, textWidth, 16);
      ctx.fillStyle = color;
      ctx.fillText(text, left + 5, textY);
    }
  }

  const last = candles[candles.length - 1];
  const lastColor = halted ? C.hold : last.c >= last.o ? C.buy : C.sell;
  const lastY = yOf(last.c);
  line(ctx, 0, lastY, width - axis, lastY, lastColor, 1, [6, 4]);
  ctx.fillStyle = lastColor;
  ctx.fillRect(width - axis + 1, lastY - 8, axis - 2, 16);
  ctx.fillStyle = C.bg;
  ctx.fillText(last.c.toFixed(meta.digits), width - axis + 6, lastY);

  if (state.hover) {
    const index = clamp(Math.round(candles.length - 0.5 - (6 + plotWidth - state.hover.x) / slot), 0, candles.length - 1);
    const k = candles[index];
    const x = xOf(index);
    const y = clamp(state.hover.y, top, top + priceHeight);
    line(ctx, x, top, x, top + plotHeight, C.ice, 1, [2, 3]);
    line(ctx, 0, y, width - axis, y, C.ice, 1, [2, 3]);
    ctx.fillStyle = C.sky;
    ctx.fillRect(width - axis + 1, y - 8, axis - 2, 16);
    ctx.fillStyle = C.bg;
    ctx.fillText((high - ((y - top) / priceHeight) * (high - low)).toFixed(meta.digits), width - axis + 6, y);
    const f = (v) => v.toFixed(meta.digits);
    dom.ohlcReadout.textContent = `${timeLabel(k.t)} UTC  O ${f(k.o)}  H ${f(k.h)}  L ${f(k.l)}  C ${f(k.c)}`;
    dom.ohlcReadout.hidden = false;
  }
}

function heartbeat(phase) {
  const bump = (center, spread, size) => size * Math.exp(-(((phase - center) / spread) ** 2));
  return bump(0.18, 0.035, 0.16) - bump(0.33, 0.012, 0.18) + bump(0.36, 0.013, 1) -
    bump(0.39, 0.014, 0.32) + bump(0.62, 0.06, 0.28);
}

let ecgOffset = 0;
let ecgLast = 0;

function drawEcg(now) {
  if (!APP_CONFIG.features.ecg) return;
  const { ctx, width, height } = fitCanvas(dom.ecgCanvas);
  const status = viewStatus();
  const halted = HALTED_STATES.includes(status);
  const speed = state.busy ? 1.7 : halted ? 0.6 : 1;
  const elapsed = ecgLast ? Math.min(now - ecgLast, 100) : 16;
  ecgLast = now;
  if (!REDUCED_MOTION) ecgOffset += (elapsed / 1000) * speed;

  const color = halted ? C.hold : status === "PREVIEW" ? "#a78bfa" : C.cyan;
  const amplitude = height * (halted ? 0.28 : 0.6);
  const base = height * 0.68;
  const beat = 150;
  ctx.beginPath();
  for (let x = 0; x <= width; x += 1.5) {
    const phase = ((x / beat + ecgOffset) % 1 + 1) % 1;
    const y = base - heartbeat(phase) * amplitude;
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  const fade = ctx.createLinearGradient(0, 0, width, 0);
  fade.addColorStop(0, "rgba(14,165,233,0.05)");
  fade.addColorStop(1, color);
  ctx.strokeStyle = fade;
  ctx.lineWidth = 1.8;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.shadowBlur = 0;
}

function pressureTarget() {
  const candles = state.feed ? state.feed.candles : [];
  const last = candles[candles.length - 1];
  if (!last) return { bull: 0.5, delta: null };
  const recent = candles.slice(-14);
  const typical = recent.reduce((sum, k) => sum + (k.h - k.l), 0) / recent.length || pairMeta(state.pair).pip;
  const move = clamp((last.c - last.o) / typical, -1, 1);
  let bias = 0;
  const analysis = currentAnalysis();
  if (viewStatus() === "LIVE" && analysis && analysis.round === roundOf(serverNow())) {
    const live = analysis.council.filter((m) => m.status === "LIVE");
    const total = live.reduce((sum, m) => sum + m.confidence, 0);
    const net = live.reduce((sum, m) => sum + (m.verdict === "BUY" ? m.confidence : m.verdict === "SELL" ? -m.confidence : 0), 0);
    bias = total ? net / total : 0;
  }
  return { bull: clamp(0.5 + 0.36 * move + 0.12 * bias, 0.04, 0.96), delta: last.c - last.o };
}

function arc(ctx, cx, cy, radius, from, to, color, width, glow = 0, cap = "butt") {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, from, to);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = cap;
  ctx.shadowColor = color;
  ctx.shadowBlur = glow;
  ctx.stroke();
  ctx.restore();
}

function drawFlame(ctx, cx, cy, radius, head, size, elapsed) {
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 1; i <= 14; i += 1) {
    const from = head - i * 0.035;
    arc(ctx, cx, cy, radius, from, from + 0.04, `rgba(0,${Math.round(229 - i * 9)},255,${0.55 * (1 - i / 15)})`, size * 0.05 * (1 - i / 20), 10);
  }
  const hx = cx + Math.cos(head) * radius;
  const hy = cy + Math.sin(head) * radius;
  const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, size * 0.075);
  glow.addColorStop(0, "rgba(255,255,255,0.95)");
  glow.addColorStop(0.25, "rgba(0,229,255,0.75)");
  glow.addColorStop(1, "rgba(14,165,233,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(hx, hy, size * 0.075, 0, Math.PI * 2);
  ctx.fill();

  if (!REDUCED_MOTION) {
    if (state.embers.length < 70 && elapsed > 0) {
      const back = head - Math.PI / 2;
      for (let i = 0; i < 2; i += 1) {
        const speed = size * (0.03 + Math.random() * 0.09);
        state.embers.push({
          x: hx, y: hy, life: 1,
          vx: Math.cos(back) * speed + (Math.random() - 0.5) * speed,
          vy: Math.sin(back) * speed + (Math.random() - 0.5) * speed - size * 0.02
        });
      }
    }
    const seconds = elapsed / 1000;
    state.embers = state.embers.filter((ember) => ember.life > 0);
    state.embers.forEach((ember) => {
      ember.x += ember.vx * seconds;
      ember.y += ember.vy * seconds;
      ember.life -= seconds * 1.3;
      ctx.fillStyle = `rgba(56,189,248,${Math.max(ember.life, 0)})`;
      ctx.beginPath();
      ctx.arc(ember.x, ember.y, Math.max(0.5, size * 0.006 * ember.life), 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.restore();
}

let ringLast = 0;

function drawRing(now) {
  const status = viewStatus();
  const live = status === "LIVE";
  if (!live && !state.ringDirty) return;
  state.ringDirty = false;
  const elapsed = ringLast ? Math.min(now - ringLast, 100) : 16;
  ringLast = now;

  const { ctx, width, height } = fitCanvas(dom.ringCanvas);
  const size = Math.min(width, height);
  const cx = width / 2;
  const cy = height / 2;
  const outer = size * 0.43;
  const inner = size * 0.31;
  const top = -Math.PI / 2;
  const halted = HALTED_STATES.includes(status);

  const total = APP_CONFIG.roundSeconds;
  if (live) state.lastRemaining = total - (serverNow() % total);
  const remaining = status === "PREVIEW" ? 0 : state.lastRemaining;
  const fraction = clamp(remaining / total, 0, 1);

  arc(ctx, cx, cy, outer, 0, Math.PI * 2, "rgba(56,189,248,0.13)", size * 0.045);
  const head = top + (1 - fraction) * Math.PI * 2;
  if (fraction > 0) {
    arc(ctx, cx, cy, outer, head, top + Math.PI * 2, halted ? "#8a6d1d" : C.sky, size * 0.045, halted ? 0 : 16);
  }
  if (live) drawFlame(ctx, cx, cy, outer, head, size, elapsed);
  else state.embers = [];

  for (let i = 0; i < 60; i += 1) {
    const angle = top + (i / 60) * Math.PI * 2;
    const from = outer + size * 0.04;
    const to = from + size * (i % 5 === 0 ? 0.022 : 0.01);
    line(ctx, cx + Math.cos(angle) * from, cy + Math.sin(angle) * from, cx + Math.cos(angle) * to, cy + Math.sin(angle) * to, "rgba(125,211,252,0.3)");
  }

  const target = pressureTarget();
  if (live) state.shownBull += (target.bull - state.shownBull) * (REDUCED_MOTION ? 1 : 0.1);
  else state.shownBull = target.bull;
  const half = state.shownBull * Math.PI;
  const gap = 0.025;
  const thickness = size * 0.082;
  ctx.globalAlpha = halted || status === "PREVIEW" ? 0.45 : 1;
  arc(ctx, cx, cy, inner, -half + gap, half - gap, C.buy, thickness, live ? 18 : 0);
  arc(ctx, cx, cy, inner, half + gap, Math.PI * 2 - half - gap, C.sell, thickness, live ? 18 : 0);
  ctx.globalAlpha = 1;

  const seconds = Math.ceil(remaining);
  const clock = status === "PREVIEW" || status === "CONNECTING" || (halted && !remaining)
    ? "--:--"
    : `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = halted ? C.hold : C.text;
  ctx.font = `800 ${size * 0.12}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.fillText(clock, cx, cy - size * 0.015);
  ctx.font = `700 ${size * 0.032}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.fillStyle = C.muted;
  ctx.fillText(halted ? "HALTED" : status === "PREVIEW" ? "PREVIEW" : "CANDLE BURN", cx, cy - size * 0.11);
  ctx.fillText(roundLabel(displayedRound()), cx, cy + size * 0.075);
  const signal = displayedSignal();
  ctx.fillStyle = verdictColor(signal.verdict);
  ctx.fillText(signal.expired ? `${signal.label} (EXPIRED)` : signal.label, cx, cy + size * 0.125);

  const bull = Math.round(state.shownBull * 100);
  const known = state.feed && state.feed.candles.length;
  dom.bullPct.textContent = known ? `${bull}%` : "--";
  dom.bearPct.textContent = known ? `${100 - bull}%` : "--";
  if (target.delta === null) {
    dom.openDelta.textContent = "--";
  } else {
    const pips = target.delta / pairMeta(state.pair).pip;
    dom.openDelta.textContent = `${pips >= 0 ? "+" : ""}${pips.toFixed(1)} pips`;
  }
}

function exportPng() {
  if (!state.feed) return;
  const hover = state.hover;
  state.hover = null;
  dom.ohlcReadout.hidden = true;
  drawChart();

  const source = dom.chartCanvas;
  const scale = Math.max(1, source.width / Math.max(source.clientWidth, 1));
  const headerHeight = 58 * scale;
  const footerHeight = 28 * scale;
  const output = document.createElement("canvas");
  output.width = source.width;
  output.height = source.height + headerHeight + footerHeight;
  const ctx = output.getContext("2d");
  ctx.fillStyle = "#03060c";
  ctx.fillRect(0, 0, output.width, output.height);
  ctx.drawImage(source, 0, headerHeight);

  const status = viewStatus();
  const signal = displayedSignal();
  const maxWidth = output.width - 20 * scale;
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const label = status === "PREVIEW" ? "OFFLINE PREVIEW (SAMPLE DATA)" : status.replace("_", " ");
  ctx.textBaseline = "middle";
  ctx.fillStyle = C.cyan;
  ctx.font = `800 ${13 * scale}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.fillText(`${APP_CONFIG.brand.name}  ${state.pair} 3M`, 10 * scale, 14 * scale, maxWidth);
  ctx.fillStyle = verdictColor(signal.verdict);
  ctx.fillText(`${label}  ${roundLabel(displayedRound())}  ${signal.label}${signal.expired ? " (EXPIRED)" : ""}`, 10 * scale, 31 * scale, maxWidth);
  ctx.fillStyle = C.muted;
  ctx.font = `${10 * scale}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.fillText(`Exported ${stamp}`, 10 * scale, 47 * scale, maxWidth);
  ctx.fillText(`OWNER: ${OWNER_IDENTITY.owner} | View-only analysis, not financial advice`, 10 * scale, output.height - 14 * scale, maxWidth);

  output.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${APP_CONFIG.brand.fileSlug}_${state.pair}_3m_${stamp.replace(/[:-]/g, "")}.png`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, "image/png");

  state.hover = hover;
  if (state.hover) state.chartDirty = true;
}

let lastRoundShown = -1;

function tickClock() {
  dom.utcClock.textContent = `${new Date(serverNow() * 1000).toISOString().slice(11, 19)} UTC`;
  const number = displayedRound();
  if (number !== lastRoundShown) {
    lastRoundShown = number;
    render();
  }
}

function frame(now) {
  if (state.chartDirty) {
    state.chartDirty = false;
    drawChart();
  }
  drawRing(now);
  drawEcg(now);
  requestAnimationFrame(frame);
}

function onPointer(event) {
  const box = dom.chartCanvas.getBoundingClientRect();
  state.hover = { x: event.clientX - box.left, y: event.clientY - box.top };
  state.chartDirty = true;
}

function start() {
  buildControls();
  dom.analyzeBtn.addEventListener("click", () => runAnalysis(false));
  dom.autoBtn.addEventListener("click", () => runAnalysis(true));
  dom.refreshBtn.addEventListener("click", () => {
    state.notice = "";
    refreshFeed(true);
    render();
  });
  dom.exportBtn.addEventListener("click", exportPng);
  dom.chartCanvas.addEventListener("pointermove", onPointer);
  dom.chartCanvas.addEventListener("pointerdown", onPointer);
  dom.chartCanvas.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch") return;
    state.hover = null;
    dom.ohlcReadout.hidden = true;
    state.chartDirty = true;
  });
  const markDirty = () => { state.chartDirty = true; state.ringDirty = true; };
  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(markDirty);
    observer.observe(dom.chartWrap);
    observer.observe(dom.ringCanvas);
  }
  window.addEventListener("resize", markDirty);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshFeed(true);
  });

  render();
  refreshFeed(true);
  setInterval(() => { if (!document.hidden) refreshFeed(false); }, APP_CONFIG.timing.pollMs);
  setInterval(tickClock, 250);
  requestAnimationFrame(frame);
}

start();
