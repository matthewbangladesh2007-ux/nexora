(() => {
"use strict";

const HISTORY_KEY = "nexora_3m_history_v3";
const TRADE_KEY = "nexora_3m_trade_v3";
const TF_KEY = "nexora_tf";
const MODELS = ["Claude", "Gemini", "Groq", "ChatGPT", "DeepSeek"];
let tfMin = 3, CANDLE_SEC = 180, GATE_SEC = 10, settling = false;

const pairs = (list) => list.map(([sym, tag, digits, pip, base, chg]) => ({ sym, tag, digits, pip, base, chg }));
const FOREX_PAIRS = pairs([
    ["XAUUSD","METAL",2,0.1,2648.30,0.42], ["XAGUSD","METAL",3,0.01,30.420,-0.18], ["WTIUSD","OIL",2,0.05,70.85,0.27],
    ["EURUSD","FX",4,0.0001,1.0842,0.11], ["GBPUSD","FX",4,0.0001,1.2715,-0.09], ["USDJPY","FX",2,0.01,151.36,0.23],
    ["USDCHF","FX",4,0.0001,0.8814,-0.07], ["USDCAD","FX",4,0.0001,1.3628,0.05], ["AUDUSD","FX",4,0.0001,0.6587,-0.21],
    ["NZDUSD","FX",4,0.0001,0.5993,-0.14], ["EURGBP","FX",4,0.0001,0.8527,0.08], ["EURJPY","FX",2,0.01,164.10,0.31],
    ["GBPJPY","FX",2,0.01,192.45,0.19], ["AUDJPY","FX",2,0.01,99.70,-0.12], ["EURAUD","FX",4,0.0001,1.6460,0.26],
    ["EURCHF","FX",4,0.0001,0.9556,0.03], ["GBPCHF","FX",4,0.0001,1.1207,-0.11], ["CADJPY","FX",2,0.01,111.06,0.16]
]);
const CRYPTO_PAIRS = pairs([
    ["BTCUSDT","SPOT",2,1,96420.50,1.24], ["ETHUSDT","SPOT",2,0.5,3384.20,0.86], ["BNBUSDT","SPOT",2,0.1,692.40,-0.31],
    ["SOLUSDT","SPOT",2,0.05,189.35,2.10], ["XRPUSDT","SPOT",4,0.0005,2.1845,-0.74], ["ADAUSDT","SPOT",4,0.0005,0.8921,0.45],
    ["DOGEUSDT","SPOT",4,0.0001,0.3152,-1.12], ["AVAXUSDT","SPOT",2,0.05,38.64,0.93], ["LINKUSDT","SPOT",2,0.01,22.81,1.37],
    ["DOTUSDT","SPOT",3,0.01,6.942,-0.28], ["LTCUSDT","SPOT",2,0.05,103.55,0.17], ["TRXUSDT","SPOT",4,0.0001,0.2534,0.09],
    ["SUIUSDT","SPOT",4,0.001,4.2180,1.85], ["NEARUSDT","SPOT",3,0.01,5.214,-0.66], ["APTUSDT","SPOT",3,0.01,9.183,0.52],
    ["POLUSDT","SPOT",4,0.0005,0.4761,-0.40], ["PEPEUSDT","SPOT",8,0.000001,0.00001824,2.45], ["SHIBUSDT","SPOT",8,0.000001,0.00002176,-0.93]
]);

const OTC_PAIRS = FOREX_PAIRS.filter((p) => p.tag === "FX").map((p) => ({ ...p, sym: `${p.sym}OTC`, tag: "OTC" }));

const $ = (id) => document.getElementById(id);
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_e) { return fallback; } };
const write = (key, val) => { try { localStorage.setItem(key, JSON.stringify(val)); } catch (_e) {} };

const state = {
    activeView: "viewForex", pair: null, category: "CRYPTO", candles: [], sourceLabel: "--",
    ws: null, wsReconnectTimer: null, currentRound: 0, profitPressure: 0.5, lossPressure: 0.5,
    trade: read(TRADE_KEY, null), lastAnalysis: null, isScanning: false,
    history: read(HISTORY_KEY, []).filter((r) => r.dateKey === dateKey() || r.result === "OPEN")
};

