(() => {
    "use strict";
    const TFS = { "1m": [60, 15], "2m": [120, 20], "3m": [180, 30], "5m": [300, 45], "10m": [600, 60] };
    const FOREX = "XAUUSD XAGUSD WTIUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD EURGBP EURJPY GBPJPY AUDJPY EURAUD EURCHF CADJPY CHFJPY".split(" ");
    const CRYPTO = "BTC ETH SOL TRX NEAR BNB XRP ADA DOGE AVAX LINK DOT LTC BCH ATOM UNI APT SUI".split(" ").map((s) => s + "USDT");
    const KEY = "nexora.history";
    const $ = (id) => document.getElementById(id);
    const now = () => Date.now() / 1000;
    const esc = (v) => String(v).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
    const state = { pair: "BTCUSDT", cat: "CRYPTO", tf: "1m", rows: [], source: "", off: false, gen: 0, busy: false, settling: false, result: null };
    let socket = null;
    let history = load();

    function load() {
        try {
            const data = JSON.parse(localStorage.getItem(KEY));
            return Array.isArray(data) ? data : [];
        } catch (e) {
            return [];
        }
    }
    function save() {
        try {
            localStorage.setItem(KEY, JSON.stringify(history.slice(0, 100)));
        } catch (e) {
            console.warn("History could not be saved", e);
        }
    }
    const active = () => history.find((t) => t.status === "OPEN");
    // Binance has no 2m or 10m interval, so those are built from 1m candles.
    const baseTf = (tf) => (tf === "2m" || tf === "10m" ? "1m" : tf);

    function bucket(rows, sec) {
        const out = [];
        for (const r of rows) {
            const t = r.t - (r.t % sec);
            const last = out[out.length - 1];
            if (last && last.t === t) {
                last.h = Math.max(last.h, r.h);
                last.l = Math.min(last.l, r.l);
                last.c = r.c;
            } else {
                out.push({ t, o: r.o, h: r.h, l: r.l, c: r.c });
            }
        }
        return out;
    }
    async function getJson(url, options) {
        const res = await fetch(url, options);
        if (!res.ok) {
            throw new Error("HTTP " + res.status);
        }
        return res.json();
    }
    async function fetchCandles(pair, cat, tf, start) {
        if (cat === "FOREX") {
            return getJson(`/api/candles?pair=${pair}&tf=${tf}&cat=FOREX`);
        }
        const from = start ? `&startTime=${start * 1000}` : "";
        const data = await getJson(`https://api.binance.com/api/v3/klines?symbol=${pair}&interval=${baseTf(tf)}&limit=1000${from}`);
        const candles = data.map((k) => ({ t: k[0] / 1000, o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
        return { source: "LIVE", off: false, candles };
    }

    async function refresh(gen) {
        try {
            const data = await fetchCandles(state.pair, state.cat, state.tf);
            if (gen !== state.gen) {
                return;
            }
            Object.assign(state, { rows: data.candles, source: data.source, off: data.off });
            draw();
        } catch (e) {
            if (gen === state.gen) {
                state.source = "OFFLINE";
                draw();
            }
        }
    }
    function connect(gen) {
        if (gen !== state.gen || state.cat !== "CRYPTO") {
            return;
        }
        socket = new WebSocket(`wss://stream.binance.com:9443/ws/${state.pair.toLowerCase()}@kline_${baseTf(state.tf)}`);
        socket.onmessage = (event) => {
            const k = JSON.parse(event.data).k;
            if (gen !== state.gen || !k || !state.rows.length) {
                return;
            }
            const row = { t: k.t / 1000, o: +k.o, h: +k.h, l: +k.l, c: +k.c };
            if (state.rows[state.rows.length - 1].t === row.t) {
                state.rows[state.rows.length - 1] = row;
            } else {
                state.rows.push(row);
            }
            state.source = "LIVE";
            draw();
        };
        socket.onclose = () => {
            if (gen === state.gen) {
                setTimeout(() => {
                    refresh(gen);
                    connect(gen);
                }, 3000);
            }
        };
    }
    function select(pair, cat, tf) {
        state.gen += 1;
        if (socket) {
            socket.close();
            socket = null;
        }
        Object.assign(state, { pair, cat, tf, rows: [], source: "LOADING", off: false, result: null });
        const gen = state.gen;
        draw();
        refresh(gen).then(() => connect(gen));
        render();
    }

    const series = () => bucket(state.rows, TFS[state.tf][0]).slice(-40);
    function draw() {
        const rows = series();
        const last = rows[rows.length - 1];
        $("price").textContent = last ? last.c.toPrecision(7) : "--";
        $("feed").textContent = state.source === "DEMO" ? "DEMO data, not real prices" : state.source;
        const tick = $("tick");
        tick.style.background = state.source === "LIVE" ? "var(--bull)" : "var(--hold)";
        if (!last) {
            $("chart").innerHTML = "";
            return;
        }
        const min = Math.min(...rows.map((r) => r.l));
        const span = Math.max(...rows.map((r) => r.h)) - min || 1;
        const y = (v) => 135 - ((v - min) / span) * 130;
        $("chart").innerHTML = rows.map((r, i) => {
            const x = i * 8 + 4;
            const color = r.c >= r.o ? "var(--bull)" : "var(--bear)";
            return `<path stroke="${color}" d="M${x} ${y(r.h)}V${y(r.l)}"/><path stroke="${color}" stroke-width="5" d="M${x} ${y(r.o)}V${y(r.c) + 0.5}"/>`;
        }).join("");
    }
    function blocker() {
        const [sec, gate] = TFS[state.tf];
        const rows = series();
        if (active()) {
            return `Locked: ${active().pair} ${active().tf} is open`;
        }
        if (state.off) {
            return "OFF DAY: market closed";
        }
        if (rows.length < 20 || rows[rows.length - 1].t !== Math.floor(now() / sec) * sec) {
            return "Waiting for current candle";
        }
        return sec - (now() % sec) <= gate ? "Gate closed until next round" : "";
    }
    const clockText = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

    function render() {
        const sec = TFS[state.tf][0];
        const trade = active();
        const here = trade && trade.pair === state.pair && trade.tf === state.tf;
        const shown = here ? trade : state.result;
        const block = blocker();
        $("pairName").textContent = state.pair;
        $("countdown").textContent = "Round " + clockText(sec - (now() % sec));
        $("gate").textContent = block || "Gate open";
        $("analyze").disabled = state.busy || block !== "";
        $("analyze").hidden = state.busy || Boolean(shown);
        $("stage").hidden = state.busy || !shown;
        $("scan").hidden = !state.busy;
        $("again").disabled = state.busy || block !== "";
        document.querySelectorAll("#tfs button").forEach((b) => b.classList.toggle("on", b.textContent === state.tf));
        if (!shown) {
            return;
        }
        const span = TFS[shown.tf][0];
        const left = shown.status === "OPEN" ? Math.max(0, shown.t + span - now()) : 0;
        const rows = series();
        const price = shown.status === "OPEN" ? (rows.length ? rows[rows.length - 1].c : shown.open) : shown.close || shown.open;
        const move = ((price - shown.open) / shown.open) * 100 * (shown.signal === "SELL" ? -1 : 1);
        $("verdict").className = shown.signal;
        $("verdict").textContent = `${shown.signal} | ${shown.agreement}% agreement | ${shown.status}${shown.source === "DEMO" ? " | DEMO" : ""}`;
        $("timeRing").style.strokeDashoffset = 100 - (left / span) * 100;
        $("plRing").style.strokeDashoffset = shown.signal === "HOLD" ? 100 : Math.max(0, 100 - Math.abs(move) * 1000);
        $("plRing").style.stroke = move > 0 ? "var(--bull)" : "var(--bear)";
        $("ringTime").textContent = clockText(left);
        $("ringPl").textContent = shown.signal === "HOLD" ? "no trade" : move.toFixed(3) + "%";
        const html = shown.council.map((m) => `<div class="item ${esc(m.vote)}"><b>${esc(m.model)}: ${esc(m.vote)}</b> <small>${esc(m.source)}. ${esc(m.reason)}</small></div>`).join("");
        if ($("council").innerHTML !== html) {
            $("council").innerHTML = html;
        }
    }
    function renderHistory() {
        const done = history.filter((t) => t.status === "PROFIT" || t.status === "LOSS");
        const wins = done.filter((t) => t.status === "PROFIT").length;
        const real = done.filter((t) => t.source !== "DEMO");
        const rate = real.length ? Math.round((real.filter((t) => t.status === "PROFIT").length / real.length) * 100) : 0;
        $("stats").textContent = `Profit ${wins} | Loss ${done.length - wins} | Live-data win rate ${rate}% of ${real.length}`;
        $("history").innerHTML = history.map((t) => `<div class="item ${esc(t.status)}">${esc(t.pair)} ${esc(t.tf)} ${esc(t.signal)}: <b>${esc(t.status)}</b> ${t.source === "DEMO" ? "(DEMO)" : ""} <small class="num">${new Date(t.t * 1000).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })}</small></div>`).join("") || "<p>No signals yet. Open a pair and press ANALYZE.</p>";
    }

    async function analyze() {
        if (state.busy || blocker()) {
            return;
        }
        const { pair, cat, tf, gen, source } = state;
        const rows = series();
        const current = rows[rows.length - 1];
        Object.assign(state, { busy: true, result: null });
        $("scanPct").textContent = "0%";
        render();
        const began = Date.now();
        const timer = setInterval(() => {
            $("scanPct").textContent = Math.min(100, Math.round((Date.now() - began) / 20)) + "%";
        }, 50);
        try {
            const [data] = await Promise.all([
                getJson("/api/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pair, tf, candles: rows.slice(-30) }) }),
                new Promise((done) => setTimeout(done, 2100))
            ]);
            history = load();
            if (gen === state.gen && !blocker() && current.t === Math.floor(now() / TFS[tf][0]) * TFS[tf][0]) {
                const trade = { pair, cat, tf, source, t: current.t, open: current.o, signal: data.signal, agreement: data.agreement, council: data.council, status: data.signal === "HOLD" ? "HOLD" : "OPEN" };
                if (trade.status === "OPEN") {
                    history.unshift(trade);
                    save();
                }
                state.result = trade;
            } else if (gen === state.gen) {
                alert("The gate closed during analysis. Scan again next round.");
            }
        } catch (e) {
            alert("Analysis failed. Check that server.py is running.");
        } finally {
            clearInterval(timer);
            state.busy = false;
            render();
            renderHistory();
        }
    }
    function flash(status) {
        const el = $("overlay");
        el.className = status;
        el.innerHTML = status === "PROFIT" ? "&#10004;<div>PROFIT</div>" : "&#128148;<div>LOSS</div>";
        el.hidden = false;
        setTimeout(() => { el.hidden = true; }, 2000);
    }
    async function settle() {
        const trade = active();
        if (state.settling || !trade || now() < trade.t + TFS[trade.tf][0] + 2) {
            return;
        }
        state.settling = true;
        try {
            const sec = TFS[trade.tf][0];
            const data = await fetchCandles(trade.pair, trade.cat, trade.tf, trade.t);
            const candle = data.source === trade.source && bucket(data.candles, sec).find((r) => r.t === trade.t);
            history = load();
            const item = history.find((t) => t.status === "OPEN" && t.t === trade.t && t.pair === trade.pair);
            if (!item) {
                return;
            }
            if (candle) {
                const win = item.signal === "BUY" ? candle.c > item.open : candle.c < item.open;
                Object.assign(item, { close: candle.c, status: win ? "PROFIT" : "LOSS" });
                flash(item.status);
            } else if (now() > trade.t + 3600) {
                item.status = "VOID";
            } else {
                return;
            }
            save();
            if (state.pair === item.pair && state.tf === item.tf) {
                state.result = item;
            }
            renderHistory();
        } catch (e) {
            console.warn("Settlement will retry", e);
        } finally {
            state.settling = false;
        }
    }

    async function show(view) {
        document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== view; });
        document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
        $("menu").hidden = true;
        renderHistory();
        if (view === "viewConnections") {
            try {
                const list = await getJson("/api/council/status");
                $("connections").innerHTML = list.map((m) => `<div class="item">${esc(m.model)}: ${m.live ? "API configured" : "Local rule (no key and model set)"}</div>`).join("");
            } catch (e) {
                $("connections").textContent = "Server unreachable. Start server.py and reopen this tab.";
            }
        }
    }
    function buildGrid(id, pairs, cat) {
        for (const pair of pairs) {
            const button = document.createElement("button");
            button.textContent = pair;
            button.onclick = () => {
                select(pair, cat, state.tf);
                show("viewPair");
            };
            $(id).appendChild(button);
        }
    }
    function wake() {
        if (!document.hidden) {
            history = load();
            settle();
            refresh(state.gen);
        }
    }

    buildGrid("viewForex", FOREX, "FOREX");
    buildGrid("viewCrypto", CRYPTO, "CRYPTO");
    for (const tf of Object.keys(TFS)) {
        const button = document.createElement("button");
        button.textContent = tf;
        button.onclick = () => select(state.pair, state.cat, tf);
        $("tfs").appendChild(button);
    }
    document.querySelectorAll("[data-view]").forEach((b) => { b.onclick = () => show(b.dataset.view); });
    $("menuBtn").onclick = () => { $("menu").hidden = !$("menu").hidden; };
    $("clearBtn").onclick = () => {
        history = history.filter((t) => t.status === "OPEN");
        state.result = null;
        save();
        show("viewDashboard");
    };
    $("analyze").onclick = analyze;
    $("again").onclick = analyze;
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("storage", () => {
        history = load();
        renderHistory();
    });
    let ticks = 0;
    setInterval(() => {
        ticks += 1;
        $("clock").textContent = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka" });
        const sec = TFS[state.tf][0];
        if ((state.cat === "FOREX" && ticks % 10 === 0) || Math.floor(now()) % sec === 2) {
            refresh(state.gen);
        }
        settle();
        render();
    }, 1000);
    select(state.pair, state.cat, state.tf);
    show("viewForex");
})();
