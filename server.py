"""Nexora server: open to anyone with the link, plus /status, /quotes, /signals, /candles.
Configure with environment variables (never write keys into the files):
  TWELVEDATA_API_KEY"""
import collections, json, math, os, threading, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import ai
import binary
import council
import engine
import live
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
API_KEY = next((v.strip() for k, v in sorted(os.environ.items()) if "TWELVE" in k.upper() and v.strip()), "")
REFRESH = int(os.getenv("REFRESH_SECONDS", "1200"))
PER_MINUTE = int(os.getenv("CREDITS_PER_MINUTE", "8"))

PAIRS = "XAUUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD BTCUSD".split()
# timeframe -> (provider interval, minutes per provider bar, minutes per chart bar)
TF = {"M1": ("1min", 1, 1), "M2": ("1min", 1, 2), "M3": ("1min", 1, 3), "M5": ("5min", 5, 5), "M10": ("5min", 5, 10),
      "M15": ("15min", 15, 15), "H1": ("1h", 60, 60), "H4": ("4h", 240, 240), "D1": ("1day", 1440, 1440)}

lock = threading.Lock()
m1 = {p: {} for p in PAIRS}       # pair -> {time: candle}
signals = {p: {} for p in PAIRS}  # pair -> {time: signal}
higher = {}                       # (pair, interval) -> (fetched_at, candles)
calls = collections.deque()
feed_ok = False                   # True only while Twelve Data is really answering