function dateKey() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
}
function clockText(date) {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
    return `${f.format(date).replace(",", "").toUpperCase()} BST`;
}
function mmssText(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
function candleSync() {
    const now = Date.now(), len = CANDLE_SEC * 1000;
    const remainingSec = (len - (now % len)) / 1000;
    return { roundIndex: Math.floor(now / len), remainingSec, gateOpen: remainingSec <= GATE_SEC };
}
const meta = (sym) => FOREX_PAIRS.concat(CRYPTO_PAIRS, OTC_PAIRS).find((p) => p.sym === sym) || { sym, digits: 4, pip: 0.01, base: 100 };
function weekendClosed() {
    const d = new Date(), day = d.getUTCDay(), hour = d.getUTCHours();
    return day === 6 || (day === 0 && hour < 22) || (day === 5 && hour >= 22);
}
const saveHistory = () => write(HISTORY_KEY, state.history);
const saveTrade = () => write(TRADE_KEY, state.trade);

function applyTf(m) {
    tfMin = [1, 2, 3, 5, 10].includes(m) ? m : 3;
    CANDLE_SEC = tfMin * 60;
    GATE_SEC = tfMin >= 5 ? 20 : 10;
    write(TF_KEY, tfMin);
    document.querySelectorAll("[data-tf]").forEach((b) => b.className = `btn ${Number(b.dataset.tf) === tfMin ? "btn-cyan" : "btn-ghost"}`);
    $("wsGateStatus").previousElementSibling.textContent = `${GATE_SEC}S GATE`;
}
function setTf(m) {
    applyTf(m);
    state.currentRound = 0;
    state.trade = null;
    saveTrade();
    if (state.pair && state.activeView === "viewPair") openPairWorkspace(state.pair, state.category);
}

function closeMenu() {
    $("threeDotMenu").classList.remove("is-open");
    $("menuToggleBtn").setAttribute("aria-expanded", "false");
}
function switchView(viewId) {
    state.activeView = viewId;
    document.querySelectorAll(".view-section").forEach((el) => el.classList.toggle("is-active", el.id === viewId));
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.view === viewId));
    closeMenu();
    if (viewId === "viewDashboard") renderDashboard();
    if (viewId === "viewConnections") renderConnections();
}
function renderActiveCounters() {
    const text = `ACTIVE: ${state.history.filter((h) => h.result === "OPEN").length}`;
    ["headerActiveTrades", "homeForexActive", "homeCryptoActive"].forEach((id) => $(id).textContent = text);
}
function renderPairGrids() {
    const card = (p, cat) => `
        <button type="button" class="pair-card is-${cat.toLowerCase()}" data-sym="${p.sym}" data-cat="${cat}">
            <div class="pair-sym tabular">${p.sym}</div>
            <div class="pair-price tabular">--</div>
            <div class="pair-foot"><span class="pair-tag">${p.tag}</span>
            <span class="pair-chg">--</span></div>
        </button>`;
    $("forexPairGrid").innerHTML = FOREX_PAIRS.map((p) => card(p, "FOREX")).join("");
    $("cryptoPairGrid").innerHTML = CRYPTO_PAIRS.map((p) => card(p, "CRYPTO")).join("");
    $("otcPairGrid").innerHTML = OTC_PAIRS.map((p) => card(p, "OTC")).join("");
    document.querySelectorAll(".pair-card").forEach((c) => c.addEventListener("click", () => openPairWorkspace(c.dataset.sym, c.dataset.cat)));
}

