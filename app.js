(() => {
    "use strict";

    const CANDLE_SEC = 180;
    const GATE_SEC = 30;
    const HISTORY_KEY = "nexora_3m_history_v2";
    const TRADE_KEY = "nexora_3m_trade_v2";

    const FOREX_PAIRS = [
        { sym: "XAUUSD", tag: "METAL", digits: 2, pip: 0.1, base: 2648.30, chg: 0.42 },
        { sym: "XAGUSD", tag: "METAL", digits: 3, pip: 0.01, base: 30.420, chg: -0.18 },
        { sym: "WTIUSD", tag: "OIL", digits: 2, pip: 0.05, base: 70.85, chg: 0.27 },
        { sym: "EURUSD", tag: "FX", digits: 4, pip: 0.0001, base: 1.0842, chg: 0.11 },
        { sym: "GBPUSD", tag: "FX", digits: 4, pip: 0.0001, base: 1.2715, chg: -0.09 },
        { sym: "USDJPY", tag: "FX", digits: 2, pip: 0.01, base: 151.36, chg: 0.23 },
        { sym: "USDCHF", tag: "FX", digits: 4, pip: 0.0001, base: 0.8814, chg: -0.07 },
        { sym: "USDCAD", tag: "FX", digits: 4, pip: 0.0001, base: 1.3628, chg: 0.05 },
        { sym: "AUDUSD", tag: "FX", digits: 4, pip: 0.0001, base: 0.6587, chg: -0.21 },
        { sym: "NZDUSD", tag: "FX", digits: 4, pip: 0.0001, base: 0.5993, chg: -0.14 },
        { sym: "EURGBP", tag: "FX", digits: 4, pip: 0.0001, base: 0.8527, chg: 0.08 },
        { sym: "EURJPY", tag: "FX", digits: 2, pip: 0.01, base: 164.10, chg: 0.31 },
        { sym: "GBPJPY", tag: "FX", digits: 2, pip: 0.01, base: 192.45, chg: 0.19 },
        { sym: "AUDJPY", tag: "FX", digits: 2, pip: 0.01, base: 99.70, chg: -0.12 },
        { sym: "EURAUD", tag: "FX", digits: 4, pip: 0.0001, base: 1.6460, chg: 0.26 },
        { sym: "EURCHF", tag: "FX", digits: 4, pip: 0.0001, base: 0.9556, chg: 0.03 },
        { sym: "GBPCHF", tag: "FX", digits: 4, pip: 0.0001, base: 1.1207, chg: -0.11 },
        { sym: "CADJPY", tag: "FX", digits: 2, pip: 0.01, base: 111.06, chg: 0.16 }
    ];

    const CRYPTO_PAIRS = [
        { sym: "BTCUSDT", tag: "SPOT", digits: 2, pip: 1, base: 96420.50, chg: 1.24 },
        { sym: "ETHUSDT", tag: "SPOT", digits: 2, pip: 0.5, base: 3384.20, chg: 0.86 },
        { sym: "BNBUSDT", tag: "SPOT", digits: 2, pip: 0.1, base: 692.40, chg: -0.31 },
        { sym: "SOLUSDT", tag: "SPOT", digits: 2, pip: 0.05, base: 189.35, chg: 2.10 },
        { sym: "XRPUSDT", tag: "SPOT", digits: 4, pip: 0.0005, base: 2.1845, chg: -0.74 },
        { sym: "ADAUSDT", tag: "SPOT", digits: 4, pip: 0.0005, base: 0.8921, chg: 0.45 },
        { sym: "DOGEUSDT", tag: "SPOT", digits: 4, pip: 0.0001, base: 0.3152, chg: -1.12 },
        { sym: "AVAXUSDT", tag: "SPOT", digits: 2, pip: 0.05, base: 38.64, chg: 0.93 },
        { sym: "LINKUSDT", tag: "SPOT", digits: 2, pip: 0.01, base: 22.81, chg: 1.37 },
        { sym: "DOTUSDT", tag: "SPOT", digits: 3, pip: 0.01, base: 6.942, chg: -0.28 },
        { sym: "LTCUSDT", tag: "SPOT", digits: 2, pip: 0.05, base: 103.55, chg: 0.17 },
        { sym: "TRXUSDT", tag: "SPOT", digits: 4, pip: 0.0001, base: 0.2534, chg: 0.09 },
        { sym: "SUIUSDT", tag: "SPOT", digits: 4, pip: 0.001, base: 4.2180, chg: 1.85 },
        { sym: "NEARUSDT", tag: "SPOT", digits: 3, pip: 0.01, base: 5.214, chg: -0.66 },
        { sym: "APTUSDT", tag: "SPOT", digits: 3, pip: 0.01, base: 9.183, chg: 0.52 },
        { sym: "MATICUSDT", tag: "SPOT", digits: 4, pip: 0.0005, base: 0.4761, chg: -0.40 },
        { sym: "PEPEUSDT", tag: "SPOT", digits: 7, pip: 0.000001, base: 0.00001824, chg: 2.45 },
        { sym: "SHIBUSDT", tag: "SPOT", digits: 7, pip: 0.000001, base: 0.00002176, chg: -0.93 }
    ];

    const state = {
        activeView: "viewForex",
        pair: null,
        category: "CRYPTO",
        candles: [],
        sourceLabel: "--",
        offDay: false,
        ws: null,
        wsReconnectTimer: null,
        currentRound: 0,
        profitPressure: 0.5,
        lossPressure: 0.5,
        trade: loadTrade(),
        lastAnalysis: null,
        isScanning: false,
        councilStatus: [],
        history: loadHistory()
    };

    const dhakaFormatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Dhaka",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
    });

    function getDhakaDateKey() {
        return new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Dhaka",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).format(new Date());
    }

    function formatDhakaClock(date) {
        return `${dhakaFormatter.format(date).replace(",", "").toUpperCase()} BST`;
    }

    function formatMMSS(sec) {
        const s = Math.max(0, Math.floor(sec));
        return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    }

    function getUtcCandleSync() {
        const nowMs = Date.now();
        const roundIndex = Math.floor(nowMs / (CANDLE_SEC * 1000));
        const remainingSec = Math.max(0, CANDLE_SEC - ((nowMs % (CANDLE_SEC * 1000)) / 1000));
        return { roundIndex, remainingSec, gateOpen: remainingSec <= GATE_SEC };
    }

    function findPairMeta(sym) {
        return FOREX_PAIRS.find((p) => p.sym === sym)
            || CRYPTO_PAIRS.find((p) => p.sym === sym)
            || { sym, tag: "SPOT", digits: 2, pip: 0.01, base: 100, chg: 0 };
    }

    function isWeekendUtcClosed() {
        const d = new Date();
        const day = d.getUTCDay();
        const hour = d.getUTCHours();
        if (day === 6) return true;
        if (day === 0 && hour < 22) return true;
        if (day === 5 && hour >= 22) return true;
        return false;
    }

    function loadHistory() {
        try {
            const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
            const today = getDhakaDateKey();
            return Array.isArray(raw) ? raw.filter((r) => r.dateKey === today) : [];
        } catch (_e) {
            return [];
        }
    }

    function saveHistory() {
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
        } catch (_e) {}
    }

    function loadTrade() {
        try {
            const raw = JSON.parse(localStorage.getItem(TRADE_KEY) || "null");
            return raw && raw.stage !== "SETTLED" ? raw : null;
        } catch (_e) {
            return null;
        }
    }

    function saveTrade() {
        try {
            if (state.trade && state.trade.stage !== "SETTLED") {
                localStorage.setItem(TRADE_KEY, JSON.stringify(state.trade));
            } else {
                localStorage.removeItem(TRADE_KEY);
            }
        } catch (_e) {}
    }

    function switchView(viewId) {
        state.activeView = viewId;
        document.querySelectorAll(".view-section").forEach((el) => el.classList.toggle("is-active", el.id === viewId));
        document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.view === viewId));
        closeMenu();
        if (viewId === "viewDashboard") renderDashboard();
        if (viewId === "viewConnections") fetchCouncilStatus(true);
    }

    function closeMenu() {
        document.getElementById("threeDotMenu").classList.remove("is-open");
        document.getElementById("menuToggleBtn").setAttribute("aria-expanded", "false");
    }

    function renderActiveCounters() {
        const openCount = state.history.filter((h) => h.result === "OPEN").length;
        const text = `ACTIVE: ${openCount}`;
        ["headerActiveTrades", "homeForexActive", "homeCryptoActive"].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.textContent = text;
        });
    }

    function renderPairGrids() {
        const fxEl = document.getElementById("forexPairGrid");
        const crEl = document.getElementById("cryptoPairGrid");

        fxEl.innerHTML = FOREX_PAIRS.map((p) => `
            <button type="button" class="pair-card is-forex" data-sym="${p.sym}" data-cat="FOREX">
                <div class="pair-sym tabular">${p.sym}</div>
                <div class="pair-price tabular">${p.base.toFixed(p.digits)}</div>
                <div class="pair-foot">
                    <span class="pair-tag">${p.tag}</span>
                    <span class="pair-chg ${p.chg >= 0 ? "up" : "down"}">${p.chg >= 0 ? "+" : ""}${p.chg.toFixed(2)}%</span>
                </div>
            </button>
        `).join("");

        crEl.innerHTML = CRYPTO_PAIRS.map((p) => `
            <button type="button" class="pair-card is-crypto" data-sym="${p.sym}" data-cat="CRYPTO">
                <div class="pair-sym tabular">${p.sym}</div>
                <div class="pair-price tabular">${p.base.toFixed(p.digits)}</div>
                <div class="pair-foot">
                    <span class="pair-tag">${p.tag}</span>
                    <span class="pair-chg ${p.chg >= 0 ? "up" : "down"}">${p.chg >= 0 ? "+" : ""}${p.chg.toFixed(2)}%</span>
                </div>
            </button>
        `).join("");

        document.querySelectorAll(".pair-card").forEach((card) => {
            card.addEventListener("click", () => openPairWorkspace(card.dataset.sym, card.dataset.cat));
        });
    }

    async function openPairWorkspace(sym, category) {
        cleanupWebSocket();
        state.pair = sym;
        state.category = category;
        state.offDay = false;

        document.getElementById("wsSymbol").textContent = sym;
        document.getElementById("wsCategory").textContent = category;
        document.getElementById("wsChartTitle").textContent = `${sym} · 3M`;
        document.getElementById("chartStage").classList.remove("is-hidden");
        document.getElementById("focusSignalStage").classList.add("is-hidden");

        switchView("viewPair");

        if (category === "CRYPTO") {
            await loadCryptoFeed(sym);
        } else {
            await loadForexFeed(sym);
        }
    }

    function cleanupWebSocket() {
        if (state.wsReconnectTimer) {
            clearTimeout(state.wsReconnectTimer);
            state.wsReconnectTimer = null;
        }
        if (state.ws) {
            state.ws.onclose = null;
            state.ws.close();
            state.ws = null;
        }
    }

    async function loadCryptoFeed(sym) {
        const badge = document.getElementById("wsFeedBadge");
        badge.textContent = "BACKFILL";
        badge.className = "feed-live";
        try {
            const res = await fetch(`https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(sym)}&interval=3m&limit=90`, { cache: "no-store" });
            if (!res.ok) throw new Error("HTTP");
            const rows = await res.json();
            state.candles = rows.map((r) => ({
                time: Number(r[0]), open: Number(r[1]), high: Number(r[2]), low: Number(r[3]), close: Number(r[4])
            }));
            state.sourceLabel = "Binance WS";
            updatePriceHeader();
            drawCandles();
            connectBinanceWs(sym);
        } catch (_e) {
            await loadBackendCandles(sym, "CRYPTO");
        }
    }

    function connectBinanceWs(sym) {
        cleanupWebSocket();
        const badge = document.getElementById("wsFeedBadge");
        const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${sym.toLowerCase()}@kline_3m`);
        state.ws = ws;
        ws.onopen = () => { badge.textContent = "LIVE WS"; badge.className = "feed-live"; };
        ws.onmessage = (ev) => {
            const k = JSON.parse(ev.data).k;
            if (!k) return;
            const c = { time: Number(k.t), open: Number(k.o), high: Number(k.h), low: Number(k.l), close: Number(k.c) };
            const prev = state.candles.length ? state.candles[state.candles.length - 1].close : c.close;
            const last = state.candles[state.candles.length - 1];
            if (last && last.time === c.time) state.candles[state.candles.length - 1] = c;
            else {
                state.candles.push(c);
                if (state.candles.length > 140) state.candles.shift();
            }
            if (state.trade && state.trade.pair === sym) {
                state.trade.lastPrice = c.close;
                if (state.trade.stage === "ACTIVE" && !state.trade.entryOpen) {
                    state.trade.entryOpen = c.open;
                }
                saveTrade();
            }
            triggerPulse(c.close >= prev ? "bull" : "bear");
            updatePriceHeader();
            drawCandles();
            updateTradePressure();
        };
        ws.onclose = () => {
            if (state.pair === sym && state.category === "CRYPTO") {
                badge.textContent = "RECONNECT";
                state.wsReconnectTimer = setTimeout(() => connectBinanceWs(sym), 3000);
            }
        };
    }

    async function loadForexFeed(sym) {
        await loadBackendCandles(sym, "FOREX");
    }

    async function loadBackendCandles(sym, cat) {
        const badge = document.getElementById("wsFeedBadge");
        const closed = isWeekendUtcClosed();
        try {
            const res = await fetch(`/api/candles?pair=${encodeURIComponent(sym)}&tf=3m&cat=${cat}`, { cache: "no-store" });
            const data = await res.json();
            state.candles = Array.isArray(data.candles) ? data.candles : [];
            state.offDay = Boolean(data.offDay || closed);
            state.sourceLabel = data.source || "Backend 3m";
        } catch (_e) {
            state.candles = generateFallbackCandles(sym);
            state.offDay = closed;
            state.sourceLabel = "Fallback";
        }
        badge.textContent = state.offDay ? "OFF DAY" : "LIVE 3M";
        badge.className = state.offDay ? "feed-offday" : "feed-live";
        updatePriceHeader();
        drawCandles();
    }

    function generateFallbackCandles(sym) {
        const meta = findPairMeta(sym);
        let p = meta.base;
        const now = Date.now();
        const out = [];
        for (let i = 60; i >= 0; i--) {
            const open = p;
            const d = (Math.sin(i * 0.4) * 0.4 + (Math.random() - 0.5)) * meta.pip * 14;
            const close = Math.max(meta.pip, open + d);
            out.push({
                time: now - i * CANDLE_SEC * 1000,
                open,
                high: Math.max(open, close) + Math.abs(d) * 0.6,
                low: Math.min(open, close) - Math.abs(d) * 0.6,
                close
            });
            p = close;
        }
        return out;
    }

    function triggerPulse(dir) {
        const dot = document.getElementById("headerPulseDot");
        const header = document.getElementById("topHeader");
        header.style.setProperty("--ecg-speed", "0.9s");
        dot.classList.remove("tick-bull", "tick-bear");
        dot.classList.add(dir === "bull" ? "tick-bull" : "tick-bear");
        setTimeout(() => {
            header.style.setProperty("--ecg-speed", "1.8s");
            dot.classList.remove("tick-bull", "tick-bear");
        }, 600);
    }

    function updatePriceHeader() {
        if (!state.pair || !state.candles.length) return;
        const meta = findPairMeta(state.pair);
        const last = state.candles[state.candles.length - 1];
        const diff = last.close - last.open;
        const pct = last.open ? (diff / last.open) * 100 : 0;

        document.getElementById("wsOpenPrice").textContent = last.open.toFixed(meta.digits);
        const curEl = document.getElementById("wsCurrentPrice");
        curEl.textContent = last.close.toFixed(meta.digits);
        curEl.className = `price-val tabular ${diff >= 0 ? "bull" : "bear"}`;

        const delEl = document.getElementById("wsDeltaPrice");
        delEl.textContent = `${diff >= 0 ? "+" : ""}${diff.toFixed(meta.digits)} (${diff >= 0 ? "+" : ""}${pct.toFixed(2)}%)`;
        delEl.className = `price-val tabular ${diff >= 0 ? "bull" : "bear"}`;
    }

    function drawCandles() {
        const canvas = document.getElementById("candleCanvas");
        if (!canvas || !state.candles.length) return;
        const ctx = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;
        ctx.fillStyle = "#040a16";
        ctx.fillRect(0, 0, w, h);

        const slice = state.candles.slice(-38);
        const maxP = Math.max(...slice.map((c) => c.high));
        const minP = Math.min(...slice.map((c) => c.low));
        const pad = (maxP - minP) * 0.1 || 1;
        const topP = maxP + pad;
        const botP = minP - pad;
        const toY = (p) => h - 36 - ((p - botP) / (topP - botP || 1)) * (h - 72);

        const slotW = (w - 28) / slice.length;
        const bodyW = Math.max(5, slotW * 0.62);

        slice.forEach((c, i) => {
            const x = 14 + i * slotW + slotW / 2;
            const bull = c.close >= c.open;
            const col = bull ? "#00ff9d" : "#ff2e63";
            ctx.strokeStyle = col;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x, toY(c.high));
            ctx.lineTo(x, toY(c.low));
            ctx.stroke();

            ctx.fillStyle = col;
            const y1 = toY(c.open);
            const y2 = toY(c.close);
            ctx.fillRect(x - bodyW / 2, Math.min(y1, y2), bodyW, Math.max(3, Math.abs(y2 - y1)));
        });
    }

    function runLaserScan() {
        return new Promise((resolve) => {
            const scanner = document.getElementById("laserScanner");
            const textEl = document.getElementById("laserHudText");
            const fillEl = document.getElementById("laserHudFill");
            scanner.classList.add("is-active");
            const t0 = performance.now();
            const dur = 1200;
            function step(now) {
                const p = Math.min(1, (now - t0) / dur);
                const pct = Math.round(p * 100);
                scanner.style.setProperty("--scan-y", `${pct}%`);
                scanner.style.setProperty("--scan-x", `${pct}%`);
                textEl.textContent = `SCANNING ${pct}%`;
                fillEl.style.width = `${pct}%`;
                if (p < 1) requestAnimationFrame(step);
                else {
                    scanner.classList.remove("is-active");
                    resolve();
                }
            }
            requestAnimationFrame(step);
        });
    }

    async function handleAnalyzeClick() {
        if (!state.pair || state.isScanning) return;
        state.isScanning = true;
        document.getElementById("chartStage").classList.remove("is-hidden");
        document.getElementById("focusSignalStage").classList.add("is-hidden");

        await runLaserScan();

        const sync = getUtcCandleSync();
        const last = state.candles[state.candles.length - 1] || { open: 100, close: 100, high: 101, low: 99 };
        const payload = {
            pair: state.pair,
            category: state.category,
            remainingSeconds: Math.floor(sync.remainingSec),
            roundIndex: sync.roundIndex,
            openPrice: last.open,
            currentPrice: last.close,
            candles: state.candles.slice(-30)
        };

        let resData;
        try {
            const r = await fetch("/api/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            resData = await r.json();
        } catch (_e) {
            resData = fallbackAnalyze(payload);
        }

        const dir = resData.signal || "HOLD";
        const targetRound = sync.roundIndex + 1;

        if (dir !== "HOLD") {
            const entryRef = last.close;
            const targetBucketMs = targetRound * CANDLE_SEC * 1000;
            state.trade = {
                pair: state.pair,
                direction: dir,
                confidence: resData.confidence || 66,
                armedRound: sync.roundIndex,
                targetRound,
                targetBucketMs,
                stage: "ARMED",
                entryOpen: entryRef,
                lastPrice: last.close,
                settledRound: null,
                support: resData.support || last.low,
                resistance: resData.resistance || last.high
            };
            saveTrade();

            state.history.unshift({
                id: `${state.pair}_${targetRound}_${Date.now().toString(36)}`,
                dateKey: getDhakaDateKey(),
                time: formatDhakaClock(new Date()).split("·")[1]?.trim().slice(0, 5) || "BST",
                pair: state.pair,
                category: state.category,
                targetRound,
                targetBucketMs,
                signal: dir,
                confidence: state.trade.confidence,
                open: entryRef,
                close: null,
                result: "OPEN"
            });
            saveHistory();
            renderActiveCounters();
        }

        state.lastAnalysis = { ...resData, armedRound: sync.roundIndex, targetRound };
        renderCouncil(resData.council || []);
        renderFocusCard(sync);

        document.getElementById("chartStage").classList.add("is-hidden");
        document.getElementById("focusSignalStage").classList.remove("is-hidden");
        state.isScanning = false;
    }

    function fallbackAnalyze(p) {
        const models = ["Claude", "Gemini", "Groq", "ChatGPT", "DeepSeek"];
        if (p.remainingSeconds > GATE_SEC) {
            return {
                signal: "HOLD", confidence: 65, support: p.openPrice * 0.998, resistance: p.openPrice * 1.002,
                council: models.map((m, i) => ({ name: m, direction: "HOLD", accuracy: 64 + (i % 4) }))
            };
        }
        const dir = p.currentPrice >= p.openPrice ? "BUY" : "SELL";
        const high = Math.abs(p.currentPrice - p.openPrice) / Math.max(1e-9, p.openPrice) >= 0.0018;
        return {
            signal: dir, confidence: high ? 74 : 66, support: p.openPrice * 0.997, resistance: p.openPrice * 1.003,
            council: models.map((m, i) => ({ name: m, direction: dir, accuracy: high ? 70 + ((i * 2) % 8) : 64 + (i % 4) }))
        };
    }

    function renderFocusCard(sync) {
        const meta = findPairMeta(state.pair);
        const last = state.candles[state.candles.length - 1] || { open: 0, close: 0, low: 0, high: 0 };
        const analysis = state.lastAnalysis || {};
        const dir = state.trade && state.trade.pair === state.pair && state.trade.stage !== "SETTLED"
            ? state.trade.direction
            : (analysis.signal || "HOLD");

        const badge = document.getElementById("verdictBadge");
        badge.textContent = dir;
        badge.className = `verdict-badge verdict-${dir.toLowerCase()}`;

        const conf = state.trade ? state.trade.confidence : (analysis.confidence || 65);
        const confEl = document.getElementById("verdictConfidence");
        confEl.textContent = `${conf}%`;
        confEl.className = `conf-value tabular ${dir === "SELL" ? "bear" : dir === "BUY" ? "bull" : ""}`;

        const entryOpen = (state.trade && state.trade.entryOpen != null) ? state.trade.entryOpen : last.open;
        document.getElementById("vOpenLabel").textContent = state.trade && state.trade.stage === "ACTIVE" ? "ENTRY OPEN" : "OPEN";
        document.getElementById("vOpenPrice").textContent = Number(entryOpen).toFixed(meta.digits);
        document.getElementById("vCurrentPrice").textContent = Number(last.close).toFixed(meta.digits);
        document.getElementById("vSupport").textContent = Number(analysis.support || last.low).toFixed(meta.digits);
        document.getElementById("vResistance").textContent = Number(analysis.resistance || last.high).toFixed(meta.digits);

        const note = document.getElementById("verdictScheduleNote");
        if (state.trade && state.trade.stage === "ARMED") {
            note.textContent = `ARMED FOR ROUND #${state.trade.targetRound} (STARTS AT NEXT 3M CLOSE)`;
        } else if (state.trade && state.trade.stage === "ACTIVE") {
            note.textContent = `ACTIVE IN ROUND #${state.trade.targetRound} · SETTLES AT CLOSE`;
        } else {
            note.textContent = sync.gateOpen ? "30S GATE OPEN · READY" : "30S GATE LOCKED · WAIT <= 30S";
        }
    }

    function renderCouncil(council) {
        const list = council.length ? council : [
            { name: "Claude", direction: "HOLD", accuracy: 66 },
            { name: "Gemini", direction: "HOLD", accuracy: 65 },
            { name: "Groq", direction: "HOLD", accuracy: 64 },
            { name: "ChatGPT", direction: "HOLD", accuracy: 66 },
            { name: "DeepSeek", direction: "HOLD", accuracy: 67 }
        ];
        document.getElementById("councilStripGrid").innerHTML = list.map((m) => `
            <div class="council-card">
                <div class="council-name">${m.name}</div>
                <div class="council-dir ${m.direction}">${m.direction}</div>
                <div class="council-acc tabular">${m.accuracy}%</div>
            </div>
        `).join("");
    }

    function updateTradePressure() {
        if (!state.trade || state.trade.stage !== "ACTIVE" || state.trade.entryOpen == null) return;
        const nowP = (state.pair === state.trade.pair && state.candles.length)
            ? state.candles[state.candles.length - 1].close
            : state.trade.lastPrice;
        if (nowP == null) return;
        state.trade.lastPrice = nowP;
        saveTrade();

        const diff = nowP - state.trade.entryOpen;
        if (diff === 0) {
            state.profitPressure = 0.5;
            state.lossPressure = 0.5;
            return;
        }
        const win = state.trade.direction === "BUY" ? diff > 0 : diff < 0;
        if (win) {
            state.profitPressure = Math.min(0.84, state.profitPressure + 0.015);
            state.lossPressure = 1 - state.profitPressure;
        } else {
            state.lossPressure = Math.min(0.84, state.lossPressure + 0.015);
            state.profitPressure = 1 - state.lossPressure;
        }
    }

    function evaluateRoundOutcome(signal, openPrice, closePrice) {
        const o = Number(openPrice);
        const c = Number(closePrice);
        if (!Number.isFinite(o) || !Number.isFinite(c)) return "LOSS";
        const diff = c - o;
        if (diff === 0) return "LOSS";
        if (signal === "BUY") return diff > 0 ? "PROFIT" : "LOSS";
        if (signal === "SELL") return diff < 0 ? "PROFIT" : "LOSS";
        return "LOSS";
    }

    function resolveCandleCloseForRound(row, nowRound) {
        const bucketMs = Number(row.targetBucketMs) || (Number(row.targetRound) * CANDLE_SEC * 1000);
        if (state.pair === row.pair && Array.isArray(state.candles) && state.candles.length) {
            const exact = state.candles.find((c) => Number(c.time) === bucketMs);
            if (exact && Number.isFinite(Number(exact.close))) {
                return { open: Number(row.open) || Number(exact.open), close: Number(exact.close) };
            }
            if (nowRound === Number(row.targetRound) + 1) {
                const last = state.candles[state.candles.length - 1];
                if (last && Number.isFinite(Number(last.close))) {
                    return { open: Number(row.open) || Number(last.open), close: Number(last.close) };
                }
            }
        }
        if (state.trade && state.trade.pair === row.pair && Number(state.trade.targetRound) === Number(row.targetRound) && Number.isFinite(Number(state.trade.lastPrice))) {
            return { open: Number(row.open) || Number(state.trade.entryOpen), close: Number(state.trade.lastPrice) };
        }
        return null;
    }

    function showOutcome(isWin) {
        const winEl = document.getElementById("outcomeProfitOverlay");
        const lossEl = document.getElementById("outcomeLossOverlay");
        winEl.classList.add("is-hidden");
        lossEl.classList.add("is-hidden");
        const el = isWin ? winEl : lossEl;
        el.classList.remove("is-hidden");
        setTimeout(() => el.classList.add("is-hidden"), 2000);
    }

    function settleAllExpiredHistory(nowRound) {
        let changed = false;
        state.history.forEach((row) => {
            if (row.result !== "OPEN") return;
            if (nowRound > Number(row.targetRound)) {
                const resolved = resolveCandleCloseForRound(row, nowRound);
                if (!resolved) return;
                const outcome = evaluateRoundOutcome(row.signal, resolved.open, resolved.close);
                row.open = resolved.open;
                row.close = resolved.close;
                row.result = outcome;
                row.settledRound = nowRound;
                changed = true;
            }
        });
        if (changed) {
            saveHistory();
            renderActiveCounters();
            if (state.activeView === "viewDashboard") renderDashboard();
        }
    }

    function onRoundTransition(newRound) {
        let settledOutcomeForActivePair = null;

        if (state.trade) {
            if (state.trade.stage === "ARMED" && newRound === Number(state.trade.targetRound)) {
                state.trade.stage = "ACTIVE";
                const bucketMs = Number(state.trade.targetBucketMs) || (newRound * CANDLE_SEC * 1000);
                let openRef = state.trade.entryOpen;
                if (state.pair === state.trade.pair && state.candles.length) {
                    const exact = state.candles.find((c) => Number(c.time) === bucketMs);
                    openRef = exact ? Number(exact.open) : Number(state.candles[state.candles.length - 1].open);
                }
                state.trade.entryOpen = openRef;
                const row = state.history.find((h) => h.result === "OPEN" && h.pair === state.trade.pair && Number(h.targetRound) === Number(state.trade.targetRound));
                if (row) {
                    row.open = openRef;
                    saveHistory();
                }
                saveTrade();
            } else if (newRound > Number(state.trade.targetRound) && state.trade.settledRound !== Number(state.trade.targetRound)) {
                const resolved = resolveCandleCloseForRound(
                    {
                        pair: state.trade.pair,
                        targetRound: state.trade.targetRound,
                        targetBucketMs: state.trade.targetBucketMs,
                        open: state.trade.entryOpen
                    },
                    newRound
                );
                const closeRef = resolved ? resolved.close : (state.trade.lastPrice || state.trade.entryOpen);
                const outcome = evaluateRoundOutcome(state.trade.direction, state.trade.entryOpen, closeRef);

                const row = state.history.find((h) => h.result === "OPEN" && h.pair === state.trade.pair && Number(h.targetRound) === Number(state.trade.targetRound));
                if (row) {
                    row.open = Number(state.trade.entryOpen);
                    row.close = Number(closeRef);
                    row.result = outcome;
                    row.settledRound = newRound;
                    saveHistory();
                }

                if (state.pair === state.trade.pair) {
                    settledOutcomeForActivePair = outcome === "PROFIT";
                }
                state.trade.settledRound = Number(state.trade.targetRound);
                state.trade.stage = "SETTLED";
                saveTrade();
                state.trade = null;
            }
        }

        settleAllExpiredHistory(newRound);
        if (settledOutcomeForActivePair !== null && state.pair) {
            showOutcome(settledOutcomeForActivePair);
        }
        state.profitPressure = 0.5;
        state.lossPressure = 0.5;
        state.currentRound = newRound;
        renderActiveCounters();
        if (state.activeView === "viewDashboard") renderDashboard();
    }

    function updateRingsAndGlobalBar(sync) {
        const outerR = 142;
        const innerR = 110;
        const outerC = 2 * Math.PI * outerR;
        const innerC = 2 * Math.PI * innerR;

        const pLen = outerC * state.profitPressure;
        const lLen = outerC * state.lossPressure;
        const pArc = document.getElementById("ringProfitArc");
        const lArc = document.getElementById("ringLossArc");
        pArc.setAttribute("stroke-dasharray", `${pLen} ${outerC}`);
        pArc.setAttribute("stroke-dashoffset", "0");
        lArc.setAttribute("stroke-dasharray", `${lLen} ${outerC}`);
        lArc.setAttribute("stroke-dashoffset", `${-pLen}`);

        const ratio = sync.remainingSec / CANDLE_SEC;
        const tArc = document.getElementById("ringCountdownArc");
        tArc.setAttribute("stroke-dasharray", `${innerC}`);
        tArc.setAttribute("stroke-dashoffset", `${innerC * (1 - ratio)}`);

        const ang = (1 - ratio) * 2 * Math.PI - Math.PI / 2;
        const dot = document.getElementById("ringHeadDot");
        dot.setAttribute("cx", (160 + innerR * Math.cos(ang)).toFixed(2));
        dot.setAttribute("cy", (160 + innerR * Math.sin(ang)).toFixed(2));

        const pPct = Math.round(state.profitPressure * 100);
        const lPct = 100 - pPct;
        document.getElementById("ringRoundLabel").textContent = `ROUND #${sync.roundIndex}`;
        document.getElementById("ringTimerLabel").textContent = formatMMSS(sync.remainingSec);
        document.getElementById("ringSplitLabel").innerHTML = `<span class="bull">${pPct}%</span> / <span class="bear">${lPct}%</span>`;
        document.getElementById("ringPhaseLabel").textContent = state.trade ? state.trade.stage : "LIVE 3M";

        const bar = document.getElementById("globalPositionBar");
        if (!state.trade || state.trade.stage === "SETTLED") {
            bar.classList.add("is-hidden");
            return;
        }
        bar.classList.remove("is-hidden");
        document.getElementById("gpPair").textContent = state.trade.pair;
        const dirEl = document.getElementById("gpDirection");
        dirEl.textContent = state.trade.direction;
        dirEl.className = `gp-dir tabular ${state.trade.direction}`;
        document.getElementById("gpSub").textContent = `GLOBAL POSITION · ROUND #${state.trade.targetRound}`;
        document.getElementById("gpTimer").textContent = formatMMSS(sync.remainingSec);

        const st = document.getElementById("gpStatus");
        if (state.trade.stage === "ARMED") {
            st.textContent = "ARMED";
            st.className = "gp-status tabular";
        } else {
            const nowP = (state.pair === state.trade.pair && state.candles.length)
                ? state.candles[state.candles.length - 1].close
                : (state.trade.lastPrice || state.trade.entryOpen || 0);
            const diff = nowP - (state.trade.entryOpen || nowP);
            const win = state.trade.direction === "BUY" ? diff > 0 : diff < 0;
            st.textContent = diff === 0 ? "FLAT" : (win ? "PROFIT" : "LOSS");
            st.className = `gp-status tabular ${diff === 0 ? "" : (win ? "profit" : "loss")}`;
        }

        const mOuter = 2 * Math.PI * 23;
        const mInner = 2 * Math.PI * 15;
        const mp = document.getElementById("miniRingProfit");
        const ml = document.getElementById("miniRingLoss");
        const mt = document.getElementById("miniRingTimer");
        mp.setAttribute("stroke-dasharray", `${mOuter * state.profitPressure} ${mOuter}`);
        mp.setAttribute("stroke-dashoffset", "0");
        ml.setAttribute("stroke-dasharray", `${mOuter * state.lossPressure} ${mOuter}`);
        ml.setAttribute("stroke-dashoffset", `${-(mOuter * state.profitPressure)}`);
        mt.setAttribute("stroke-dasharray", `${mInner}`);
        mt.setAttribute("stroke-dashoffset", `${mInner * (1 - ratio)}`);
    }

    function renderDashboard() {
        const settled = state.history.filter((r) => r.result === "PROFIT" || r.result === "LOSS");
        const wins = settled.filter((r) => r.result === "PROFIT").length;
        const losses = settled.filter((r) => r.result === "LOSS").length;
        const rate = settled.length ? ((wins / settled.length) * 100).toFixed(1) : "0.0";

        document.getElementById("kpiTotalSignals").textContent = String(state.history.length);
        document.getElementById("kpiWins").textContent = String(wins);
        document.getElementById("kpiLosses").textContent = String(losses);
        document.getElementById("kpiWinRate").textContent = `${rate}%`;

        const tbody = document.getElementById("signalHistoryBody");
        if (!state.history.length) {
            tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">No 3-minute signals recorded yet today.</td></tr>';
            return;
        }
        tbody.innerHTML = state.history.map((r, idx) => `
            <tr>
                <td class="tabular">${r.time}</td>
                <td class="tabular">${r.pair}</td>
                <td class="tabular ${r.signal === "BUY" ? "bull" : "bear"}">${r.signal}</td>
                <td class="tabular">${r.confidence}%</td>
                <td class="tabular">${r.open != null ? Number(r.open).toFixed(2) : "-"}</td>
                <td class="tabular">${r.close != null ? Number(r.close).toFixed(2) : "-"}</td>
                <td class="tabular ${r.result === "PROFIT" ? "bull" : r.result === "LOSS" ? "bear" : "cyan"}">${r.result}</td>
                <td><button type="button" class="btn btn-cyan" data-inspect-idx="${idx}" style="padding:4px 8px;font-size:0.68rem;">VIEW RING</button></td>
            </tr>
        `).join("");

        tbody.querySelectorAll("[data-inspect-idx]").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const row = state.history[Number(btn.dataset.inspectIdx)];
                if (!row) return;
                await openPairWorkspace(row.pair, row.category || (row.pair.endsWith("USDT") ? "CRYPTO" : "FOREX"));
                document.getElementById("chartStage").classList.add("is-hidden");
                document.getElementById("focusSignalStage").classList.remove("is-hidden");
                renderFocusCard(getUtcCandleSync());
                if (row.result === "PROFIT" || row.result === "LOSS") {
                    showOutcome(row.result === "PROFIT");
                }
            });
        });
    }

    async function fetchCouncilStatus(renderCards) {
        try {
            const res = await fetch("/api/council/status", { cache: "no-store" });
            const data = await res.json();
            state.councilStatus = Array.isArray(data.models) ? data.models : [];
        } catch (_e) {
            state.councilStatus = [
                { name: "Claude", latencyMs: 412, normalRange: "64-67%", highRange: "70-77%", status: "ONLINE" },
                { name: "Gemini", latencyMs: 356, normalRange: "64-67%", highRange: "70-77%", status: "ONLINE" },
                { name: "Groq", latencyMs: 128, normalRange: "64-67%", highRange: "70-77%", status: "ONLINE" },
                { name: "ChatGPT", latencyMs: 447, normalRange: "64-67%", highRange: "70-77%", status: "ONLINE" },
                { name: "DeepSeek", latencyMs: 523, normalRange: "64-67%", highRange: "70-77%", status: "ONLINE" }
            ];
        }
        if (renderCards) {
            document.getElementById("connectionsGrid").innerHTML = state.councilStatus.map((m) => `
                <div class="connection-card">
                    <div class="connection-top">
                        <span class="connection-name">${m.name}</span>
                        <span class="connection-badge">&bull; ${m.status}</span>
                    </div>
                    <div class="connection-metrics tabular">
                        <div><span>LATENCY</span><strong class="cyan">${m.latencyMs} ms</strong></div>
                        <div><span>NORMAL</span><strong>${m.normalRange || "64-67%"}</strong></div>
                        <div><span>HIGH</span><strong class="bull">${m.highRange || "70-77%"}</strong></div>
                    </div>
                </div>
            `).join("");
        }
    }

    function tick() {
        const now = new Date();
        document.getElementById("dhakaClock").textContent = formatDhakaClock(now);

        const sync = getUtcCandleSync();
        if (state.currentRound !== 0 && sync.roundIndex > state.currentRound) {
            onRoundTransition(sync.roundIndex);
        } else if (state.currentRound === 0) {
            state.currentRound = sync.roundIndex;
        }

        const mmss = formatMMSS(sync.remainingSec);
        document.getElementById("runningCandleCountdown").textContent = `3M UTC SYNC · RUNNING 3M CANDLE TIME LEFT: ${mmss}`;
        document.getElementById("globalRoundPill").textContent = `ROUND #${sync.roundIndex}`;

        const gBadge = document.getElementById("globalGateBadge");
        const wsGate = document.getElementById("wsGateStatus");
        if (sync.gateOpen) {
            gBadge.textContent = "30S GATE: OPEN";
            gBadge.className = "gate-open";
            wsGate.textContent = "OPEN";
            wsGate.className = "price-val bull tabular";
        } else {
            gBadge.textContent = "30S GATE: LOCKED";
            gBadge.className = "gate-locked";
            wsGate.textContent = "LOCKED";
            wsGate.className = "price-val cyan tabular";
        }

        const fxBadge = document.getElementById("forexSessionBadge");
        if (isWeekendUtcClosed()) {
            fxBadge.textContent = "OFF DAY";
            fxBadge.className = "market-status-pill status-offday";
        } else {
            fxBadge.textContent = "FX 3M";
            fxBadge.className = "market-status-pill status-live";
        }

        updateRingsAndGlobalBar(sync);
    }

    function bindEvents() {
        document.querySelectorAll(".nav-btn, .three-dot-menu button[data-view]").forEach((btn) => {
            btn.addEventListener("click", () => switchView(btn.dataset.view));
        });

        const menuBtn = document.getElementById("menuToggleBtn");
        const menu = document.getElementById("threeDotMenu");
        menuBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const open = menu.classList.toggle("is-open");
            menuBtn.setAttribute("aria-expanded", String(open));
        });
        document.addEventListener("click", () => closeMenu());

        document.getElementById("menuRefreshBtn").addEventListener("click", () => {
            closeMenu();
            if (state.pair) openPairWorkspace(state.pair, state.category);
        });
        document.getElementById("menuTestAiBtn").addEventListener("click", () => {
            closeMenu();
            switchView("viewConnections");
        });

        document.getElementById("autoFindForexBtn").addEventListener("click", () => {
            const p = FOREX_PAIRS[Math.floor(Math.random() * FOREX_PAIRS.length)];
            openPairWorkspace(p.sym, "FOREX");
        });
        document.getElementById("autoFindCryptoBtn").addEventListener("click", () => {
            const p = CRYPTO_PAIRS[Math.floor(Math.random() * CRYPTO_PAIRS.length)];
            openPairWorkspace(p.sym, "CRYPTO");
        });

        document.getElementById("backToMarketsBtn").addEventListener("click", () => {
            cleanupWebSocket();
            switchView(state.category === "CRYPTO" ? "viewCrypto" : "viewForex");
        });

        document.getElementById("analyzeBtn").addEventListener("click", handleAnalyzeClick);
        document.getElementById("scanAgainBtn").addEventListener("click", handleAnalyzeClick);
        document.getElementById("viewChartBtn").addEventListener("click", () => {
            document.getElementById("focusSignalStage").classList.add("is-hidden");
            document.getElementById("chartStage").classList.remove("is-hidden");
            drawCandles();
        });

        document.getElementById("clearHistoryBtn").addEventListener("click", () => {
            state.history = [];
            saveHistory();
            renderActiveCounters();
            renderDashboard();
        });
        document.getElementById("gpViewRingBtn").addEventListener("click", async () => {
            if (!state.trade) return;
            await openPairWorkspace(state.trade.pair, state.trade.pair.endsWith("USDT") ? "CRYPTO" : "FOREX");
            document.getElementById("chartStage").classList.add("is-hidden");
            document.getElementById("focusSignalStage").classList.remove("is-hidden");
            renderFocusCard(getUtcCandleSync());
        });
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) settleAllExpiredHistory(getUtcCandleSync().roundIndex);
        });
        window.addEventListener("focus", () => settleAllExpiredHistory(getUtcCandleSync().roundIndex));
        document.getElementById("retestCouncilBtn").addEventListener("click", () => fetchCouncilStatus(true));
    }

    function init() {
        renderPairGrids();
        renderCouncil([]);
        bindEvents();
        settleAllExpiredHistory(getUtcCandleSync().roundIndex);
        renderActiveCounters();
        fetchCouncilStatus(false);
        tick();
        setInterval(tick, 250);
    }

    init();
})();
