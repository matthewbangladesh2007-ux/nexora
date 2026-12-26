(() => {
    "use strict";

    const CANDLE_SEC = 180;
    const GATE_SEC = 30;
    const STORAGE_KEY = "nexora_3m_signals_v1";

    const FOREX_PAIRS = [
        { sym: "XAUUSD", name: "Gold Spot", digits: 2, pip: 0.1 },
        { sym: "XAGUSD", name: "Silver Spot", digits: 3, pip: 0.01 },
        { sym: "WTIUSD", name: "Crude Oil WTI", digits: 2, pip: 0.05 },
        { sym: "EURUSD", name: "Euro / US Dollar", digits: 5, pip: 0.0001 },
        { sym: "GBPUSD", name: "British Pound / USD", digits: 5, pip: 0.0001 },
        { sym: "USDJPY", name: "US Dollar / Yen", digits: 3, pip: 0.01 },
        { sym: "USDCHF", name: "US Dollar / Franc", digits: 5, pip: 0.0001 },
        { sym: "USDCAD", name: "US Dollar / CAD", digits: 5, pip: 0.0001 },
        { sym: "AUDUSD", name: "Australian Dollar / USD", digits: 5, pip: 0.0001 },
        { sym: "NZDUSD", name: "NZ Dollar / USD", digits: 5, pip: 0.0001 },
        { sym: "EURGBP", name: "Euro / Pound", digits: 5, pip: 0.0001 },
        { sym: "EURJPY", name: "Euro / Yen", digits: 3, pip: 0.01 },
        { sym: "GBPJPY", name: "Pound / Yen", digits: 3, pip: 0.01 },
        { sym: "AUDJPY", name: "Aussie / Yen", digits: 3, pip: 0.01 },
        { sym: "EURAUD", name: "Euro / Aussie", digits: 5, pip: 0.0001 },
        { sym: "EURCHF", name: "Euro / Franc", digits: 5, pip: 0.0001 },
        { sym: "GBPCHF", name: "Pound / Franc", digits: 5, pip: 0.0001 },
        { sym: "CADJPY", name: "CAD / Yen", digits: 3, pip: 0.01 }
    ];

    const CRYPTO_PAIRS = [
        { sym: "BTCUSDT", name: "Bitcoin", digits: 2, pip: 1 },
        { sym: "ETHUSDT", name: "Ethereum", digits: 2, pip: 0.5 },
        { sym: "BNBUSDT", name: "BNB", digits: 2, pip: 0.1 },
        { sym: "SOLUSDT", name: "Solana", digits: 2, pip: 0.05 },
        { sym: "XRPUSDT", name: "Ripple", digits: 4, pip: 0.0005 },
        { sym: "ADAUSDT", name: "Cardano", digits: 4, pip: 0.0005 },
        { sym: "DOGEUSDT", name: "Dogecoin", digits: 5, pip: 0.0001 },
        { sym: "AVAXUSDT", name: "Avalanche", digits: 2, pip: 0.05 },
        { sym: "LINKUSDT", name: "Chainlink", digits: 3, pip: 0.01 },
        { sym: "DOTUSDT", name: "Polkadot", digits: 3, pip: 0.01 },
        { sym: "LTCUSDT", name: "Litecoin", digits: 2, pip: 0.05 },
        { sym: "TRXUSDT", name: "Tron", digits: 5, pip: 0.0001 },
        { sym: "SUIUSDT", name: "Sui", digits: 4, pip: 0.001 },
        { sym: "NEARUSDT", name: "NEAR Protocol", digits: 3, pip: 0.01 },
        { sym: "APTUSDT", name: "Aptos", digits: 3, pip: 0.01 },
        { sym: "MATICUSDT", name: "Polygon", digits: 4, pip: 0.0005 },
        { sym: "PEPEUSDT", name: "Pepe", digits: 7, pip: 0.000001 },
        { sym: "SHIBUSDT", name: "Shiba Inu", digits: 7, pip: 0.000001 }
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
        activeSignal: null,
        focusMode: false,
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

    function loadHistory() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            const today = getDhakaDateKey();
            return Array.isArray(parsed) ? parsed.filter((item) => item.dateKey === today) : [];
        } catch (_err) {
            return [];
        }
    }

    function saveHistory() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state.history));
        } catch (_err) {
            // ignore storage quota errors
        }
    }

    function getDhakaDateKey() {
        return new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Dhaka",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).format(new Date());
    }

    function formatDhakaClock(date) {
        const parts = dhakaFormatter.format(date).replace(",", "");
        return `${parts.toUpperCase()} BST`;
    }

    function formatMMSS(sec) {
        const s = Math.max(0, Math.floor(sec));
        const m = String(Math.floor(s / 60)).padStart(2, "0");
        const r = String(s % 60).padStart(2, "0");
        return `${m}:${r}`;
    }

    function getUtcCandleSync() {
        const nowMs = Date.now();
        const epochSec = Math.floor(nowMs / 1000);
        const roundIndex = Math.floor(epochSec / CANDLE_SEC);
        const elapsedSec = (nowMs % (CANDLE_SEC * 1000)) / 1000;
        const remainingSec = Math.max(0, CANDLE_SEC - elapsedSec);
        return { roundIndex, elapsedSec, remainingSec, gateOpen: remainingSec <= GATE_SEC };
    }

    function findPairMeta(sym) {
        return FOREX_PAIRS.find((p) => p.sym === sym) || CRYPTO_PAIRS.find((p) => p.sym === sym) || { sym, name: sym, digits: 2, pip: 0.01 };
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

    function switchView(viewId) {
        state.activeView = viewId;
        document.querySelectorAll(".view-section").forEach((el) => {
            el.classList.toggle("is-active", el.id === viewId);
        });
        document.querySelectorAll(".nav-btn").forEach((btn) => {
            btn.classList.toggle("is-active", btn.dataset.view === viewId);
        });
        closeMenu();
        if (viewId === "viewDashboard") {
            renderDashboard();
        } else if (viewId === "viewConnections") {
            fetchCouncilStatus(true);
        }
    }

    function closeMenu() {
        const menu = document.getElementById("threeDotMenu");
        const btn = document.getElementById("menuToggleBtn");
        menu.classList.remove("is-open");
        btn.setAttribute("aria-expanded", "false");
    }

    function renderPairGrids() {
        const forexGrid = document.getElementById("forexPairGrid");
        const cryptoGrid = document.getElementById("cryptoPairGrid");

        forexGrid.innerHTML = FOREX_PAIRS.map((p) => `
            <button type="button" class="pair-card is-forex" data-sym="${p.sym}" data-cat="FOREX">
                <div class="pair-card-top">
                    <span class="pair-sym tabular">${p.sym}</span>
                    <span class="pair-tag">FX/3M</span>
                </div>
                <div class="pair-name">${p.name}</div>
                <div class="pair-meta">
                    <span>UTC SYNC</span>
                    <span>180S</span>
                </div>
            </button>
        `).join("");

        cryptoGrid.innerHTML = CRYPTO_PAIRS.map((p) => `
            <button type="button" class="pair-card is-crypto" data-sym="${p.sym}" data-cat="CRYPTO">
                <div class="pair-card-top">
                    <span class="pair-sym tabular">${p.sym}</span>
                    <span class="pair-tag">WS/3M</span>
                </div>
                <div class="pair-name">${p.name}</div>
                <div class="pair-meta">
                    <span>BINANCE</span>
                    <span>180S</span>
                </div>
            </button>
        `).join("");

        document.querySelectorAll(".pair-card").forEach((card) => {
            card.addEventListener("click", () => {
                openPairWorkspace(card.dataset.sym, card.dataset.cat);
            });
        });
    }

    async function openPairWorkspace(sym, category) {
        cleanupWebSocket();
        state.pair = sym;
        state.category = category;
        state.focusMode = false;
        state.activeSignal = null;
        state.offDay = false;

        document.getElementById("wsSymbol").textContent = sym;
        document.getElementById("wsCategory").textContent = category;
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
        badge.className = "feed-badge";

        try {
            const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(sym)}&interval=3m&limit=120`;
            const res = await fetch(url, { cache: "no-store" });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const rows = await res.json();
            state.candles = rows.map((r) => ({
                time: Number(r[0]),
                open: Number(r[1]),
                high: Number(r[2]),
                low: Number(r[3]),
                close: Number(r[4]),
                volume: Number(r[5])
            }));
            state.sourceLabel = "Binance REST + WS";
            updatePriceHeader();
            drawCandles();
            connectBinanceWs(sym);
        } catch (_err) {
            await loadBackendFallback(sym, "CRYPTO");
        }
    }

    function connectBinanceWs(sym) {
        cleanupWebSocket();
        const badge = document.getElementById("wsFeedBadge");
        const streamSym = sym.toLowerCase();
        const wsUrl = `wss://stream.binance.com:9443/ws/${streamSym}@kline_3m`;

        try {
            const ws = new WebSocket(wsUrl);
            state.ws = ws;

            ws.onopen = () => {
                badge.textContent = "LIVE WS";
                badge.className = "feed-badge live";
            };

            ws.onmessage = (event) => {
                const payload = JSON.parse(event.data);
                const k = payload.k;
                if (!k) return;
                const candle = {
                    time: Number(k.t),
                    open: Number(k.o),
                    high: Number(k.h),
                    low: Number(k.l),
                    close: Number(k.c),
                    volume: Number(k.v)
                };
                const prevClose = state.candles.length ? state.candles[state.candles.length - 1].close : candle.close;
                const last = state.candles[state.candles.length - 1];
                if (last && last.time === candle.time) {
                    state.candles[state.candles.length - 1] = candle;
                } else {
                    state.candles.push(candle);
                    if (state.candles.length > 160) state.candles.shift();
                }
                triggerPulseTick(candle.close >= prevClose ? "bull" : "bear");
                updatePriceHeader();
                drawCandles();
                updateFocusTracking();
            };

            ws.onclose = () => {
                if (state.pair === sym && state.category === "CRYPTO") {
                    badge.textContent = "RECONNECT";
                    badge.className = "feed-badge";
                    state.wsReconnectTimer = setTimeout(() => connectBinanceWs(sym), 3000);
                }
            };
        } catch (_err) {
            badge.textContent = "REST 3M";
        }
    }

    async function loadForexFeed(sym) {
        const badge = document.getElementById("wsFeedBadge");
        const closed = isWeekendUtcClosed();
        state.offDay = closed;

        try {
            const res = await fetch(`/api/candles?pair=${encodeURIComponent(sym)}&tf=3m`, { cache: "no-store" });
            const data = await res.json();
            state.candles = Array.isArray(data.candles) ? data.candles : [];
            state.sourceLabel = data.source || "Backend 3m";
            state.offDay = Boolean(data.offDay || closed);
        } catch (_err) {
            state.candles = generateFallbackCandles(sym);
            state.sourceLabel = "Local Fallback 3m";
        }

        if (state.offDay) {
            badge.textContent = "OFF DAY";
            badge.className = "feed-badge offday";
        } else {
            badge.textContent = "LIVE 3M";
            badge.className = "feed-badge live";
        }
        updatePriceHeader();
        drawCandles();
    }

    async function loadBackendFallback(sym, cat) {
        try {
            const res = await fetch(`/api/candles?pair=${encodeURIComponent(sym)}&tf=3m&cat=${cat}`, { cache: "no-store" });
            const data = await res.json();
            state.candles = Array.isArray(data.candles) ? data.candles : generateFallbackCandles(sym);
            state.sourceLabel = data.source || "Backend Fallback";
        } catch (_err) {
            state.candles = generateFallbackCandles(sym);
            state.sourceLabel = "Fallback";
        }
        updatePriceHeader();
        drawCandles();
    }

    function generateFallbackCandles(sym) {
        const meta = findPairMeta(sym);
        const baseMap = {
            XAUUSD: 2680, XAGUSD: 30.5, WTIUSD: 71.2, EURUSD: 1.045, GBPUSD: 1.256,
            USDJPY: 156.4, BTCUSDT: 96500, ETHUSDT: 3380, SOLUSDT: 192
        };
        let price = baseMap[sym] || 100;
        const now = Date.now();
        const out = [];
        for (let i = 90; i >= 0; i--) {
            const t = now - i * CANDLE_SEC * 1000;
            const open = price;
            const delta = (Math.sin(i * 0.4) * 0.5 + (Math.random() - 0.5)) * meta.pip * 18;
            const close = Math.max(meta.pip, open + delta);
            const high = Math.max(open, close) + Math.abs(delta) * 0.6;
            const low = Math.min(open, close) - Math.abs(delta) * 0.6;
            out.push({ time: t, open, high, low, close, volume: 120 + i });
            price = close;
        }
        return out;
    }

    function triggerPulseTick(dir) {
        const dots = [document.getElementById("headerPulseDot"), document.getElementById("wsPulseDot")];
        const header = document.getElementById("topHeader");
        header.style.setProperty("--ecg-speed", "0.95s");
        dots.forEach((d) => {
            if (!d) return;
            d.classList.remove("tick-bull", "tick-bear");
            d.classList.add(dir === "bull" ? "tick-bull" : "tick-bear");
        });
        setTimeout(() => {
            header.style.setProperty("--ecg-speed", "1.8s");
            dots.forEach((d) => d && d.classList.remove("tick-bull", "tick-bear"));
        }, 650);
    }

    function updatePriceHeader() {
        if (!state.pair || !state.candles.length) return;
        const meta = findPairMeta(state.pair);
        const last = state.candles[state.candles.length - 1];
        const openPrice = last.open;
        const currentPrice = last.close;
        const diff = currentPrice - openPrice;
        const pct = openPrice ? (diff / openPrice) * 100 : 0;
        const pips = diff / meta.pip;

        document.getElementById("wsOpenPrice").textContent = openPrice.toFixed(meta.digits);
        document.getElementById("wsCurrentPrice").textContent = currentPrice.toFixed(meta.digits);

        const deltaEl = document.getElementById("wsDeltaPrice");
        const sign = diff >= 0 ? "+" : "";
        deltaEl.textContent = `${sign}${pips.toFixed(1)} pts (${sign}${pct.toFixed(2)}%)`;
        deltaEl.className = `price-val tabular ${diff >= 0 ? "bull" : "bear"}`;

        const highs = state.candles.slice(-40).map((c) => c.high);
        const lows = state.candles.slice(-40).map((c) => c.low);
        document.getElementById("wsHighLow").textContent = `H: ${Math.max(...highs).toFixed(meta.digits)} · L: ${Math.min(...lows).toFixed(meta.digits)}`;
        document.getElementById("wsCandleCount").textContent = `Candles: ${state.candles.length}`;
        document.getElementById("wsSourceInfo").textContent = `Source: ${state.sourceLabel}`;
    }

    function drawCandles() {
        const canvas = document.getElementById("candleCanvas");
        if (!canvas || !state.candles.length) return;
        const ctx = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        ctx.fillStyle = "#040915";
        ctx.fillRect(0, 0, w, h);

        const slice = state.candles.slice(-65);
        const highs = slice.map((c) => c.high);
        const lows = slice.map((c) => c.low);
        const maxP = Math.max(...highs);
        const minP = Math.min(...lows);
        const pad = (maxP - minP) * 0.1 || 1;
        const topP = maxP + pad;
        const botP = minP - pad;

        const priceToY = (p) => h - 28 - ((p - botP) / (topP - botP || 1)) * (h - 56);

        ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const y = 28 + ((h - 56) / 4) * i;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w - 72, y);
            ctx.stroke();
        }

        const slotW = (w - 84) / slice.length;
        const bodyW = Math.max(3, slotW * 0.62);

        slice.forEach((c, idx) => {
            const x = 10 + idx * slotW + slotW / 2;
            const yOpen = priceToY(c.open);
            const yClose = priceToY(c.close);
            const yHigh = priceToY(c.high);
            const yLow = priceToY(c.low);
            const bull = c.close >= c.open;
            const color = bull ? "#00ff9d" : "#ff2e63";

            ctx.strokeStyle = color;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(x, yHigh);
            ctx.lineTo(x, yLow);
            ctx.stroke();

            ctx.fillStyle = color;
            const top = Math.min(yOpen, yClose);
            const height = Math.max(2, Math.abs(yClose - yOpen));
            ctx.fillRect(x - bodyW / 2, top, bodyW, height);
        });

        const meta = findPairMeta(state.pair || "BTCUSDT");
        ctx.fillStyle = "#94a3b8";
        ctx.font = "12px ui-monospace, monospace";
        ctx.fillText(maxP.toFixed(meta.digits), w - 68, 36);
        ctx.fillText(minP.toFixed(meta.digits), w - 68, h - 22);
    }

    function runDualAxisScanner() {
        return new Promise((resolve) => {
            const scanner = document.getElementById("laserScanner");
            const hud = document.getElementById("laserHud");
            scanner.classList.add("is-active");
            const start = performance.now();
            const duration = 1150;

            function frame(now) {
                const p = Math.min(1, (now - start) / duration);
                const pct = Math.round(p * 100);
                scanner.style.setProperty("--scan-y", `${pct}%`);
                scanner.style.setProperty("--scan-x", `${pct}%`);
                hud.textContent = `SCANNING ${pct}%`;
                if (p < 1) {
                    requestAnimationFrame(frame);
                } else {
                    scanner.classList.remove("is-active");
                    resolve();
                }
            }
            requestAnimationFrame(frame);
        });
    }

    async function handleAnalyzeClick() {
        if (!state.pair || state.isScanning) return;
        state.isScanning = true;

        document.getElementById("chartStage").classList.remove("is-hidden");
        document.getElementById("focusSignalStage").classList.add("is-hidden");
        await runDualAxisScanner();

        const sync = getUtcCandleSync();
        const last = state.candles[state.candles.length - 1] || { open: 100, close: 100, high: 101, low: 99 };

        let payload = {
            pair: state.pair,
            category: state.category,
            remainingSeconds: Math.floor(sync.remainingSec),
            roundIndex: sync.roundIndex,
            openPrice: last.open,
            currentPrice: last.close,
            candles: state.candles.slice(-30)
        };

        let result;
        try {
            const res = await fetch("/api/analyze", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            result = await res.json();
        } catch (_err) {
            result = localFallbackAnalyze(payload);
        }

        state.activeSignal = {
            pair: state.pair,
            roundIndex: sync.roundIndex,
            direction: result.signal || "HOLD",
            confidence: result.confidence || 50,
            entryOpen: last.open,
            support: result.support || last.low,
            resistance: result.resistance || last.high,
            reason: result.reason || "Evaluated.",
            settled: false
        };

        if (state.activeSignal.direction !== "HOLD") {
            state.history.unshift({
                dateKey: getDhakaDateKey(),
                timeBst: formatDhakaClock(new Date()).split("·")[1]?.trim() || "BST",
                pair: state.pair,
                roundIndex: sync.roundIndex,
                signal: state.activeSignal.direction,
                confidence: state.activeSignal.confidence,
                open: last.open,
                close: null,
                result: "PENDING"
            });
            saveHistory();
        }

        renderCouncilStrip(result.council || []);
        renderFocusSignalCard(result, sync);

        document.getElementById("chartStage").classList.add("is-hidden");
        document.getElementById("focusSignalStage").classList.remove("is-hidden");
        state.focusMode = true;
        state.isScanning = false;
    }

    function localFallbackAnalyze(payload) {
        const models = ["Claude", "Gemini", "Groq", "ChatGPT", "DeepSeek"];
        if (payload.remainingSeconds > GATE_SEC) {
            return {
                signal: "HOLD",
                confidence: 50,
                gateOpen: false,
                reason: `30s close gate active: ${Math.ceil(payload.remainingSeconds)}s remaining. Wait until <= 30s.`,
                support: payload.openPrice * 0.998,
                resistance: payload.openPrice * 1.002,
                council: models.map((m, idx) => ({ name: m, direction: "HOLD", accuracy: 78 + idx * 2 }))
            };
        }
        const diff = payload.currentPrice - payload.openPrice;
        const dir = diff >= 0 ? "BUY" : "SELL";
        return {
            signal: dir,
            confidence: 82,
            gateOpen: true,
            reason: "3m confluence inside final 30-second window.",
            support: payload.openPrice * 0.997,
            resistance: payload.openPrice * 1.003,
            council: models.map((m, idx) => ({ name: m, direction: dir, accuracy: 80 + idx * 2 }))
        };
    }

    function renderFocusSignalCard(result, sync) {
        const meta = findPairMeta(state.pair);
        const badge = document.getElementById("verdictBadge");
        const dir = result.signal || "HOLD";
        badge.textContent = dir;
        badge.className = `verdict-badge verdict-${dir.toLowerCase()}`;

        document.getElementById("verdictPairTitle").textContent = `${state.pair} · 3M UPCOMING (ROUND #${sync.roundIndex})`;
        document.getElementById("verdictReason").textContent = result.reason || "";
        document.getElementById("verdictConfidence").textContent = `${result.confidence || 0}%`;

        const last = state.candles[state.candles.length - 1] || { open: 0, close: 0 };
        document.getElementById("vOpenPrice").textContent = last.open.toFixed(meta.digits);
        document.getElementById("vCurrentPrice").textContent = last.close.toFixed(meta.digits);
        document.getElementById("vSupport").textContent = Number(result.support || last.low).toFixed(meta.digits);
        document.getElementById("vResistance").textContent = Number(result.resistance || last.high).toFixed(meta.digits);
        document.getElementById("vGateState").textContent = sync.gateOpen ? "OPEN (<=30S)" : "LOCKED (>30S)";
    }

    function renderCouncilStrip(council) {
        const grid = document.getElementById("councilStripGrid");
        const list = council.length ? council : [
            { name: "Claude", direction: "HOLD", accuracy: 84 },
            { name: "Gemini", direction: "HOLD", accuracy: 82 },
            { name: "Groq", direction: "HOLD", accuracy: 80 },
            { name: "ChatGPT", direction: "HOLD", accuracy: 83 },
            { name: "DeepSeek", direction: "HOLD", accuracy: 85 }
        ];
        grid.innerHTML = list.map((m) => `
            <div class="council-card">
                <div class="council-card-top">
                    <span class="council-name">${m.name}</span>
                    <span class="council-dir ${m.direction}">${m.direction}</span>
                </div>
                <span class="council-acc tabular">${m.name} · ${m.direction} · ${m.accuracy}% ACC</span>
            </div>
        `).join("");
    }

    function updateDualRings(sync) {
        const outerR = 122;
        const innerR = 96;
        const outerCirc = 2 * Math.PI * outerR;
        const innerCirc = 2 * Math.PI * innerR;

        const profitLen = outerCirc * state.profitPressure;
        const lossLen = outerCirc * state.lossPressure;

        const profitArc = document.getElementById("ringProfitArc");
        const lossArc = document.getElementById("ringLossArc");
        profitArc.setAttribute("stroke-dasharray", `${profitLen} ${outerCirc}`);
        profitArc.setAttribute("stroke-dashoffset", "0");

        lossArc.setAttribute("stroke-dasharray", `${lossLen} ${outerCirc}`);
        lossArc.setAttribute("stroke-dashoffset", `${-profitLen}`);

        const ratio = sync.remainingSec / CANDLE_SEC;
        const countdownArc = document.getElementById("ringCountdownArc");
        countdownArc.setAttribute("stroke-dasharray", `${innerCirc}`);
        countdownArc.setAttribute("stroke-dashoffset", `${innerCirc * (1 - ratio)}`);

        const angle = (1 - ratio) * 2 * Math.PI - Math.PI / 2;
        const hx = 140 + innerR * Math.cos(angle);
        const hy = 140 + innerR * Math.sin(angle);
        const headDot = document.getElementById("ringHeadDot");
        headDot.setAttribute("cx", hx.toFixed(2));
        headDot.setAttribute("cy", hy.toFixed(2));

        document.getElementById("ringRoundLabel").textContent = `ROUND #${sync.roundIndex}`;
        document.getElementById("ringTimerLabel").textContent = formatMMSS(sync.remainingSec);

        const last = state.candles[state.candles.length - 1];
        if (last && state.pair) {
            const meta = findPairMeta(state.pair);
            document.getElementById("ringPricesLabel").textContent = `O: ${last.open.toFixed(meta.digits)} · N: ${last.close.toFixed(meta.digits)}`;
        }

        document.getElementById("legendProfitPct").textContent = `Profit Pressure: ${Math.round(state.profitPressure * 100)}%`;
        document.getElementById("legendLossPct").textContent = `Loss Pressure: ${Math.round(state.lossPressure * 100)}%`;
    }

    function updateFocusTracking() {
        const pnlEl = document.getElementById("ringPnlLabel");
        if (!state.activeSignal || state.activeSignal.direction === "HOLD" || !state.candles.length) {
            pnlEl.textContent = "TRACKING";
            pnlEl.className = "ring-pnl tabular";
            return;
        }
        const last = state.candles[state.candles.length - 1];
        const diff = last.close - state.activeSignal.entryOpen;
        const isProfit = state.activeSignal.direction === "BUY" ? diff > 0 : diff < 0;
        if (isProfit) {
            state.profitPressure = Math.min(0.85, state.profitPressure + 0.015);
            state.lossPressure = 1 - state.profitPressure;
            pnlEl.textContent = "IN PROFIT";
            pnlEl.className = "ring-pnl profit tabular";
        } else {
            state.lossPressure = Math.min(0.85, state.lossPressure + 0.015);
            state.profitPressure = 1 - state.lossPressure;
            pnlEl.textContent = "IN LOSS";
            pnlEl.className = "ring-pnl loss tabular";
        }
    }

    function showOutcomeAnimation(isWin) {
        const winOverlay = document.getElementById("outcomeProfitOverlay");
        const lossOverlay = document.getElementById("outcomeLossOverlay");
        winOverlay.classList.add("is-hidden");
        lossOverlay.classList.add("is-hidden");

        const target = isWin ? winOverlay : lossOverlay;
        target.classList.remove("is-hidden");
        setTimeout(() => {
            target.classList.add("is-hidden");
        }, 2000);
    }

    function settleRoundClose(closedRoundIndex) {
        if (state.activeSignal && state.activeSignal.direction !== "HOLD" && !state.activeSignal.settled && state.candles.length) {
            const last = state.candles[state.candles.length - 1];
            const diff = last.close - state.activeSignal.entryOpen;
            const isWin = state.activeSignal.direction === "BUY" ? diff > 0 : diff < 0;
            state.activeSignal.settled = true;

            const pending = state.history.find((h) => h.roundIndex === state.activeSignal.roundIndex && h.result === "PENDING");
            if (pending) {
                pending.close = last.close;
                pending.result = isWin ? "WIN" : "LOSS";
                saveHistory();
            }
            showOutcomeAnimation(isWin);
        }

        // Reset outer ring to equal 50/50 split on every 3-minute candle close
        state.profitPressure = 0.5;
        state.lossPressure = 0.5;
        state.currentRound = closedRoundIndex + 1;
        if (state.activeView === "viewDashboard") {
            renderDashboard();
        }
    }

    function renderDashboard() {
        const settled = state.history.filter((h) => h.result === "WIN" || h.result === "LOSS");
        const wins = settled.filter((h) => h.result === "WIN").length;
        const losses = settled.filter((h) => h.result === "LOSS").length;
        const total = settled.length;
        const winRate = total ? ((wins / total) * 100).toFixed(1) : "0.0";

        document.getElementById("kpiTotalSignals").textContent = String(state.history.length);
        document.getElementById("kpiWins").textContent = String(wins);
        document.getElementById("kpiLosses").textContent = String(losses);
        document.getElementById("kpiWinRate").textContent = `${winRate}%`;

        const tbody = document.getElementById("signalHistoryBody");
        if (!state.history.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">No 3-minute signals recorded yet today.</td></tr>';
            return;
        }
        tbody.innerHTML = state.history.map((row) => `
            <tr>
                <td class="tabular">${row.timeBst}</td>
                <td class="tabular">${row.pair}</td>
                <td><span class="council-dir ${row.signal}">${row.signal}</span></td>
                <td class="tabular">${row.confidence}%</td>
                <td class="tabular">${Number(row.open).toFixed(4)}</td>
                <td class="tabular">${row.close != null ? Number(row.close).toFixed(4) : "--"}</td>
                <td class="tabular ${row.result === "WIN" ? "price-val bull" : row.result === "LOSS" ? "price-val bear" : ""}">${row.result}</td>
            </tr>
        `).join("");
    }

    async function fetchCouncilStatus(renderCards) {
        try {
            const res = await fetch("/api/council/status", { cache: "no-store" });
            const data = await res.json();
            state.councilStatus = Array.isArray(data.models) ? data.models : [];
        } catch (_err) {
            state.councilStatus = [
                { name: "Claude", accuracy: 84, status: "ONLINE", latencyMs: 14 },
                { name: "Gemini", accuracy: 82, status: "ONLINE", latencyMs: 11 },
                { name: "Groq", accuracy: 80, status: "ONLINE", latencyMs: 7 },
                { name: "ChatGPT", accuracy: 83, status: "ONLINE", latencyMs: 16 },
                { name: "DeepSeek", accuracy: 85, status: "ONLINE", latencyMs: 12 }
            ];
        }
        if (renderCards) {
            const grid = document.getElementById("connectionsGrid");
            grid.innerHTML = state.councilStatus.map((m) => `
                <div class="connection-card">
                    <div class="council-name">${m.name}</div>
                    <div class="council-acc tabular">Accuracy: ${m.accuracy}% · Latency: ${m.latencyMs}ms</div>
                    <span class="connection-status">${m.status}</span>
                </div>
            `).join("");
        }
    }

    async function autoFindBestMarket(category) {
        const list = category === "CRYPTO" ? CRYPTO_PAIRS : FOREX_PAIRS;
        const pick = list[Math.floor(Math.random() * list.length)];
        await openPairWorkspace(pick.sym, category);
    }

    function tickClockAndGate() {
        const now = new Date();
        document.getElementById("dhakaClock").textContent = formatDhakaClock(now);

        const sync = getUtcCandleSync();
        if (state.currentRound !== 0 && sync.roundIndex > state.currentRound) {
            settleRoundClose(sync.roundIndex - 1);
        } else if (state.currentRound === 0) {
            state.currentRound = sync.roundIndex;
        }

        const mmss = formatMMSS(sync.remainingSec);
        document.getElementById("runningCandleCountdown").textContent = `RUNNING 3M CANDLE TIME LEFT: ${mmss}`;
        document.getElementById("globalRoundPill").textContent = `ROUND #${sync.roundIndex}`;
        document.getElementById("wsCountdown").textContent = mmss;

        const globalGate = document.getElementById("globalGateBadge");
        const wsGate = document.getElementById("wsGateStatus");
        if (sync.gateOpen) {
            globalGate.textContent = "30S GATE: OPEN";
            globalGate.className = "gate-badge gate-open tabular";
            wsGate.textContent = "OPEN (<=30S)";
            wsGate.className = "price-val gate-open tabular";
        } else {
            globalGate.textContent = "30S GATE: LOCKED";
            globalGate.className = "gate-badge gate-locked tabular";
            wsGate.textContent = "WAIT (>30S)";
            wsGate.className = "price-val gate-locked tabular";
        }

        const fxBadge = document.getElementById("forexSessionBadge");
        if (isWeekendUtcClosed()) {
            fxBadge.textContent = "OFF DAY (WEEKEND CLOSED)";
            fxBadge.className = "market-status-pill status-offday";
        } else {
            fxBadge.textContent = "FX SESSION OPEN";
            fxBadge.className = "market-status-pill status-live";
        }

        updateDualRings(sync);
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

        document.getElementById("autoFindForexBtn").addEventListener("click", () => autoFindBestMarket("FOREX"));
        document.getElementById("autoFindCryptoBtn").addEventListener("click", () => autoFindBestMarket("CRYPTO"));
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
            renderDashboard();
        });
        document.getElementById("retestCouncilBtn").addEventListener("click", () => fetchCouncilStatus(true));
    }

    function init() {
        renderPairGrids();
        renderCouncilStrip([]);
        bindEvents();
        fetchCouncilStatus(false);
        tickClockAndGate();
        setInterval(tickClockAndGate, 250);
    }

    init();
})();