# ---------- market data ----------
def rows_from(url):
    req = urllib.request.Request(url, headers={"User-Agent": "nexora/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def fetch(pair, interval, size):
    if pair == "BTCUSD":  # Binance public data, no key needed (BTC/USDT)
        step = {"1min": "1m", "5min": "5m", "15min": "15m", "1day": "1d"}.get(interval, interval)
        data = rows_from(f"https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval={step}&limit={min(size, 1000)}")
        return [{"time": k[0] // 1000, "open": float(k[1]), "high": float(k[2]), "low": float(k[3]), "close": float(k[4])} for k in data]
    try:
        return live.history(pair, interval, size)
    except Exception as error:
        print("live source error", pair, error, flush=True)
    try:
        if not API_KEY:
            raise RuntimeError("TWELVEDATA_API_KEY is missing")
        return twelve(pair, interval, size)
    except Exception:
        custom = os.getenv("CUSTOM_DATA_URL", "").strip()  # optional backup source
        if not custom:
            raise
        data = rows_from(custom.replace("{pair}", pair).replace("{interval}", interval))
        return sorted(({k: (int if k == "time" else float)(v[k]) for k in ("time", "open", "high", "low", "close")} for v in data), key=lambda c: c["time"])


def twelve(pair, interval, size):
    while True:
        with lock:
            now = time.time()
            while calls and now - calls[0] > 60:
                calls.popleft()
            if len(calls) < PER_MINUTE:
                calls.append(now)
                break
        time.sleep(1)
    query = urllib.parse.urlencode({"symbol": pair[:3] + "/" + pair[3:], "interval": interval,
                                    "outputsize": size, "timezone": "UTC", "order": "ASC", "apikey": API_KEY})
    with urllib.request.urlopen("https://api.twelvedata.com/time_series?" + query, timeout=20) as r:
        data = json.load(r)
    if data.get("status") != "ok":
        raise RuntimeError(data.get("message", "data provider error"))
    out = []
    for v in data["values"]:
        stamp = datetime.fromisoformat(v["datetime"]).replace(tzinfo=timezone.utc)
        out.append({"time": int(stamp.timestamp()), **{k: float(v[k]) for k in ("open", "high", "low", "close")}})
    return out


def outcome(sig, candles):
    """Stop first: a loss. 1:1 first: a profit, counted at 1:1. The 1:3 target is then still watched."""
    d = 1 if sig["side"] == "BUY" else -1
    one = round(sig["entry"] + d * abs(sig["entry"] - sig["sl"]), 5)
    for c in candles:
        if c["time"] < sig["time"]:
            continue
        low, high = (c["low"], c["high"]) if d > 0 else (c["high"], c["low"])
        if (low - sig["sl"]) * d <= 0:  # stop is counted first
            return {"result": "SL", "exitTime": c["time"]}
        if (high - one) * d >= 0:
            return {"result": "TP1", "exitTime": c["time"], "tp": [one], "lv": [one], "goal": sig["tp"][0], "chase": True}
    return {"result": "Running"}


def chase(sig, candles):
    """After the profit at 1:1: did price go on to 1:3 before coming back to the stop?"""
    d = 1 if sig["side"] == "BUY" else -1
    risk, best = abs(sig["entry"] - sig["sl"]), sig.get("best", 1)
    for c in candles:
        if c["time"] < sig["exitTime"]:
            continue
        low, high = (c["low"], c["high"]) if d > 0 else (c["high"], c["low"])
        if (low - sig["sl"]) * d <= 0:
            sig["swept"] = True  # shown to the user; tracking goes on
        if (high - sig["goal"]) * d >= 0:
            return {"chase": False, "hit3": True, "best": 3}
        if risk:
            best = max(best, round((high - sig["entry"]) * d / risk, 1))
    return {"best": best}


STORE = os.path.join(ROOT, "signals.json")


def update_signals(pair):
    """Only follows published signals. Nothing is made from past candles."""
    rows = [c for _, c in sorted(m1[pair].items())]
    for sig in signals[pair].values():
        if sig["result"] == "Running":
            sig.update(outcome(sig, rows))
        if sig.get("chase"):
            sig.update(chase(sig, rows))


def study(pair, rows):
    """Today, one week and one month of context plus standard indicators."""
    def ema(v, n):
        e = v[0]
        for y in v:
            e += (y - e) * 2 / (n + 1)
        return round(e, 5)
    def facts(c):
        close = [k["close"] for k in c]
        moves = [b - a for a, b in zip(close, close[1:])][-14:]
        up, down = sum(m for m in moves if m > 0), -sum(m for m in moves if m < 0)
        last = close[-20:]
        mean = sum(last) / len(last)
        dev = (sum((y - mean) ** 2 for y in last) / len(last)) ** 0.5
        return {"ema20": ema(close, 20), "ema50": ema(close, 50), "ema200": ema(close, 200),
                "rsi14": round(100 * up / (up + down)) if up + down else 50,
                "macd": round(ema(close, 12) - ema(close, 26), 5),
                "atr14": round(sum(k["high"] - k["low"] for k in c[-14:]) / len(c[-14:]), 5),
                "bollinger": [round(mean - 2 * dev, 5), round(mean + 2 * dev, 5)],
                "candles_open_high_low_close": [[k["open"], k["high"], k["low"], k["close"]] for k in c[-10:]]}
    out = {name: facts(group(rows, m)) for name, m in (("M1", 1), ("M5", 5), ("M15", 15))}
    out["H1_week"] = facts(fetch(pair, "1h", 168))
    out["D1_month"] = facts(fetch(pair, "1day", 40))
    today = out["D1_month"]["candles_open_high_low_close"][-1]
    out["today_open_high_low_now"] = today
    out["utc_time"] = datetime.now(timezone.utc).strftime("%A %H:%M")
    return out


scan = {}  # pair -> {"time", "text"}: what happened at the last check
done_bar, hold = {}, {}


def note(pair, text):
    if scan.get(pair, {}).get("text") != text:
        print("scan", pair, text, flush=True)
    scan[pair] = {"time": int(time.time()), "text": text}


def check(pair):
    now = time.time()
    with lock:
        rows = [c for _, c in sorted(m1[pair].items())]
        running = [s for s in signals[pair].values() if s["result"] == "Running"]
        ended = [s for s in signals[pair].values() if s["result"] != "Running"]
    if not rows or now - rows[-1]["time"] > 300:
        return note(pair, "Market closed or no fresh prices")
    closed = [c for c in rows if c["time"] < int(now) // 60 * 60]
    if not closed or done_bar.get(pair) == closed[-1]["time"]:
        return
    done_bar[pair] = closed[-1]["time"]
    if running:
        with lock:
            for s in running:
                engine.manage(s, closed, group, int(now) // 60 * 60)
    if any(now - s["exitTime"] < (900 if s["result"] == "SL" else 420) for s in ended):
        return note(pair, "Short pause after the last trade")
    last = sorted(ended, key=lambda s: s["time"])[-2:]
    if len(last) == 2 and all(s["result"] == "SL" for s in last) and now - last[-1]["exitTime"] < 3600:
        return note(pair, "Resting for an hour after two losses")
    setup, why = engine.find(closed, group, pair)
    if not setup or now < hold.get(pair, 0):
        return note(pair, why if not setup else "AI rejected this setup recently")
    if setup["side"] in {s["side"] for s in running}:  # no AI call needed for a repeat
        return note(pair, "Following the running signal")
    votes = []
    try:
        if any(a["online"] for a in ai.status()):
            try:
                bars = study(pair, rows)
            except Exception:  # hourly or daily history failed: review with live candles
                bars = {f"M{m}": [[c[k] for k in ("open", "high", "low", "close")] for c in group(rows, m)[-20:]] for m in (1, 5, 15)}
            votes = ai.review(pair, setup, bars)
    except Exception as error:
        print("review error", pair, type(error).__name__, flush=True)
    ai.tally("forex", pair, votes)
    side, d, sl, tp = setup["side"], setup["d"], setup["sl"], setup["tp"]
    lead = ai.winner(votes, "forex")
    # no signal without the AIs
    if not lead:
        hold[pair] = now + 120
        up, down, _ = ai.count(votes)
        return note(pair, f"{side} skipped: BUY {up}, SELL {down}, lead of {ai.need['forex']} needed")
    busy = {s["side"] for s in running}
    why = setup.get("why", [])
    if (1 if lead == "UP" else -1) != d:  # AIs lead the other way: mirror stop and target around the entry
        side, d = ("BUY", 1) if lead == "UP" else ("SELL", -1)
        sl, tp = round(2 * setup["price"] - sl, 5), round(2 * setup["price"] - tp, 5)
        why = ["AI majority voted against the scanner setup"]
    with lock:
        price = m1[pair][max(m1[pair])]["close"]
        risk, reward = (price - sl) * d, (tp - price) * d
        if abs(price - setup["price"]) > setup["atr"] or risk <= 0 or reward < 0.9 * risk:
            return note(pair, "Price moved away before entry")
        tp = round(price + d * 3 * risk, 5)  # always 1:3
        when = int(now) // 60 * 60 + 60
        if any(s["result"] == "Running" and s["side"] == side for s in signals[pair].values()):
            return
        engine.close_previous(signals[pair], price, now)
        signals[pair][when] = {"time": when, "side": side, "entry": price, "sl": sl, "tp": [tp],
                               "lv": [tp], "plan": {"tp": tp}, "moves": [], "result": "Running",
                               "alt": {}, "votes": votes, "why": why, "source": setup["kind"] + ", AI checked"}
    note(pair, side + " signal")
    save()


def clear_history(market):
    """Deletes finished signals. Running ones are still being followed, so they stay."""
    if market == "binary":
        before = len(binary.signals)
        binary.signals[:] = [s for s in binary.signals if s["result"] == "Running"]
        binary.save()
        return before - len(binary.signals)
    if market != "forex":
        raise ValueError("unknown market")
    removed = 0
    with lock:
        for rows in signals.values():
            for when in [t for t, s in rows.items() if s["result"] != "Running" and not s.get("chase")]:
                del rows[when]
                removed += 1
    save()
    return removed


def keep_awake():
    """Render free plan sleeps without visitors, so the app visits itself."""
    url = os.getenv("RENDER_EXTERNAL_URL", "").rstrip("/")
    while url:
        time.sleep(600)
        try:
            urllib.request.urlopen(url + "/health", timeout=20).close()
        except Exception as error:
            print("keep awake error", type(error).__name__, flush=True)


def analyse_forever():
    def one(pair):
        try:
            check(pair)
        except Exception as error:
            note(pair, "Check failed: " + type(error).__name__)
    with ThreadPoolExecutor(3) as pool:  # several pairs at once, within the free AI limits
        while True:
            list(pool.map(one, PAIRS))
            time.sleep(2)


def save():
    with lock:
        text = json.dumps({p: list(signals[p].values()) for p in PAIRS})
    with open(STORE, "w") as f:
        f.write(text)


def load_saved():
    try:
        with open(STORE) as f:
            for p, rows in json.load(f).items():
                signals[p].update({s["time"]: s for s in rows})
    except (OSError, ValueError, KeyError):
        pass


notes = {}  # source -> (last error text, working count)


def refresh(pairs, every, source):
    global feed_ok
    while True:
        started, problem, good = time.time(), "", 0
        for pair in pairs:
            try:
                rows = fetch(pair, "1min", 3 if len(m1[pair]) > 900 else 5000)
                with lock:
                    m1[pair].update({c["time"]: c for c in rows})
                    for old in sorted(m1[pair])[:-5000]:
                        del m1[pair][old]
                    update_signals(pair)
                if time.time() % 60 < 2:
                    save()
                good += 1
            except Exception as error:
                problem = str(error).replace(API_KEY or "\0", "***")[:160]
                print("data error", pair, problem, flush=True)
        notes[source] = (f"{source}: {problem}" if problem else "", good)
        feed_ok = any(g for _, g in notes.values())
        time.sleep(max(1, every - (time.time() - started)))


def on_rows(pair, rows):
    global feed_ok
    with lock:
        m1[pair].update({c["time"]: c for c in rows})
        if len(m1[pair]) > 5200:
            for old in sorted(m1[pair])[:-5000]:
                del m1[pair][old]
        update_signals(pair)
    notes["Deriv"], feed_ok = ("", 1), True


def on_state(problem):
    notes["Deriv"] = ("Deriv: " + problem, 0)
    print("live source error", problem, flush=True)


def backup_forever():
    """Twelve Data fills in only for pairs the live stream has left stale."""
    while True:
        time.sleep(REFRESH)
        for pair in PAIRS[:-1]:
            if API_KEY and time.time() - max(m1[pair], default=0) > 300:
                try:
                    on_rows(pair, twelve(pair, "1min", 200))
                except Exception as error:
                    print("data error", pair, str(error).replace(API_KEY, "***")[:120], flush=True)
        save()


def group(rows, minutes):
    out = []
    for c in rows:
        start = c["time"] - c["time"] % (minutes * 60)
        if out and out[-1]["time"] == start:
            b = out[-1]
            b["high"], b["low"], b["close"] = max(b["high"], c["high"]), min(b["low"], c["low"]), c["close"]
        else:
            out.append({**c, "time": start})
    return out


def live_tail(rows, recent, minutes):
    """Bring the newest higher timeframe bar up to date with M1 prices (no extra API credits)."""
    if not rows:
        return rows
    span, base = minutes * 60, rows[-1]["time"]
    out = rows[:-1] + [dict(rows[-1])]
    for c in recent:
        if c["time"] < base:
            continue
        start = base + (c["time"] - base) // span * span
        bar = out[-1]
        if bar["time"] == start:
            bar["high"], bar["low"], bar["close"] = max(bar["high"], c["high"]), min(bar["low"], c["low"]), c["close"]
        else:
            out.append({**c, "time": start})
    return out


def quotes():
    """Latest real price of every pair: last 60 M1 closes and the price 24 hours earlier."""
    out = {}
    with lock:
        for pair in PAIRS:
            times = sorted(m1[pair])
            if not times:
                continue
            day = next(t for t in times if t >= times[-1] - 86400)
            out[pair] = {"time": times[-1], "day": m1[pair][day]["close"],
                         "closes": [m1[pair][t]["close"] for t in times[-60:]]}
    return out


def candles_for(pair, tf):
    interval, source, target = TF[tf]
    with lock:
        rows = [c for _, c in sorted(m1[pair].items())]
    if source == 1:
        if not rows:  # closed market or just started: load the past candles once
            rows = fetch(pair, "1min", 5000)
            with lock:
                m1[pair].update({c["time"]: c for c in rows})
        return group(rows, target)[-1500:]
    cached = higher.get((pair, interval))
    if not cached or time.time() - cached[0] > min(source * 60, 900):
        cached = higher[(pair, interval)] = (time.time(), fetch(pair, interval, 500))
    return live_tail(group(cached[1], target) if target > source else cached[1], rows, target)


def tail(pair, tf):
    """The last two chart bars only, small enough to ask for several times a second."""
    interval, source, target = TF[tf]
    with lock:
        times = sorted(m1[pair])[-max(target * 3, 3) if source == 1 else -300:]
        recent = [m1[pair][t] for t in times]
    if source == 1:
        return group(recent, target)[-2:]
    cached = higher.get((pair, interval))
    return live_tail(group(cached[1][-4:], target) if target > source else cached[1], recent, target)[-2:] if cached else []


FILES = {"/dashboard": ("dashboard.html", "text/html"), "/": ("index.html", "text/html"), "/index.html": ("index.html", "text/html"),
         "/styles.css": ("styles.css", "text/css"), "/app.js": ("app.js", "application/javascript"),
         "/binary.js": ("binary.js", "application/javascript")}


class Handler(BaseHTTPRequestHandler):
    def send(self, code, body, kind="application/json", headers=()):
        if not isinstance(body, (bytes, str)):
            body = json.dumps(body)
        if isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        for name, value in (("Content-Type", kind + "; charset=utf-8"), ("Content-Length", str(len(body))),
                            ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"),
                            ("X-Frame-Options", "DENY"), *headers):
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        if self.path not in ("/settings", "/clear") or "application/json" not in self.headers.get("Content-Type", ""):
            return self.send(404, {"error": "not found"})
        try:
            size = min(int(self.headers.get("Content-Length", 0)), 200)
            body = json.loads(self.rfile.read(size))
            if self.path == "/clear":
                return self.send(200, {"removed": clear_history(body.get("market"))})
            ai.set_need(body)
        except (ValueError, TypeError, OSError, AttributeError):
            return self.send(400, {"error": "bad settings"})
        hold.clear()  # let rejected setups be judged again under the new number
        done_bar.clear()
        self.send(200, ai.need)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        path, query = url.path, urllib.parse.parse_qs(url.query)
        if path == "/health":
            return self.send(200, {"ok": True})
        if path.startswith("/logos/"):
            file = os.path.join(ROOT, "logos", os.path.basename(path))
            if file.endswith(".png") and os.path.isfile(file):
                with open(file, "rb") as f:
                    return self.send(200, f.read(), "image/png")
        if path in FILES:
            name, kind = FILES[path]
            with open(os.path.join(ROOT, name), "rb") as f:
                return self.send(200, f.read(), kind)
        if path == "/status":
            return self.send(200, {"connected": feed_ok, "models": ai.status(), "scan": dict(scan), "last": ai.last,
                                   "note": " | ".join(t for t, _ in list(notes.values()) if t)})
        if path == "/settings":
            return self.send(200, ai.need)
        if path == "/binary":
            return self.send(200, binary.view())
        if path == "/quotes":
            return self.send(200, quotes())
        if path == "/tick":
            pair, tf = query.get("pair", [""])[0], query.get("tf", ["M1"])[0]
            if pair not in PAIRS or tf not in TF:
                return self.send(400, {"error": "unknown pair or timeframe"})
            return self.send(200, tail(pair, tf))
        if path == "/signals":
            with lock:
                body = json.dumps({p: [signals[p][t] for t in sorted(signals[p])] for p in PAIRS})
            return self.send(200, body)
        if path == "/candles":
            pair, tf = query.get("pair", [""])[0], query.get("tf", ["M1"])[0]
            if pair not in PAIRS or tf not in TF:
                return self.send(400, {"error": "unknown pair or timeframe"})
            try:
                return self.send(200, candles_for(pair, tf))
            except Exception:
                return self.send(503, {"error": "data not available yet"})
        self.send(404, {"error": "not found"})


if __name__ == "__main__":
    threading.Thread(target=ai.check_forever, daemon=True).start()
    load_saved()
    threading.Thread(target=keep_awake, daemon=True).start()
    threading.Thread(target=binary.run, args=(m1, lock, group, fetch), daemon=True).start()
    threading.Thread(target=council.run, args=(m1, lock, group, signals, save), daemon=True).start()
    threading.Thread(target=analyse_forever, daemon=True).start()
    threading.Thread(target=live.stream, args=(PAIRS[:-1], on_rows, on_state), daemon=True).start()
    threading.Thread(target=backup_forever, daemon=True).start()
    for args in ((["BTCUSD"], 1, "Binance"),):
        threading.Thread(target=refresh, args=args, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8000"))), Handler).serve_forever()