async function loadTickers() {
    try {
        const symbols = encodeURIComponent(JSON.stringify(CRYPTO_PAIRS.map((p) => p.sym)));
        const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${symbols}`);
        if (!res.ok) return;
        for (const t of await res.json()) {
            const card = document.querySelector(`.pair-card[data-sym="${t.symbol}"]`);
            if (!card) continue;
            const chg = Number(t.priceChangePercent), dir = chg >= 0 ? "up" : "down";
            card.classList.remove("up", "down");
            card.classList.add(dir);
            card.querySelector(".pair-price").textContent = Number(t.lastPrice).toFixed(meta(t.symbol).digits);
            const el = card.querySelector(".pair-chg");
            el.textContent = `${chg >= 0 ? "▲ +" : "▼ "}${chg.toFixed(2)}%`;
            el.className = `pair-chg ${dir}`;
        }
    } catch (_e) {}
}

async function openPairWorkspace(sym, category) {
    cleanupWebSocket();
    state.pair = sym;
    state.category = category;
    state.candles = [];
    state.sourceLabel = "--";
    state.lastAnalysis = null;
    $("wsSymbol").textContent = sym;
    $("wsCategory").textContent = category;
    $("wsChartTitle").textContent = `${sym} · ${tfMin}M`;
    ["wsOpenPrice", "wsCurrentPrice", "wsDeltaPrice"].forEach((id) => $(id).textContent = "--");
    $("candleCanvas").getContext("2d").clearRect(0, 0, 760, 580);
    showChart();
    switchView("viewPair");
    if (category === "CRYPTO") await loadCryptoFeed(sym);
    else if (category !== "CRYPTO") await loadOtcFeed(sym);
    else await loadBackendCandles(sym, category);
}
function showChart() {
    $("focusSignalStage").classList.add("is-hidden");
    $("chartStage").classList.remove("is-hidden");
    drawCandles();
}
function cleanupWebSocket() {
    clearTimeout(state.wsReconnectTimer);
    clearTimeout(state.otcTimer);
    state.feedRun = (state.feedRun || 0) + 1;
    if (state.ws) {
        state.ws.onclose = state.ws.onmessage = null;
        state.ws.close();
        state.ws = null;
    }
}

function mergeCandle(list, c) {
    const time = Math.floor(c.time / (CANDLE_SEC * 1000)) * CANDLE_SEC * 1000;
    const last = list[list.length - 1];
    if (last && last.time === time) {
        last.high = Math.max(last.high, c.high);
        last.low = Math.min(last.low, c.low);
        last.close = c.close;
    } else if (!last || time > last.time) {
        list.push({ ...c, time });
        if (list.length > 140) list.shift();
    }
    return list;
}
const baseTf = () => tfMin === 2 ? "1m" : tfMin === 10 ? "5m" : `${tfMin}m`;

async function loadCryptoFeed(sym) {
    const tf = tfMin;
    $("wsFeedBadge").textContent = "BACKFILL";
    $("wsFeedBadge").className = "feed-live";
    try {
        const res = await fetch(`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${baseTf()}&limit=180`, { cache: "no-store" });
        if (!res.ok) throw new Error("HTTP");
        const rows = await res.json();
        if (tf !== tfMin || sym !== state.pair) return;
        state.candles = rows.map((r) => ({ time: Number(r[0]), open: Number(r[1]), high: Number(r[2]), low: Number(r[3]), close: Number(r[4]) })).reduce(mergeCandle, []);
        state.sourceLabel = "Binance WS";
        updatePriceHeader();
        drawCandles();
        connectBinanceWs(sym);
    } catch (_e) {
        if (tf === tfMin && sym === state.pair) await loadBackendCandles(sym, "CRYPTO");
    }
}
function applyTick(sym, c) {
    const prev = state.candles.length ? state.candles[state.candles.length - 1].close : c.close;
    mergeCandle(state.candles, c);
    const t = state.trade;
    if (t && t.pair === sym) {
        const bar = state.candles[state.candles.length - 1];
        t.lastPrice = c.close;
        if (bar.time === t.targetBucketMs) t.entryOpen = bar.open;
        saveTrade();
    }
    triggerPulse(c.close >= prev ? "bull" : "bear");
    updatePriceHeader();
    drawCandles();
    updateTradePressure();
    }
function connectBinanceWs(sym) {
    cleanupWebSocket();
    const badge = $("wsFeedBadge");
    const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${sym.toLowerCase()}@kline_${baseTf()}`);
    state.ws = ws;
    ws.onopen = () => { badge.textContent = "LIVE WS"; badge.className = "feed-live"; };
    ws.onmessage = (ev) => {
        const k = JSON.parse(ev.data).k;
        if (!k) return;
        const c = { time: Number(k.t), open: Number(k.o), high: Number(k.h), low: Number(k.l), close: Number(k.c) };
        applyTick(sym, c);
    };
    ws.onclose = () => {
        if (state.pair !== sym) return;
        badge.textContent = "RECONNECT";
        state.wsReconnectTimer = setTimeout(() => connectBinanceWs(sym), 3000);
    };
}
async function loadBackendCandles(sym, cat) {
    const tf = tfMin, badge = $("wsFeedBadge");
    let list = [];
    try {
        const res = await fetch(`/api/candles?pair=${sym}&cat=${cat}`, { cache: "no-store" });
        list = (await res.json()).candles || [];
    } catch (_e) {}
    if (tf !== tfMin || sym !== state.pair) return;
    state.candles = list;
    state.sourceLabel = "Simulated";
    badge.textContent = cat === "FOREX" && weekendClosed() ? "OFF DAY" : "SIMULATED";
    badge.className = "feed-offday";
    updatePriceHeader();
    drawCandles();
}

async function fetchOtc(sym) {
    const res = await fetch(`/api/candles?pair=${sym}&cat=OTC`, { cache: "no-store" });
    return res.json();
}
const toTf = (rows) => rows.map((c) => ({ ...c })).reduce(mergeCandle, []);
async function loadOtcFeed(sym) {
    const run = state.feedRun, tf = tfMin, badge = $("wsFeedBadge");
    let data = { candles: [], error: "SERVER ERROR" };
    try { data = await fetchOtc(sym); } catch (_e) {}
    if (run !== state.feedRun || sym !== state.pair || tf !== tfMin) return;
    const list = toTf(data.candles);
    if (list.length) {
        state.candles = list;
        state.sourceLabel = "OTC API";
        state.otcAt = Date.now();
        applyTick(sym, { ...list[list.length - 1] });
        const late = Math.floor((Date.now() - list[list.length - 1].time) / 60000);
        badge.textContent = late >= 2 ? `DELAYED ${late} MIN` : "LIVE";
        badge.className = late >= 2 ? "feed-offday" : "feed-live";
    } else {
        badge.textContent = data.error || "NO OTC DATA";
        badge.className = "feed-offday";
    }
    state.otcTimer = setTimeout(() => loadOtcFeed(sym), 2000);
}

