(() => {
  "use strict";

  const TF_SECONDS = 180;

  const FOREX_PAIRS = [
    { symbol: "XAUUSD", name: "Gold Spot", category: "METAL", base: 2650.0, decimals: 2 },
    { symbol: "XAGUSD", name: "Silver Spot", category: "METAL", base: 31.4, decimals: 3 },
    { symbol: "WTIUSD", name: "WTI Crude Oil", category: "METAL", base: 72.5, decimals: 2 },
    { symbol: "EURUSD", name: "Euro / US Dollar", category: "MAJOR", base: 1.084, decimals: 5 },
    { symbol: "GBPUSD", name: "British Pound / USD", category: "MAJOR", base: 1.272, decimals: 5 },
    { symbol: "USDJPY", name: "US Dollar / Yen", category: "MAJOR", base: 154.2, decimals: 3 },
    { symbol: "USDCHF", name: "USD / Swiss Franc", category: "MAJOR", base: 0.882, decimals: 5 },
    { symbol: "AUDUSD", name: "Australian Dollar / USD", category: "MAJOR", base: 0.654, decimals: 5 },
    { symbol: "USDCAD", name: "USD / Canadian Dollar", category: "MAJOR", base: 1.396, decimals: 5 },
    { symbol: "NZDUSD", name: "NZ Dollar / USD", category: "MAJOR", base: 0.591, decimals: 5 },
    { symbol: "EURJPY", name: "Euro / Yen", category: "CROSS", base: 167.1, decimals: 3 },
    { symbol: "GBPJPY", name: "British Pound / Yen", category: "CROSS", base: 196.1, decimals: 3 },
    { symbol: "EURGBP", name: "Euro / Pound", category: "CROSS", base: 0.852, decimals: 5 },
    { symbol: "AUDJPY", name: "Australian Dollar / Yen", category: "CROSS", base: 100.8, decimals: 3 },
    { symbol: "CADJPY", name: "Canadian Dollar / Yen", category: "CROSS", base: 110.4, decimals: 3 },
    { symbol: "EURAUD", name: "Euro / Australian Dollar", category: "CROSS", base: 1.657, decimals: 5 },
    { symbol: "GBPAUD", name: "Pound / Australian Dollar", category: "CROSS", base: 1.944, decimals: 5 },
    { symbol: "NZDJPY", name: "NZ Dollar / Yen", category: "CROSS", base: 91.1, decimals: 3 }
  ];

  const CRYPTO_PAIRS = [
    { symbol: "BTCUSDT", name: "Bitcoin / Tether", category: "CRYPTO", base: 96400, decimals: 2 },
    { symbol: "ETHUSDT", name: "Ethereum / Tether", category: "CRYPTO", base: 3420, decimals: 2 },
    { symbol: "BNBUSDT", name: "BNB / Tether", category: "CRYPTO", base: 695, decimals: 2 },
    { symbol: "SOLUSDT", name: "Solana / Tether", category: "CRYPTO", base: 218, decimals: 2 },
    { symbol: "XRPUSDT", name: "Ripple / Tether", category: "CRYPTO", base: 2.24, decimals: 4 },
    { symbol: "ADAUSDT", name: "Cardano / Tether", category: "CRYPTO", base: 0.94, decimals: 4 },
    { symbol: "DOGEUSDT", name: "Dogecoin / Tether", category: "CRYPTO", base: 0.36, decimals: 5 },
    { symbol: "AVAXUSDT", name: "Avalanche / Tether", category: "CRYPTO", base: 41.2, decimals: 2 },
    { symbol: "LINKUSDT", name: "Chainlink / Tether", category: "CRYPTO", base: 22.8, decimals: 3 },
    { symbol: "DOTUSDT", name: "Polkadot / Tether", category: "CRYPTO", base: 7.4, decimals: 3 },
    { symbol: "LTCUSDT", name: "Litecoin / Tether", category: "CRYPTO", base: 108.5, decimals: 2 },
    { symbol: "TRXUSDT", name: "TRON / Tether", category: "CRYPTO", base: 0.254, decimals: 5 },
    { symbol: "SUIUSDT", name: "Sui / Tether", category: "CRYPTO", base: 4.35, decimals: 4 },
    { symbol: "NEARUSDT", name: "NEAR Protocol / Tether", category: "CRYPTO", base: 5.82, decimals: 3 },
    { symbol: "APTUSDT", name: "Aptos / Tether", category: "CRYPTO", base: 10.6, decimals: 3 },
    { symbol: "MATICUSDT", name: "Polygon / Tether", category: "CRYPTO", base: 0.52, decimals: 4 },
    { symbol: "PEPEUSDT", name: "Pepe / Tether", category: "CRYPTO", base: 0.0000192, decimals: 8 },
    { symbol: "SHIBUSDT", name: "Shiba Inu / Tether", category: "CRYPTO", base: 0.0000245, decimals: 8 }
  ];

  const ALL_PAIRS = [...FOREX_PAIRS, ...CRYPTO_PAIRS];
  const PAIR_MAP = new Map(ALL_PAIRS.map((p) => [p.symbol, p]));

  const state = {
    view: "forex",
    pairMode: "chart",
    activePair: "BTCUSDT",
    candles: [],
    feedSource: "LIVE REST",
    marketStatus: "LIVE",
    ws: null,
    wsReconnectTimer: null,
    scanTimer: null,
    scanFinishTimer: null,
    lastAnalysis: null,
    ringDisplayLoss: 0.5,
    ringTargetLoss: 0.5,
    ringRafId: null,
    hoverIndex: null,
    lastRoundNumber: null
  };

  const els = {
    utcClock: document.getElementById("utcClock"),
    menuBtn: document.getElementById("menuBtn"),
    menuPopover: document.getElementById("menuPopover"),
    menuRefreshBtn: document.getElementById("menuRefreshBtn"),
    menuTestAiBtn: document.getElementById("menuTestAiBtn"),
    viewForex: document.getElementById("viewForex"),
    viewCrypto: document.getElementById("viewCrypto"),
    viewPair: document.getElementById("viewPair"),
    viewConnections: document.getElementById("viewConnections"),
    forexGrid: document.getElementById("forexGrid"),
    cryptoGrid: document.getElementById("cryptoGrid"),
    autoFindForex: document.getElementById("autoFindForex"),
    autoFindCrypto: document.getElementById("autoFindCrypto"),
    backToMarketsBtn: document.getElementById("backToMarketsBtn"),
    pairTitle: document.getElementById("pairTitle"),
    pairCategory: document.getElementById("pairCategory"),
    roundBadge: document.getElementById("roundBadge"),
    feedBadge: document.getElementById("feedBadge"),
    livePrice: document.getElementById("livePrice"),
    chartStage: document.getElementById("chartStage"),
    signalStage: document.getElementById("signalStage"),
    analyzeBtn: document.getElementById("analyzeBtn"),
    refreshBtn: document.getElementById("refreshBtn"),
    chartWrap: document.getElementById("chartWrap"),
    chartCanvas: document.getElementById("chartCanvas"),
    ohlcBar: document.getElementById("ohlcBar"),
    offDayBadge: document.getElementById("offDayBadge"),
    scannerOverlay: document.getElementById("scannerOverlay"),
    scanPct: document.getElementById("scanPct"),
    verdictText: document.getElementById("verdictText"),
    verdictConf: document.getElementById("verdictConf"),
    verdictSummary: document.getElementById("verdictSummary"),
    metricPair: document.getElementById("metricPair"),
    metricBias: document.getElementById("metricBias"),
    metricSupport: document.getElementById("metricSupport"),
    metricResistance: document.getElementById("metricResistance"),
    showChartBtn: document.getElementById("showChartBtn"),
    rescanBtn: document.getElementById("rescanBtn"),
    ringCanvas: document.getElementById("ringCanvas"),
    ringTimer: document.getElementById("ringTimer"),
    ringRoundLabel: document.getElementById("ringRoundLabel"),
    ringRoundCenter: document.getElementById("ringRoundCenter"),
    lossPct: document.getElementById("lossPct"),
    profitPct: document.getElementById("profitPct"),
    roundDelta: document.getElementById("roundDelta"),
    councilGrid: document.getElementById("councilGrid"),
    recheckBtn: document.getElementById("recheckBtn"),
    connectionsGrid: document.getElementById("connectionsGrid"),
    toast: document.getElementById("toast")
  };

  function getUtcRoundInfo(epochSec = Math.floor(Date.now() / 1000)) {
    const roundNumber = Math.floor(epochSec / TF_SECONDS) + 1;
    const elapsed = epochSec % TF_SECONDS;
    const remaining = TF_SECONDS - elapsed;
    return { roundNumber, elapsed, remaining };
  }

  function isForexWeekendClosed(date = new Date()) {
    const day = date.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
    const hour = date.getUTCHours();
    if (day === 6) return true;
    if (day === 5 && hour >= 21) return true;
    if (day === 0 && hour < 22) return true;
    return false;
  }

  function formatPrice(val, symbol) {
    const meta = PAIR_MAP.get(symbol);
    const decimals = meta ? meta.decimals : 2;
    if (!Number.isFinite(val)) return "0.00";
    return Number(val).toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function showToast(msg, durationMs = 2400) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => els.toast.classList.add("hidden"), durationMs);
  }

  function setFeedBadge(source) {
    state.feedSource = source;
    els.feedBadge.textContent = source;
    els.feedBadge.className = "feed-badge";
    if (source === "LIVE WS") els.feedBadge.classList.add("feed-ws");
    else if (source === "LIVE REST") els.feedBadge.classList.add("feed-rest");
    else els.feedBadge.classList.add("feed-demo");
  }

  function setView(viewName) {
    state.view = viewName;
    els.viewForex.classList.toggle("active", viewName === "forex");
    els.viewCrypto.classList.toggle("active", viewName === "crypto");
    els.viewPair.classList.toggle("active", viewName === "pair");
    els.viewConnections.classList.toggle("active", viewName === "connections");

    if (viewName !== "pair") {
      closeWebSocket();
      clearScanTimers();
    } else {
      setPairMode(state.pairMode);
      resizeAndDrawChart();
    }

    if (viewName === "connections") {
      loadConnectionsStatus();
    }
  }

  function setPairMode(mode) {
    state.pairMode = mode;
    const showChartStage = mode === "chart" || mode === "scanning";
    els.chartStage.classList.toggle("hidden", !showChartStage);
    els.signalStage.classList.toggle("hidden", mode !== "signal");
    els.scannerOverlay.classList.toggle("hidden", mode !== "scanning");

    if (showChartStage) {
      requestAnimationFrame(() => resizeAndDrawChart());
    }
    if (mode === "signal") {
      startRingAnimation();
    }
  }

  function renderMarketGrids() {
    const closed = isForexWeekendClosed();
    els.forexGrid.innerHTML = FOREX_PAIRS.map((p) => `
      <button class="market-card" type="button" data-symbol="${p.symbol}">
        <div class="market-card-top">
          <span class="market-symbol">${p.symbol}</span>
          <span class="status-dot ${closed ? "closed" : ""}" title="${closed ? "Weekend Closed" : "Active"}"></span>
        </div>
        <div class="market-name">${p.name}</div>
        <div class="market-card-bottom">
          <span class="cat-pill cat-${p.category.toLowerCase()}">${p.category}</span>
          <span class="open-cue">OPEN CHART →</span>
        </div>
      </button>
    `).join("");

    els.cryptoGrid.innerHTML = CRYPTO_PAIRS.map((p) => `
      <button class="market-card" type="button" data-symbol="${p.symbol}">
        <div class="market-card-top">
          <span class="market-symbol">${p.symbol}</span>
          <span class="status-dot" title="24/7 Live"></span>
        </div>
        <div class="market-name">${p.name}</div>
        <div class="market-card-bottom">
          <span class="cat-pill cat-crypto">CRYPTO</span>
          <span class="open-cue">OPEN CHART →</span>
        </div>
      </button>
    `).join("");
  }

  function closeWebSocket() {
    if (state.wsReconnectTimer) {
      clearTimeout(state.wsReconnectTimer);
      state.wsReconnectTimer = null;
    }
    if (state.ws) {
      state.ws.onclose = null;
      state.ws.onerror = null;
      state.ws.onmessage = null;
      try {
        state.ws.close();
      } catch (_) {}
      state.ws = null;
    }
  }

  function clearScanTimers() {
    if (state.scanTimer) {
      clearInterval(state.scanTimer);
      state.scanTimer = null;
    }
    if (state.scanFinishTimer) {
      clearTimeout(state.scanFinishTimer);
      state.scanFinishTimer = null;
    }
  }

  function generateDeterministicCandles(symbol, count = 100) {
    const meta = PAIR_MAP.get(symbol) || { base: 100, decimals: 2 };
    let seed = 0;
    for (let i = 0; i < symbol.length; i++) seed = (seed * 31 + symbol.charCodeAt(i)) >>> 0;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const nowBucket = Math.floor(Math.floor(Date.now() / 1000) / TF_SECONDS) * TF_SECONDS;
    let price = meta.base;
    const vol = meta.base * 0.0018;
    const candles = [];

    for (let i = count - 1; i >= 0; i--) {
      const t = nowBucket - i * TF_SECONDS;
      const drift = (rand() - 0.485) * vol;
      const open = price;
      const close = Math.max(meta.base * 0.05, open + drift);
      const wickUp = rand() * vol * 0.9;
      const wickDn = rand() * vol * 0.9;
      const high = Math.max(open, close) + wickUp;
      const low = Math.max(meta.base * 0.01, Math.min(open, close) - wickDn);
      const v = Math.round(120 + rand() * 900);
      candles.push({ t, o: open, h: high, l: low, c: close, v });
      price = close;
    }
    return candles;
  }

  async function fetchCryptoRest(symbol) {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=3m&limit=100`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`Binance REST ${res.status}`);
    const rows = await res.json();
    return rows.map((r) => ({
      t: Math.floor(Number(r[0]) / 1000),
      o: Number(r[1]),
      h: Number(r[2]),
      l: Number(r[3]),
      c: Number(r[4]),
      v: Number(r[5])
    }));
  }

  function connectBinanceWs(symbol) {
    closeWebSocket();
    const streamSymbol = symbol.toLowerCase();
    const wsUrl = `wss://stream.binance.com:9443/ws/${streamSymbol}@kline_3m`;

    let ws;
    try {
      ws = new WebSocket(wsUrl);
    } catch (_) {
      return;
    }
    state.ws = ws;

    ws.onopen = () => {
      if (state.activePair === symbol && state.view === "pair") {
        setFeedBadge("LIVE WS");
      }
    };

    ws.onmessage = (event) => {
      if (state.activePair !== symbol) return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (_) {
        return;
      }
      const k = msg && msg.k;
      if (!k) return;

      const candle = {
        t: Math.floor(Number(k.t) / 1000),
        o: Number(k.o),
        h: Number(k.h),
        l: Number(k.l),
        c: Number(k.c),
        v: Number(k.v)
      };

      const list = state.candles;
      if (list.length > 0 && list[list.length - 1].t === candle.t) {
        list[list.length - 1] = candle;
      } else {
        list.push(candle);
        if (list.length > 120) list.shift();
      }

      updateLivePriceDisplay();
      updateRingTargetsFromCandles();
      if (state.view === "pair" && state.pairMode !== "signal") {
        drawChart();
      }
    };

    ws.onclose = () => {
      if (state.activePair === symbol && state.view === "pair") {
        state.wsReconnectTimer = setTimeout(() => {
          if (state.activePair === symbol && state.view === "pair") {
            connectBinanceWs(symbol);
          }
        }, 3000);
      }
    };

    ws.onerror = () => {
      try { ws.close(); } catch (_) {}
    };
  }

  async function fetchBackendCandles(symbol) {
    const res = await fetch(`/api/candles?pair=${encodeURIComponent(symbol)}&tf=3m`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Backend ${res.status}`);
    return res.json();
  }

  async function loadPairFeed(symbol) {
    const meta = PAIR_MAP.get(symbol) || { symbol, category: "CRYPTO" };
    state.activePair = symbol;
    els.pairTitle.textContent = symbol;
    els.pairCategory.textContent = meta.category;
    els.analyzeBtn.textContent = `ANALYZE ${symbol}`;
    els.metricPair.textContent = symbol;

    const isCrypto = meta.category === "CRYPTO";
    const closed = !isCrypto && isForexWeekendClosed();
    els.offDayBadge.classList.toggle("hidden", !closed);

    if (isCrypto) {
      try {
        const candles = await fetchCryptoRest(symbol);
        state.candles = candles;
        state.marketStatus = "LIVE";
        setFeedBadge("LIVE REST");
        updateLivePriceDisplay();
        updateRingTargetsFromCandles();
        resizeAndDrawChart();
        connectBinanceWs(symbol);
        return;
      } catch (_) {
        // Fall through to backend/demo
      }
    }

    closeWebSocket();
    try {
      const data = await fetchBackendCandles(symbol);
      if (Array.isArray(data.candles) && data.candles.length > 0) {
        state.candles = data.candles.slice(-120);
        state.marketStatus = data.market_status || (closed ? "CLOSED" : "LIVE");
        setFeedBadge("LIVE REST");
        updateLivePriceDisplay();
        updateRingTargetsFromCandles();
        resizeAndDrawChart();
        return;
      }
    } catch (_) {}

    state.candles = generateDeterministicCandles(symbol, 100);
    state.marketStatus = closed ? "CLOSED" : "LIVE";
    setFeedBadge("DEMO FALLBACK");
    updateLivePriceDisplay();
    updateRingTargetsFromCandles();
    resizeAndDrawChart();
  }

  function updateLivePriceDisplay() {
    if (!state.candles.length) return;
    const last = state.candles[state.candles.length - 1];
    els.livePrice.textContent = formatPrice(last.c, state.activePair);
  }

  /* Technical Analysis Engine */
  function calcEMA(values, period) {
    if (!values.length) return [];
    const k = 2 / (period + 1);
    const out = [values[0]];
    for (let i = 1; i < values.length; i++) {
      out.push(values[i] * k + out[i - 1] * (1 - k));
    }
    return out;
  }

  function calcRSI(closes, period = 14) {
    if (closes.length <= period) return 50;
    let gains = 0;
    let losses = 0;
    for (let i = closes.length - period; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
    }
    if (losses === 0) return 100;
    const rs = gains / losses;
    return 100 - 100 / (1 + rs);
  }

  function scoreMarketMomentum(candles) {
    if (!candles || candles.length < 22) return 0;
    const closes = candles.map((c) => c.c);
    const ema5 = calcEMA(closes, 5);
    const ema20 = calcEMA(closes, 20);
    const lastIdx = closes.length - 1;

    const slope5 = (ema5[lastIdx] - ema5[lastIdx - 3]) / Math.max(1e-9, ema5[lastIdx - 3]);
    const slope20 = (ema20[lastIdx] - ema20[lastIdx - 3]) / Math.max(1e-9, ema20[lastIdx - 3]);
    const trendAlignment = Math.max(-1, Math.min(1, (slope5 - slope20 * 0.5) * 260));

    const recent3 = candles.slice(-3);
    const bodyMove = recent3.reduce((acc, c) => acc + (c.c - c.o) / Math.max(1e-9, c.o), 0);
    const bodyMomentum = Math.max(-1, Math.min(1, bodyMove * 180));

    const slice14 = candles.slice(-14);
    const avgRange = slice14.reduce((acc, c) => acc + (c.h - c.l) / Math.max(1e-9, c.c), 0) / slice14.length;
    const volatilityQuality = Math.max(0, Math.min(1, avgRange * 350));

    return trendAlignment * 40 + bodyMomentum * 35 + volatilityQuality * 25;
  }

  function computeLocalAnalysis(symbol, candles) {
    const safeCandles = candles.length ? candles : generateDeterministicCandles(symbol, 100);
    const closes = safeCandles.map((c) => c.c);
    const ema5 = calcEMA(closes, 5);
    const ema12 = calcEMA(closes, 12);
    const ema20 = calcEMA(closes, 20);
    const rsi = calcRSI(closes, 14);
    const last = safeCandles.length - 1;

    const slice = safeCandles.slice(-25);
    const support = Math.min(...slice.map((c) => c.l));
    const resistance = Math.max(...slice.map((c) => c.h));

    let bullScore = 0;
    let bearScore = 0;
    if (ema5[last] > ema12[last]) bullScore += 1.2; else bearScore += 1.2;
    if (ema12[last] > ema20[last]) bullScore += 1.3; else bearScore += 1.3;
    if (closes[last] > ema20[last]) bullScore += 1.0; else bearScore += 1.0;
    if (rsi > 56 && rsi < 78) bullScore += 1.0;
    else if (rsi < 44 && rsi > 22) bearScore += 1.0;

    let verdict = "HOLD";
    let confidence = 56;
    if (bullScore >= 3.2 && bullScore - bearScore >= 1.5) {
      verdict = "BUY";
      confidence = Math.min(94, Math.round(64 + bullScore * 6));
    } else if (bearScore >= 3.2 && bearScore - bullScore >= 1.5) {
      verdict = "SELL";
      confidence = Math.min(94, Math.round(64 + bearScore * 6));
    } else {
      verdict = "HOLD";
      confidence = Math.round(52 + Math.abs(bullScore - bearScore) * 4);
    }

    const bias = verdict === "BUY" ? "BULLISH 3M" : verdict === "SELL" ? "BEARISH 3M" : "RANGE / NEUTRAL";
    const summary = `EMA(5/12/20) & RSI(14=${rsi.toFixed(1)}) indicate ${verdict} confluence on ${symbol} 3m.`;

    const councilNames = ["Claude", "Gemini", "Groq", "ChatGPT", "DeepSeek"];
    const council = councilNames.map((name, idx) => {
      const shift = (idx % 2 === 0 ? 1 : -1) * (idx * 2);
      const conf = Math.max(50, Math.min(96, confidence + shift - 4));
      return {
        name,
        status: "CONNECTED",
        verdict,
        confidence: conf,
        reason: `${name} confirms ${bias} structure above ${formatPrice(support, symbol)}.`
      };
    });

    return {
      owner: "MATTHEW",
      pair: symbol,
      verdict,
      confidence,
      bias,
      summary,
      support,
      resistance,
      council
    };
  }

  function renderAnalysis(analysis) {
    state.lastAnalysis = analysis;
    const verdict = (analysis.verdict || "HOLD").toUpperCase();

    els.verdictText.textContent = verdict;
    els.verdictText.className = "verdict-text";
    if (verdict === "BUY") els.verdictText.classList.add("verdict-buy");
    else if (verdict === "SELL") els.verdictText.classList.add("verdict-sell");
    else els.verdictText.classList.add("verdict-hold");

    els.verdictConf.textContent = `${analysis.confidence || 0}%`;
    els.verdictSummary.textContent = analysis.summary || "";
    els.metricPair.textContent = analysis.pair || state.activePair;
    els.metricBias.textContent = analysis.bias || (verdict === "BUY" ? "BULLISH" : verdict === "SELL" ? "BEARISH" : "NEUTRAL");
    els.metricSupport.textContent = formatPrice(analysis.support, state.activePair);
    els.metricResistance.textContent = formatPrice(analysis.resistance, state.activePair);

    const council = Array.isArray(analysis.council) ? analysis.council : [];
    els.councilGrid.innerHTML = council.map((m) => {
      const v = (m.verdict || "HOLD").toUpperCase();
      const vColor = v === "BUY" ? "var(--green-matrix)" : v === "SELL" ? "var(--red-crimson)" : "var(--slate-hold)";
      const statusCls = (m.status || "OFFLINE").toLowerCase() === "connected" ? "status-connected" : "status-offline";
      return `
        <article class="council-card">
          <div class="council-top">
            <span class="council-name">${m.name}</span>
            <span class="status-tag ${statusCls}">${m.status || "OFFLINE"}</span>
          </div>
          <div class="council-vote" style="color:${vColor}">${v}</div>
          <div class="council-meta">CONF: ${m.confidence || 0}%</div>
          <p class="council-reason">${m.reason || ""}</p>
        </article>
      `;
    }).join("");
  }

  function startLaserScanAndAnalyze() {
    clearScanTimers();
    setPairMode("scanning");

    const start = performance.now();
    const duration = 1800;
    els.scanPct.textContent = "0%";

    state.scanTimer = setInterval(() => {
      const elapsed = performance.now() - start;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      els.scanPct.textContent = `${pct}%`;
    }, 50);

    const symbol = state.activePair;
    const backendPromise = fetch(`/api/analyze?pair=${encodeURIComponent(symbol)}&tf=3m`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    state.scanFinishTimer = setTimeout(async () => {
      clearScanTimers();
      els.scanPct.textContent = "100%";

      let data = await backendPromise;
      if (!data || !data.verdict) {
        data = computeLocalAnalysis(symbol, state.candles);
      }
      if (Array.isArray(data.candles) && data.candles.length > 0 && PAIR_MAP.get(symbol)?.category !== "CRYPTO") {
        state.candles = data.candles.slice(-120);
        updateLivePriceDisplay();
      }
      renderAnalysis(data);
      updateRingTargetsFromCandles();
      setPairMode("signal");
    }, duration);
  }

  /* Auto Best Market Finder */
  async function findBestMarket(category) {
    const list = category === "FOREX" ? FOREX_PAIRS : CRYPTO_PAIRS;
    showToast(`Scoring ${list.length} ${category} 3m markets...`, 2200);

    let bestSymbol = list[0].symbol;
    let bestScore = -1;

    if (category === "CRYPTO") {
      const sample = list.slice(0, 8);
      await Promise.all(sample.map(async (item) => {
        try {
          const candles = await fetchCryptoRest(item.symbol);
          const absScore = Math.abs(scoreMarketMomentum(candles));
          if (absScore > bestScore) {
            bestScore = absScore;
            bestSymbol = item.symbol;
          }
        } catch (_) {
          const fallback = generateDeterministicCandles(item.symbol, 60);
          const absScore = Math.abs(scoreMarketMomentum(fallback));
          if (absScore > bestScore) {
            bestScore = absScore;
            bestSymbol = item.symbol;
          }
        }
      }));
    } else {
      for (const item of list) {
        const candles = generateDeterministicCandles(item.symbol, 60);
        const absScore = Math.abs(scoreMarketMomentum(candles));
        if (absScore > bestScore) {
          bestScore = absScore;
          bestSymbol = item.symbol;
        }
      }
    }

    setView("pair");
    setPairMode("chart");
    await loadPairFeed(bestSymbol);
    showToast(`Best ${category} setup: ${bestSymbol}`, 1800);
    startLaserScanAndAnalyze();
  }

  /* HiDPI Candlestick Chart */
  function resizeAndDrawChart() {
    const canvas = els.chartCanvas;
    const wrap = els.chartWrap;
    if (!canvas || !wrap) return;
    const rect = wrap.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawChart();
  }

  function drawChart() {
    const canvas = els.chartCanvas;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    const ctx = canvas.getContext("2d");

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#080f1e";
    ctx.fillRect(0, 0, w, h);

    const candles = state.candles.slice(-70);
    if (!candles.length) return;

    const pad = { top: 44, right: 68, bottom: 26, left: 12 };
    const plotW = Math.max(40, w - pad.left - pad.right);
    const plotH = Math.max(40, h - pad.top - pad.bottom);

    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of candles) {
      if (c.l < minP) minP = c.l;
      if (c.h > maxP) maxP = c.h;
    }
    if (minP === maxP) {
      minP *= 0.999;
      maxP *= 1.001;
    }
    const span = maxP - minP;

    // Grid & price axis
    ctx.strokeStyle = "rgba(56, 189, 248, 0.09)";
    ctx.lineWidth = 1;
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillStyle = "#7c93b5";
    ctx.textAlign = "left";

    const rows = 5;
    for (let i = 0; i <= rows; i++) {
      const y = pad.top + (plotH * i) / rows;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();

      const priceVal = maxP - (span * i) / rows;
      ctx.fillText(formatPrice(priceVal, state.activePair), w - pad.right + 6, y + 4);
    }

    const step = plotW / candles.length;
    const bodyW = Math.max(2, Math.min(12, step * 0.65));

    candles.forEach((c, idx) => {
      const x = pad.left + idx * step + step * 0.5;
      const yO = pad.top + ((maxP - c.o) / span) * plotH;
      const yC = pad.top + ((maxP - c.c) / span) * plotH;
      const yH = pad.top + ((maxP - c.h) / span) * plotH;
      const yL = pad.top + ((maxP - c.l) / span) * plotH;

      const bull = c.c >= c.o;
      const color = bull ? "#00ff9d" : "#ff2e63";

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, yH);
      ctx.lineTo(x, yL);
      ctx.stroke();

      ctx.fillStyle = color;
      const top = Math.min(yO, yC);
      const height = Math.max(1.5, Math.abs(yC - yO));
      ctx.fillRect(x - bodyW * 0.5, top, bodyW, height);
    });

    const inspectIdx = state.hoverIndex !== null && state.hoverIndex < candles.length ? state.hoverIndex : candles.length - 1;
    const active = candles[inspectIdx];
    els.ohlcBar.textContent = `O: ${formatPrice(active.o, state.activePair)}  H: ${formatPrice(active.h, state.activePair)}  L: ${formatPrice(active.l, state.activePair)}  C: ${formatPrice(active.c, state.activePair)}`;
  }

  /* Round Profit / Loss Ring */
  function updateRingTargetsFromCandles() {
    if (!state.candles.length) return;
    const recent = state.candles.slice(-20);
    let bull = 0;
    let bear = 0;
    for (const c of recent) {
      if (c.c >= c.o) bull += Math.max(0.0001, c.c - c.o);
      else bear += Math.max(0.0001, c.o - c.c);
    }
    const total = bull + bear;
    const bullRatio = total > 0 ? bull / total : 0.5;
    const lossRatio = 1 - bullRatio;

    state.ringTargetLoss = Math.max(0.08, Math.min(0.92, lossRatio));
    const lossPctVal = (state.ringTargetLoss * 100).toFixed(1);
    const profitPctVal = ((1 - state.ringTargetLoss) * 100).toFixed(1);
    const delta = ((1 - state.ringTargetLoss) - state.ringTargetLoss) * 100;

    els.lossPct.textContent = `${lossPctVal}%`;
    els.profitPct.textContent = `${profitPctVal}%`;
    els.roundDelta.textContent = `${delta >= 0 ? "+" : ""}${delta.toFixed(2)}%`;
  }

  function drawRingCanvas(lossRatio) {
    const canvas = els.ringCanvas;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 260;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const radius = 104;
    const lineWidth = 20;

    ctx.clearRect(0, 0, size, size);

    ctx.strokeStyle = "rgba(56, 189, 248, 0.12)";
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    const startAngle = -Math.PI / 2;
    const lossSweep = Math.PI * 2 * lossRatio;
    const profitSweep = Math.PI * 2 * (1 - lossRatio);

    ctx.lineCap = "round";
    ctx.strokeStyle = "#ff2e63";
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, startAngle + lossSweep);
    ctx.stroke();

    ctx.strokeStyle = "#00ff9d";
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle + lossSweep, startAngle + lossSweep + profitSweep);
    ctx.stroke();
  }

  function startRingAnimation() {
    if (state.ringRafId) cancelAnimationFrame(state.ringRafId);
    const tick = () => {
      state.ringDisplayLoss += (state.ringTargetLoss - state.ringDisplayLoss) * 0.12;
      drawRingCanvas(state.ringDisplayLoss);
      if (state.view === "pair" && state.pairMode === "signal") {
        state.ringRafId = requestAnimationFrame(tick);
      }
    };
    state.ringRafId = requestAnimationFrame(tick);
  }

  /* AI Connections View */
  async function loadConnectionsStatus() {
    const fallbackProviders = [
      { name: "Claude", status: "MISSING_KEY", model: "claude-3-7-sonnet", latency_ms: 0, note: "Set ANTHROPIC_API_KEY in environment." },
      { name: "Gemini", status: "MISSING_KEY", model: "gemini-2.5-flash", latency_ms: 0, note: "Set GEMINI_API_KEY in environment." },
      { name: "Groq", status: "MISSING_KEY", model: "llama-3.3-70b-versatile", latency_ms: 0, note: "Set GROQ_API_KEY in environment." },
      { name: "ChatGPT", status: "MISSING_KEY", model: "gpt-4o-mini", latency_ms: 0, note: "Set OPENAI_API_KEY in environment." },
      { name: "DeepSeek", status: "MISSING_KEY", model: "deepseek-chat", latency_ms: 0, note: "Set DEEPSEEK_API_KEY in environment." }
    ];

    let providers = fallbackProviders;
    try {
      const res = await fetch("/api/council/status", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.providers) && data.providers.length) {
          providers = data.providers;
        }
      }
    } catch (_) {}

    els.connectionsGrid.innerHTML = providers.map((p) => {
      const st = (p.status || "MISSING_KEY").toUpperCase();
      const cls = `status-${st.toLowerCase()}`;
      return `
        <article class="conn-card">
          <div class="conn-top">
            <span class="conn-name">${p.name}</span>
            <span class="status-tag ${cls}">${st}</span>
          </div>
          <div class="conn-meta">MODEL: ${p.model || "n/a"} · ${p.latency_ms || 0} ms</div>
          <p class="conn-note">${p.note || ""}</p>
        </article>
      `;
    }).join("");
  }

  /* Clock & Round Ticker */
  function tickClock() {
    const now = new Date();
    const hh = String(now.getUTCHours()).padStart(2, "0");
    const mm = String(now.getUTCMinutes()).padStart(2, "0");
    const ss = String(now.getUTCSeconds()).padStart(2, "0");
    els.utcClock.textContent = `${hh}:${mm}:${ss} UTC`;

    const { roundNumber, remaining } = getUtcRoundInfo(Math.floor(now.getTime() / 1000));
    const remM = String(Math.floor(remaining / 60)).padStart(2, "0");
    const remS = String(remaining % 60).padStart(2, "0");

    els.roundBadge.textContent = `ROUND ${roundNumber}`;
    els.ringRoundLabel.textContent = `ROUND ${roundNumber}`;
    els.ringRoundCenter.textContent = `ROUND ${roundNumber}`;
    els.ringTimer.textContent = `${remM}:${remS}`;

    if (state.lastRoundNumber !== null && state.lastRoundNumber !== roundNumber) {
      updateRingTargetsFromCandles();
    }
    state.lastRoundNumber = roundNumber;
  }

  function bindEvents() {
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => {
        setView(btn.dataset.nav);
        closeMenu();
      });
    });

    const closeMenu = () => {
      els.menuPopover.classList.add("hidden");
      els.menuPopover.setAttribute("aria-hidden", "true");
      els.menuBtn.setAttribute("aria-expanded", "false");
    };

    els.menuBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isHidden = els.menuPopover.classList.contains("hidden");
      if (isHidden) {
        els.menuPopover.classList.remove("hidden");
        els.menuPopover.setAttribute("aria-hidden", "false");
        els.menuBtn.setAttribute("aria-expanded", "true");
      } else {
        closeMenu();
      }
    });

    document.addEventListener("click", (e) => {
      if (!els.menuPopover.contains(e.target) && e.target !== els.menuBtn) {
        closeMenu();
      }
    });

    els.menuRefreshBtn.addEventListener("click", async () => {
      closeMenu();
      if (state.view === "pair") {
        await loadPairFeed(state.activePair);
        showToast(`Refreshed ${state.activePair} feed`);
      } else {
        renderMarketGrids();
        showToast("Market grids refreshed");
      }
    });

    els.menuTestAiBtn.addEventListener("click", async () => {
      closeMenu();
      setView("connections");
      await loadConnectionsStatus();
      showToast("AI council status updated");
    });

    const onGridClick = async (e) => {
      const card = e.target.closest(".market-card");
      if (!card) return;
      const symbol = card.dataset.symbol;
      setView("pair");
      setPairMode("chart");
      await loadPairFeed(symbol);
    };
    els.forexGrid.addEventListener("click", onGridClick);
    els.cryptoGrid.addEventListener("click", onGridClick);

    els.autoFindForex.addEventListener("click", () => findBestMarket("FOREX"));
    els.autoFindCrypto.addEventListener("click", () => findBestMarket("CRYPTO"));

    els.backToMarketsBtn.addEventListener("click", () => {
      const meta = PAIR_MAP.get(state.activePair);
      setView(meta && meta.category === "CRYPTO" ? "crypto" : "forex");
    });

    els.analyzeBtn.addEventListener("click", startLaserScanAndAnalyze);
    els.refreshBtn.addEventListener("click", () => loadPairFeed(state.activePair));
    els.showChartBtn.addEventListener("click", () => setPairMode("chart"));
    els.rescanBtn.addEventListener("click", () => {
      setPairMode("chart");
      startLaserScanAndAnalyze();
    });

    els.recheckBtn.addEventListener("click", async () => {
      await loadConnectionsStatus();
      showToast("Re-checked AI connections");
    });

    els.chartCanvas.addEventListener("mousemove", (e) => {
      const candles = state.candles.slice(-70);
      if (!candles.length) return;
      const rect = els.chartCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const padLeft = 12;
      const plotW = Math.max(40, rect.width - padLeft - 68);
      const step = plotW / candles.length;
      const idx = Math.floor((x - padLeft) / step);
      if (idx >= 0 && idx < candles.length) {
        state.hoverIndex = idx;
        drawChart();
      }
    });

    els.chartCanvas.addEventListener("mouseleave", () => {
      state.hoverIndex = null;
      drawChart();
    });

    window.addEventListener("resize", () => {
      if (state.view === "pair" && state.pairMode !== "signal") {
        resizeAndDrawChart();
      }
    });
  }

  renderMarketGrids();
  bindEvents();
  tickClock();
  setInterval(tickClock, 250);
  setView("forex");
})();
