(() => {
  "use strict";

  const PAIRS = [
    ["EURUSD", "EUR/USD", "Forex"], ["GBPUSD", "GBP/USD", "Forex"],
    ["USDJPY", "USD/JPY", "Forex"], ["USDCHF", "USD/CHF", "Forex"],
    ["USDCAD", "USD/CAD", "Forex"], ["AUDUSD", "AUD/USD", "Forex"],
    ["NZDUSD", "NZD/USD", "Forex"], ["EURGBP", "EUR/GBP", "Forex"],
    ["EURJPY", "EUR/JPY", "Forex"], ["GBPJPY", "GBP/JPY", "Forex"],
    ["XAUUSD", "XAU/USD", "Gold"],  ["XAGUSD", "XAG/USD", "Silver"]
  ];

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v || "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

  let state = {
    pair: "EURUSD",
    tf: "15min",
    candles: [],
    activeSignal: null,
    history: [],
    timer: null
  };

  function updateClock() {
    const f = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true
    });
    $("dhakaClock").textContent = `${f.format(new Date()).toUpperCase()} BST`;
  }

  function switchView(id) {
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("is-active", v.id === id));
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.view === id));
    if (id === "viewConnections") loadConnections();
  }

  function renderMarkets() {
    $("pairGrid").innerHTML = PAIRS.map(([sym, label, tag]) => `
      <button type="button" class="pair-card" data-sym="${sym}">
        <div class="pair-name">${label}</div>
        <div class="pair-tag">${tag} • Auto Signal</div>
      </button>
    `).join("");
    document.querySelectorAll(".pair-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.pair = btn.dataset.sym;
        switchView("viewChart");
        fetchMarket();
      });
    });
  }

  async function fetchMarket() {
    const pairLabel = (PAIRS.find((p) => p[0] === state.pair) || [state.pair, state.pair])[1];
    $("wsPair").textContent = pairLabel;
    $("chartLabel").textContent = `${pairLabel} • ${state.tf.toUpperCase()}`;

    try {
      const res = await fetch(`/api/market?pair=${state.pair}&tf=${state.tf}`, { cache: "no-store" });
      const data = await res.json();
      state.candles = data.candles || [];
      state.activeSignal = data.active_signal;
      state.history = data.history || [];

      if (data.weekend_closed) {
        $("marketStatusBadge").textContent = "WEEKEND CLOSED";
        $("marketStatusBadge").className = "badge badge-red";
      } else {
        $("marketStatusBadge").textContent = "LIVE FEED";
        $("marketStatusBadge").className = "badge badge-blue";
      }

      if (data.error || !state.candles.length) {
        $("wsPrice").textContent = "--";
        $("wsMeta").textContent = data.error || "No live data available.";
        $("feedBadge").textContent = "NO DATA";
        $("feedBadge").className = "badge badge-red";
      } else {
        const digits = state.pair.includes("JPY") || state.pair === "XAUUSD" ? 2 : 5;
        $("wsPrice").textContent = Number(data.current_price).toFixed(digits);
        $("wsMeta").textContent = `Updated ${data.data_age_sec}s ago • Spread ~${data.spread_pips} pips`;
        $("feedBadge").textContent = "LIVE";
        $("feedBadge").className = "badge badge-green";
      }

      drawChart(data.active_signal, data.current_price);
      renderActiveTrade(data.active_signal, data.current_price, data.pip_size, data.pip_val_001);
      renderSummaryAndHistory();
    } catch (_e) {
      $("wsMeta").textContent = "Server connection error.";
    }
  }

  function drawChart(sig, currentPrice) {
    const canvas = $("candleCanvas");
    const ctx = canvas.getContext("2d");
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);

    if (!state.candles.length) {
      ctx.fillStyle = "#64748B";
      ctx.font = "bold 18px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("No live candle data", w / 2, h / 2);
      return;
    }

    const slice = state.candles.slice(-40);
    let maxP = Math.max(...slice.map((c) => c.high));
    let minP = Math.min(...slice.map((c) => c.low));
    if (sig) {
      maxP = Math.max(maxP, sig.sl, sig.tp2, sig.entry);
      minP = Math.min(minP, sig.sl, sig.tp2, sig.entry);
    }
    const pad = (maxP - minP) * 0.1 || 0.001;
    const top = maxP + pad, bot = minP - pad;
    const toY = (p) => h - 30 - ((p - bot) / (top - bot)) * (h - 60);

    // Subtle gridlines
    ctx.strokeStyle = "#F1F5F9";
    ctx.lineWidth = 1;
    for (let i = 1; i <= 4; i++) {
      const y = (h / 5) * i;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w - 90, y); ctx.stroke();
    }

    // Candles
    const slot = (w - 110) / slice.length;
    const bodyW = Math.max(4, slot * 0.62);
    slice.forEach((c, i) => {
      const x = 16 + i * slot + slot / 2;
      const bull = c.close >= c.open;
      ctx.strokeStyle = ctx.fillStyle = bull ? "#10B981" : "#EF4444";
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(x, toY(c.high)); ctx.lineTo(x, toY(c.low)); ctx.stroke();
      const y1 = toY(c.open), y2 = toY(c.close);
      ctx.fillRect(x - bodyW / 2, Math.min(y1, y2), bodyW, Math.max(2, Math.abs(y2 - y1)));
    });

    // Horizontal lines for Entry, SL, TP1, TP2
    const drawLine = (price, label, color) => {
      const y = toY(price);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w - 90, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.font = "bold 12px system-ui";
      ctx.textAlign = "left";
      ctx.fillText(label, w - 84, y + 4);
      ctx.restore();
    };

    if (sig) {
      drawLine(sig.entry, `ENTRY`, "#2563EB");
      drawLine(sig.tp1, `TP1`, "#10B981");
      drawLine(sig.tp2, `TP2`, "#10B981");
      drawLine(sig.sl, `SL`, "#EF4444");
    } else if (currentPrice) {
      drawLine(currentPrice, `NOW`, "#2563EB");
    }
  }

  function renderActiveTrade(sig, price, pipSize, pipVal) {
    const box = $("activeTradeBox");
    if (!sig || !price) {
      box.innerHTML = `<div class="empty-msg">No active automated signal right now.</div>`;
      return;
    }
    const diff = sig.direction === "BUY" ? (price - sig.entry) : (sig.entry - price);
    const pips = diff / (pipSize || 0.0001);
    const usd = pips * (pipVal || 0.1);
    const cls = usd >= 0 ? "profit" : "loss";
    const sign = usd >= 0 ? "+" : "";
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong>Round ${sig.round_num} • ${sig.direction}</strong>
        <span class="${cls}" style="font-size:1.15rem;">${sign}$${usd.toFixed(2)} (${sign}${pips.toFixed(1)} pips)</span>
      </div>
      <div style="font-size:0.78rem;color:#64748B;">
        Entry: ${sig.entry} • SL: ${sig.sl} • TP1: ${sig.tp1} • TP2: ${sig.tp2}
      </div>
      <div style="font-size:0.76rem;color:#2563EB;margin-top:6px;">${esc(sig.reason)}</div>
    `;
  }

  function renderSummaryAndHistory() {
    const rows = state.history;
    const wins = rows.filter((r) => r.status === "TP1 HIT" || r.status === "TP2 WIN").length;
    const losses = rows.filter((r) => r.status === "SL LOSS").length;
    const netUsd = rows.reduce((s, r) => s + Number(r.usd_pnl || 0), 0);
    $("kpiTotal").textContent = rows.length;
    $("kpiWL").textContent = `${wins} / ${losses}`;
    $("kpiRate").textContent = `${wins + losses ? Math.round((wins / (wins + losses)) * 100) : 0}%`;
    $("kpiUsd").textContent = `${netUsd >= 0 ? "+" : ""}$${netUsd.toFixed(2)}`;
    $("kpiUsd").className = netUsd >= 0 ? "profit" : "loss";

    if (!rows.length) {
      $("historyBody").innerHTML = `<tr><td colspan="5" class="empty-msg">No signals recorded yet.</td></tr>`;
      return;
    }
    $("historyBody").innerHTML = rows.map((r) => `
      <tr>
        <td>${esc(r.time_text)}</td>
        <td>Round ${r.round_num}</td>
        <td class="${r.direction === "BUY" ? "profit" : "loss"}">${esc(r.direction)}</td>
        <td>${esc(r.status)}</td>
        <td class="${r.usd_pnl >= 0 ? "profit" : "loss"}">${r.usd_pnl >= 0 ? "+" : ""}$${Number(r.usd_pnl).toFixed(2)}</td>
      </tr>
    `).join("");
  }

  async function loadConnections() {
    try {
      const res = await fetch("/api/council/status", { cache: "no-store" });
      const data = await res.json();
      $("connectionsList").innerHTML = (data.models || []).map((m) => `
        <div class="conn-item">
          <strong>${esc(m.name)}</strong>
          <span class="badge ${m.status === "KEY FOUND" ? "badge-green" : "badge-gray"}">${esc(m.status)}</span>
        </div>
      `).join("");
    } catch (_e) {
      $("connectionsList").innerHTML = `<div class="empty-msg">Could not load AI status.</div>`;
    }
  }

  document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
  $("backBtn").addEventListener("click", () => switchView("viewMarkets"));
  document.querySelectorAll(".tf-btn").forEach((b) => {
    b.addEventListener("click", () => {
      document.querySelectorAll(".tf-btn").forEach((x) => x.classList.remove("is-active"));
      b.classList.add("is-active");
      state.tf = b.dataset.tf;
      fetchMarket();
    });
  });

  renderMarkets();
  updateClock();
  setInterval(updateClock, 1000);
})();