/* ---------- Auto scan ---------- */
function quickAnalyze(list) {
    const c = list.slice(-60).map((x) => x.close);
    const ema = (n) => c.reduce((e, v) => e + (v - e) * 2 / (n + 1), c[0]);
    let up = 0, down = 0;
    c.slice(-15).forEach((v, i, a) => { if (i) v > a[i - 1] ? up += v - a[i - 1] : down += a[i - 1] - v; });
    const rsi = up + down ? 100 * up / (up + down) : 50;
    const fast = ema(9), slow = ema(21), price = c[c.length - 1];
    const range = list.slice(-14).reduce((s, x) => s + x.high - x.low, 0) / 14 || 1;
    let signal = "HOLD", why = "পরিষ্কার দিক নেই, অপেক্ষা করুন";
    if (fast > slow && price > fast && rsi > 50 && rsi < 70) { signal = "BUY"; why = "দাম উপরের দিকে, ক্রেতাদের জোর বেশি"; }
    else if (fast < slow && price < fast && rsi < 50 && rsi > 30) { signal = "SELL"; why = "দাম নিচের দিকে, বিক্রেতাদের জোর বেশি"; }
    else if (rsi >= 70) why = "দাম অনেক উঠে গেছে, এখন কেনা ঝুঁকির";
    else if (rsi <= 30) why = "দাম অনেক পড়ে গেছে, এখন বেচা ঝুঁকির";
    return { signal, why, rsi: Math.round(rsi), score: signal === "HOLD" ? 0 : Math.abs(fast - slow) / range };
}
async function scanCandles(sym, cat) {
    if (cat !== "CRYPTO") return toTf((await fetchOtc(sym)).candles);
    const res = await fetch(`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${baseTf()}&limit=180`, { cache: "no-store" });
    return res.ok ? toTf((await res.json()).map((r) => ({ time: +r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4] }))) : [];
}
async function autoScan(cat, btn) {
    if (btn.disabled) return;
    const box = $(`${cat.toLowerCase()}Scan`), label = btn.textContent, tf = tfMin;
    const pairList = cat === "OTC" ? OTC_PAIRS : cat === "FOREX" ? FOREX_PAIRS : CRYPTO_PAIRS, found = [];
    btn.disabled = true;
    const paint = (note) => {
        box.innerHTML = `<p class="scan-note">${note}</p>` + found.map((f) => `
            <button type="button" class="scan-row" data-sym="${f.sym}">
            <strong>${f.sym}</strong><b class="${f.signal === "BUY" ? "bull" : f.signal === "SELL" ? "bear" : "cyan"}">${f.signal}</b>
            <span>${f.why} (RSI ${f.rsi})</span>${f.ai ? `<span>${f.ai}</span>` : ""}</button>`).join("");
        box.querySelectorAll("[data-sym]").forEach((b) => b.addEventListener("click", () => openPairWorkspace(b.dataset.sym, cat)));
    };
    try {
        for (const [i, p] of pairList.entries()) {
            btn.textContent = `${p.sym} দেখা হচ্ছে (${i + 1}/${pairList.length})`;
            try {
                const list = await scanCandles(p.sym, cat);
                const fresh = list.length >= 30 && Date.now() - list[list.length - 1].time < tf * 120000;
                if (fresh) found.push({ sym: p.sym, candles: list.slice(-30), ...quickAnalyze(list) });
            } catch (_e) {}
            if (tf !== tfMin) return;
            found.sort((a, b) => b.score - a.score);
            paint("স্ক্যান চলছে…");
        }
        const top = found.filter((f) => f.signal !== "HOLD").slice(0, 3);
        for (const f of top) {
            btn.textContent = `AI যাচাই করছে: ${f.sym}`;
            let ai = null;
            try {
                const res = await fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pair: f.sym, tf, candles: f.candles, scan: true }) });
                if (res.ok) ai = await res.json();
            } catch (_e) {}
            const online = ai?.council?.filter((m) => m.status === "ONLINE").length || 0;
            if (online < 3) f.ai = "AI যাচাই হয়নি (কমপক্ষে ৩টি AI অনলাইন লাগে)";
            else if (ai.signal === f.signal) f.ai = `AI-ও একমত: ${ai.signal} ${ai.confidence}%`;
            else { f.ai = `AI একমত নয় (${ai.signal}), তাই HOLD`; f.signal = "HOLD"; }
            paint("স্ক্যান চলছে…");
        }
        paint(found.length ? `${tf}M স্ক্যান শেষ (${found.length}টি মার্কেট)। এটি এই মুহূর্তের হিসাব, নিশ্চয়তা নয়।` : "কোনো লাইভ ডাটা পাওয়া যায়নি। OTC ফ্রি প্ল্যানে ডাটা ১৫ মিনিট পুরনো, তাই সিগন্যাল দেওয়া হয় না। ইন্টারনেট, API key বা দৈনিক সীমাও দেখুন।");
    } finally {
        btn.disabled = false;
        btn.textContent = label;
    }
}

function triggerPulse(dir) {
    const dot = $("headerPulseDot"), header = $("topHeader");
    header.style.setProperty("--ecg-speed", "0.9s");
    dot.classList.remove("tick-bull", "tick-bear");
    dot.classList.add(`tick-${dir}`);
    setTimeout(() => {
        header.style.setProperty("--ecg-speed", "1.8s");
        dot.classList.remove("tick-bull", "tick-bear");
    }, 600);
}
function updatePriceHeader() {
    const last = state.candles[state.candles.length - 1];
    if (!last) return;
    const d = meta(state.pair).digits, diff = last.close - last.open;
    const sign = diff >= 0 ? "+" : "", cls = `price-val tabular ${diff >= 0 ? "bull" : "bear"}`;
    $("wsOpenPrice").textContent = last.open.toFixed(d);
    $("wsCurrentPrice").textContent = last.close.toFixed(d);
    $("wsDeltaPrice").textContent = `${sign}${diff.toFixed(d)} (${sign}${(diff / last.open * 100).toFixed(2)}%)`;
    $("wsCurrentPrice").className = $("wsDeltaPrice").className = cls;
}
function drawCandles() {
    const canvas = $("candleCanvas");
    if (!state.candles.length) return;
    const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
    ctx.fillStyle = "#040a16";
    ctx.fillRect(0, 0, w, h);
    const slice = state.candles.slice(-38);
    const maxP = Math.max(...slice.map((c) => c.high)), minP = Math.min(...slice.map((c) => c.low));
    const pad = (maxP - minP) * 0.1 || maxP * 0.001;
    const bot = minP - pad, range = maxP + pad - bot;
    const toY = (p) => h - 36 - ((p - bot) / range) * (h - 72);
    const slot = (w - 28) / slice.length, body = Math.max(5, slot * 0.62);
    slice.forEach((c, i) => {
        const x = 14 + i * slot + slot / 2;
        ctx.strokeStyle = ctx.fillStyle = c.close >= c.open ? "#00ff9d" : "#ff2e63";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, toY(c.high));
        ctx.lineTo(x, toY(c.low));
        ctx.stroke();
        const y1 = toY(c.open), y2 = toY(c.close);
        ctx.fillRect(x - body / 2, Math.min(y1, y2), body, Math.max(3, Math.abs(y2 - y1)));
    });
}

function runLaserScan() {
    return new Promise((resolve) => {
        const scanner = $("laserScanner"), t0 = performance.now();
        scanner.classList.add("is-active");
        function step(now) {
            const p = Math.max(0, Math.min(1, (now - t0) / 1200)), pct = Math.round(p * 100);
            scanner.style.setProperty("--scan-y", `${pct}%`);
            scanner.style.setProperty("--scan-x", `${pct}%`);
            $("laserHudText").textContent = `SCANNING ${pct}%`;
            $("laserHudFill").style.width = `${pct}%`;
            if (p < 1) return requestAnimationFrame(step);
            scanner.classList.remove("is-active");
            resolve();
        }
        requestAnimationFrame(step);
    });
}
function analyze(open, price) {
    const list = state.candles.slice(-30);
    const avg = list.reduce((s, c) => s + c.close, 0) / list.length;
    const m = (price - avg) + (price - open), x = Math.abs(m) / open;
    return {
        signal: x < 0.0001 ? "HOLD" : m > 0 ? "BUY" : "SELL",
        confidence: x >= 0.0018 ? Math.min(77, 70 + Math.floor(x * 1000)) : 64 + Math.min(3, Math.floor(x * 2000)),
        support: Math.min(...list.map((c) => c.low)),
        resistance: Math.max(...list.map((c) => c.high))
    };
}
function showCard() {
    renderCouncil();
    renderFocusCard();
    $("chartStage").classList.add("is-hidden");
    $("focusSignalStage").classList.remove("is-hidden");
}
function restoreRow(row) {
    state.trade = { ...row.trade, stage: Date.now() >= row.targetBucketMs ? "ACTIVE" : "ARMED" };
    state.lastAnalysis = row.analysis;
    saveTrade();
}

async function handleAnalyzeClick() {
    if (!state.pair || state.isScanning) return;
    const sync = candleSync(), pair = state.pair, tf = tfMin;
    const locked = state.history.find((h) => h.result === "OPEN" && h.pair === pair && h.tf === tf && Date.now() < h.targetBucketMs + tf * 60000);
    if (locked) { restoreRow(locked); showCard(); return; }

    const last = state.candles[state.candles.length - 1];
    const connected = (state.sourceLabel === "Binance WS" && state.ws && state.ws.readyState === 1)
        || (state.sourceLabel === "OTC API" && Date.now() - state.otcAt < 8000);
    const live = Boolean(connected
        && state.candles.length >= 12 && last.time === sync.roundIndex * tf * 60000);
    const snapshot = live ? analyze(last.open, last.close) : null;
    const price = live ? last.close : null;

    state.isScanning = true;
    showChart();
    const ai = live && sync.gateOpen
        ? fetch("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pair, tf, candles: state.candles.slice(-30) }) })
            .then((r) => r.ok ? r.json() : null).catch(() => null)
        : Promise.resolve(null);
    const [, answer] = await Promise.all([runLaserScan(), ai]);
    state.isScanning = false;
    if (pair !== state.pair || tf !== tfMin) return;

    let res = answer ? { support: snapshot.support, resistance: snapshot.resistance, ...answer } : { ...snapshot, signal: "HOLD", confidence: 0, reason: "AI SERVER ERROR" };
    if (!live) res = { signal: "HOLD", confidence: 0, reason: "NO REAL MARKET DATA" };
    else if (!sync.gateOpen) res = { ...snapshot, signal: "HOLD", reason: `GATE LOCKED · WAIT <= ${GATE_SEC}S` };
    state.lastAnalysis = res;
    state.trade = null;

    if (res.signal !== "HOLD") {
        const targetRound = sync.roundIndex + 1, targetBucketMs = targetRound * tf * 60000;
        state.trade = { pair, direction: res.signal, confidence: res.confidence, targetRound, targetBucketMs, stage: "ARMED", entryOpen: null, lastPrice: price };
        state.history.unshift({
            id: `${pair}_${tf}_${targetBucketMs}`, dateKey: dateKey(),
            time: new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit" }),
            pair, category: state.category, tf, targetRound, targetBucketMs,
            signal: res.signal, confidence: res.confidence, open: null, close: null, result: "OPEN",
            trade: { ...state.trade }, analysis: res
        });
        saveHistory();
        renderActiveCounters();
    }
    saveTrade();
    showCard();
}

function renderFocusCard() {
    const d = meta(state.pair).digits, a = state.lastAnalysis || {}, sync = candleSync();
    const last = state.candles[state.candles.length - 1];
    const t = state.trade && state.trade.pair === state.pair ? state.trade : null;
    const dir = t ? t.direction : (a.signal || "HOLD");
    const fmt = (v) => v == null ? "--" : Number(v).toFixed(d);

    $("verdictBadge").textContent = dir;
    $("verdictBadge").className = `verdict-badge verdict-${dir.toLowerCase()}`;
    const conf = t ? t.confidence : a.confidence;
    $("verdictConfidence").textContent = conf ? `${conf}%` : "--";
    $("verdictConfidence").className = `conf-value tabular ${dir === "SELL" ? "bear" : dir === "BUY" ? "bull" : ""}`;
    $("vOpenLabel").textContent = t && t.stage === "ACTIVE" ? "ENTRY OPEN" : "OPEN";
    $("vOpenPrice").textContent = fmt(t && t.entryOpen != null ? t.entryOpen : last?.open);
    $("vCurrentPrice").textContent = fmt(last?.close);
    $("vSupport").textContent = fmt(a.support);
    $("vResistance").textContent = fmt(a.resistance);

    let note = a.reason || (sync.gateOpen ? "GATE OPEN · READY" : "GATE LOCKED");
    if (t && t.stage === "ARMED") note = `ARMED FOR ROUND #${t.targetRound} (STARTS AT NEXT CANDLE CLOSE)`;
    if (t && t.stage === "ACTIVE") note = `ACTIVE IN ${tfMin}M CANDLE · SETTLES AT CLOSE`;
    $("verdictScheduleNote").textContent = note;
}
function renderCouncil() {
    const list = state.lastAnalysis?.council || [];
    const esc = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const count = (d) => list.filter((m) => m.direction === d).length;
    $("voteTally").innerHTML = list.length ? `<span class="t-buy">BUY ${count("BUY")}</span><span class="t-sell">SELL ${count("SELL")}</span><span class="t-hold">HOLD ${count("HOLD")}</span>` : "";
    $("councilStripGrid").innerHTML = MODELS.map((n) => {
        const m = list.find((x) => x.name === n) || { direction: "--", accuracy: "--" };
        const first = m.first || m.direction;
        return `<div class="council-card v-${m.direction}"><div class="council-name">${n}</div>
        <div class="council-dir ${m.direction}">${first !== m.direction ? `${first} → ` : ""}${m.direction}</div>
        <div class="council-acc tabular">${m.accuracy}%</div>
        <div class="council-why">${esc(m.reason || m.status || "")}</div></div>`;
    }).join("");
}
async function renderConnections(test) {
    const run = test === true;
    if (run) $("retestCouncilBtn").textContent = "Testing...";
    let list = [];
    try { list = (await (await fetch(`/api/council/status${run ? "?test=1" : ""}`, { cache: "no-store" })).json()).models; } catch (_e) {}
    $("retestCouncilBtn").textContent = "Test Connections";
    const tone = (s) => s === "ONLINE" ? "ok" : s.startsWith("ERROR") || s === "NO KEY" || s === "SERVER ERROR" ? "bad" : "wait";
    $("connectionsGrid").innerHTML = `<div class="conn-total">${list.filter((m) => m.status === "ONLINE").length} / 5 AI ONLINE</div>` + MODELS.map((n) => {
        const m = list.find((x) => x.name === n) || { status: "SERVER ERROR", latencyMs: 0 };
        return `<div class="connection-card ${tone(m.status)}"><div class="connection-top">
        <span class="connection-name">${n}</span><span class="connection-badge">${m.status}</span></div>
        <div class="connection-metrics tabular"><div><span>LATENCY</span><strong class="cyan">${m.latencyMs || "--"} ms</strong></div></div></div>`;
    }).join("");
}

function updateTradePressure() {
    const t = state.trade;
    if (!t || t.stage !== "ACTIVE" || t.entryOpen == null) return;
    const diff = t.lastPrice - t.entryOpen;
    if (diff === 0) { state.profitPressure = state.lossPressure = 0.5; return; }
    if (t.direction === "BUY" ? diff > 0 : diff < 0) {
        state.profitPressure = Math.min(0.84, state.profitPressure + 0.015);
        state.lossPressure = 1 - state.profitPressure;
    } else {
        state.lossPressure = Math.min(0.84, state.lossPressure + 0.015);
        state.profitPressure = 1 - state.lossPressure;
    }
}
function showOutcome(isWin) {
    $("outcomeProfitOverlay").classList.add("is-hidden");
    $("outcomeLossOverlay").classList.add("is-hidden");
    const el = $(isWin ? "outcomeProfitOverlay" : "outcomeLossOverlay");
    el.classList.remove("is-hidden");
    setTimeout(() => el.classList.add("is-hidden"), 2000);
}
async function settle() {
    if (settling) return;
    settling = true;
    for (const row of [...state.history]) {
        const end = row.targetBucketMs + row.tf * 60000;
        if (row.result !== "OPEN" || Date.now() < end + 3000) continue;
        try {
            let k;
            if (row.category !== "CRYPTO") {
                const all = (await fetchOtc(row.pair)).candles;
                if (!all.length || all[all.length - 1].time < end) continue;
                k = all.filter((c) => c.time >= row.targetBucketMs && c.time < end).map((c) => [c.time, c.open, c.high, c.low, c.close]);
            } else {
                const res = await fetch(`https://api.binance.com/api/v3/klines?symbol=${row.pair}&interval=1m&startTime=${row.targetBucketMs}&endTime=${end - 1}&limit=10`);
                k = res.ok ? await res.json() : [];
            }
            if (!k.length) continue;
            row.open = Number(k[0][1]);
            row.close = Number(k[k.length - 1][4]);
            const win = row.signal === "BUY" ? row.close > row.open : row.close < row.open;
            row.result = win ? "PROFIT" : "LOSS";
            saveHistory();
            renderActiveCounters();
            if (state.activeView === "viewDashboard") renderDashboard();
            if (row.pair === state.pair && row.tf === tfMin) showOutcome(win);
        } catch (_e) {}
    }
    settling = false;
}
function onRound(round) {
    const t = state.trade;
    if (t && round === t.targetRound) t.stage = "ACTIVE";
    else if (t && round > t.targetRound) state.trade = null;
    saveTrade();
    state.profitPressure = state.lossPressure = 0.5;
    state.currentRound = round;
}

function setRing(el, len, total, offset) {
    el.setAttribute("stroke-dasharray", `${len} ${total}`);
    el.setAttribute("stroke-dashoffset", `${offset}`);
}
function updateRings(sync) {
    const C = (r) => 2 * Math.PI * r, ratio = sync.remainingSec / CANDLE_SEC;
    const p = state.profitPressure, l = state.lossPressure, t = state.trade;
    setRing($("ringProfitArc"), C(142) * p, C(142), 0);
    setRing($("ringLossArc"), C(142) * l, C(142), -C(142) * p);
    setRing($("ringCountdownArc"), C(110), C(110), C(110) * (1 - ratio));
    const ang = (1 - ratio) * 2 * Math.PI - Math.PI / 2;
    $("ringHeadDot").setAttribute("cx", (160 + 110 * Math.cos(ang)).toFixed(2));
    $("ringHeadDot").setAttribute("cy", (160 + 110 * Math.sin(ang)).toFixed(2));
    $("ringRoundLabel").textContent = `ROUND #${sync.roundIndex}`;
    $("ringTimerLabel").textContent = mmssText(sync.remainingSec);
    $("ringSplitLabel").innerHTML = `<span class="bull">${Math.round(p * 100)}%</span> / <span class="bear">${100 - Math.round(p * 100)}%</span>`;
    $("ringPhaseLabel").textContent = t ? t.stage : `LIVE ${tfMin}M`;

    $("globalPositionBar").classList.toggle("is-hidden", !t);
    if (!t) return;
    $("gpPair").textContent = t.pair;
    $("gpDirection").textContent = t.direction;
    $("gpDirection").className = `gp-dir tabular ${t.direction}`;
    $("gpSub").textContent = `GLOBAL POSITION · ROUND #${t.targetRound}`;
    $("gpTimer").textContent = mmssText(sync.remainingSec);
    let text = "ARMED", cls = "";
    if (t.stage === "ACTIVE") {
        const diff = t.entryOpen == null ? 0 : t.lastPrice - t.entryOpen;
        const win = t.direction === "BUY" ? diff > 0 : diff < 0;
        text = diff === 0 ? "FLAT" : win ? "PROFIT" : "LOSS";
        cls = diff === 0 ? "" : text.toLowerCase();
    }
    $("gpStatus").textContent = text;
    $("gpStatus").className = `gp-status tabular ${cls}`;
    setRing($("miniRingProfit"), C(23) * p, C(23), 0);
    setRing($("miniRingLoss"), C(23) * l, C(23), -C(23) * p);
    setRing($("miniRingTimer"), C(15), C(15), C(15) * (1 - ratio));
}

function renderDashboard() {
    const rows = state.history;
    const wins = rows.filter((r) => r.result === "PROFIT").length;
    const losses = rows.filter((r) => r.result === "LOSS").length;
    $("kpiTotalSignals").textContent = rows.length;
    $("kpiWins").textContent = wins;
    $("kpiLosses").textContent = losses;
    $("kpiWinRate").textContent = `${wins + losses ? (wins / (wins + losses) * 100).toFixed(1) : "0.0"}%`;
    const body = $("signalHistoryBody");
    if (!rows.length) {
        body.innerHTML = '<tr><td colspan="8" class="empty-cell">No signals recorded yet today.</td></tr>';
        return;
    }
    const price = (r, v) => v == null ? "-" : Number(v).toFixed(meta(r.pair).digits);
    body.innerHTML = rows.map((r, i) => `
        <tr><td class="tabular">${r.time}</td><td class="tabular">${r.pair} · ${r.tf}M</td>
        <td class="tabular ${r.signal === "BUY" ? "bull" : "bear"}">${r.signal}</td>
        <td class="tabular">${r.confidence}%</td><td class="tabular">${price(r, r.open)}</td><td class="tabular">${price(r, r.close)}</td>
        <td class="tabular ${r.result === "PROFIT" ? "bull" : r.result === "LOSS" ? "bear" : "cyan"}">${r.result}</td>
        <td><button type="button" class="btn btn-cyan" data-idx="${i}" style="padding:4px 8px;font-size:0.68rem;">VIEW RING</button></td></tr>`).join("");
    body.querySelectorAll("[data-idx]").forEach((btn) => btn.addEventListener("click", () => viewRow(state.history[Number(btn.dataset.idx)])));
}
async function viewRow(row) {
    if (!row) return;
    applyTf(row.tf);
    state.currentRound = 0;
    state.trade = null;
    await openPairWorkspace(row.pair, row.category);
    if (row.result === "OPEN") restoreRow(row);
    else state.lastAnalysis = row.analysis;
    showCard();
    if (row.result !== "OPEN") showOutcome(row.result === "PROFIT");
}

function tick() {
    $("dhakaClock").textContent = clockText(new Date());
    const sync = candleSync();
    if (!state.currentRound) state.currentRound = sync.roundIndex;
    else if (sync.roundIndex > state.currentRound) onRound(sync.roundIndex);
    $("runningCandleCountdown").textContent = `${tfMin}M UTC SYNC · RUNNING ${tfMin}M CANDLE TIME LEFT: ${mmssText(sync.remainingSec)}`;
    $("bigClock").textContent = clockText(new Date());
    $("bigCountdown").textContent = `${tfMin}M CANDLE  ${mmssText(sync.remainingSec)}`;
    $("bigCountdown").style.color = sync.gateOpen ? "var(--bull)" : "var(--cyan)";
    $("globalPositionBar").style.top = `${$("topHeader").offsetHeight}px`;
    $("globalRoundPill").textContent = `ROUND #${sync.roundIndex}`;
    const word = sync.gateOpen ? "OPEN" : "LOCKED";
    $("globalGateBadge").textContent = `${GATE_SEC}S GATE: ${word}`;
    $("globalGateBadge").className = sync.gateOpen ? "gate-open" : "gate-locked";
    $("wsGateStatus").textContent = word;
    $("wsGateStatus").className = `price-val ${sync.gateOpen ? "bull" : "cyan"} tabular`;
    const closed = weekendClosed();
    $("forexSessionBadge").textContent = closed ? "OFF DAY" : `FX ${tfMin}M`;
    $("forexSessionBadge").className = `market-status-pill ${closed ? "status-offday" : "status-live"}`;
    updateRings(sync);
}

function bindEvents() {
    const on = (id, fn) => $(id).addEventListener("click", fn);
    document.querySelectorAll(".nav-btn, .three-dot-menu button[data-view]").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
    document.querySelectorAll("[data-tf]").forEach((b) => b.addEventListener("click", () => setTf(Number(b.dataset.tf))));
    on("menuToggleBtn", (e) => {
        e.stopPropagation();
        const open = $("threeDotMenu").classList.toggle("is-open");
        $("menuToggleBtn").setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", closeMenu);
    on("menuRefreshBtn", () => { closeMenu(); if (state.pair) openPairWorkspace(state.pair, state.category); });
    on("menuTestAiBtn", () => switchView("viewConnections"));
    on("autoFindForexBtn", () => autoScan("FOREX", $("autoFindForexBtn")));
    on("autoFindOtcBtn", () => autoScan("OTC", $("autoFindOtcBtn")));
    on("autoFindCryptoBtn", () => autoScan("CRYPTO", $("autoFindCryptoBtn")));
    on("backToMarketsBtn", () => { cleanupWebSocket(); switchView(state.category === "CRYPTO" ? "viewCrypto" : state.category === "OTC" ? "viewOtc" : "viewForex"); });
    on("analyzeBtn", handleAnalyzeClick);
    on("scanAgainBtn", handleAnalyzeClick);
    on("viewChartBtn", showChart);
    on("clearHistoryBtn", () => {
        state.history = [];
        state.trade = null;
        saveHistory();
        saveTrade();
        renderActiveCounters();
        renderDashboard();
    });
    on("gpViewRingBtn", async () => {
        const t = state.trade;
        if (!t) return;
        const row = state.history.find((h) => h.pair === t.pair && h.targetBucketMs === t.targetBucketMs && h.tf === tfMin);
        await viewRow(row);
    });
    on("retestCouncilBtn", () => renderConnections(true));
    loadTickers();
    setInterval(loadTickers, 15000);
}

applyTf(read(TF_KEY, 3));
if (state.trade && Date.now() >= state.trade.targetBucketMs + CANDLE_SEC * 1000) state.trade = null;
renderPairGrids();
renderCouncil();
bindEvents();
renderActiveCounters();
tick();
settle();
setInterval(tick, 250);
setInterval(settle, 3000);
})();
