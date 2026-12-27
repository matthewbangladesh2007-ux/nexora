"""Nexora server: open to anyone with the link, plus /status, /quotes, /signals, /candles.
Configure with environment variables (never write keys into the files):
  TWELVEDATA_API_KEY"""
import collections, json, os, threading, time, urllib.parse, urllib.request
from datetime import datetime, timezone
import ai
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
API_KEY = os.getenv("TWELVEDATA_API_KEY", "").strip()
PER_MINUTE = int(os.getenv("CREDITS_PER_MINUTE", "55"))

PAIRS = "XAUUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD EURJPY GBPJPY EURGBP XAGUSD BTCUSD".split()
# timeframe -> (provider interval, minutes per provider bar, minutes per chart bar)
TF = {"M1": ("1min", 1, 1), "M2": ("1min", 1, 2), "M3": ("1min", 1, 3), "M5": ("5min", 5, 5),
      "M15": ("15min", 15, 15), "H1": ("1h", 60, 60), "H4": ("4h", 240, 240), "D1": ("1day", 1440, 1440)}

lock = threading.Lock()
m1 = {p: {} for p in PAIRS}       # pair -> {time: candle}
signals = {p: {} for p in PAIRS}  # pair -> {time: signal}
higher = {}                       # (pair, interval) -> (fetched_at, candles)
calls = collections.deque()
feed_ok = False                   # True only while Twelve Data is really answering


# ---------- market data ----------
def fetch(pair, interval, size):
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


def outcome(sig, target, candles):
    buy = sig["side"] == "BUY"
    for c in candles:
        if c["time"] < sig["time"]:
            continue
        # if one candle touches both levels, count the stop loss (conservative)
        if (c["low"] <= sig["sl"]) if buy else (c["high"] >= sig["sl"]):
            return {"result": "SL", "exitTime": c["time"]}
        if (c["high"] >= target) if buy else (c["low"] <= target):
            return {"result": "TP1", "exitTime": c["time"]}
    return {"result": "Running"}


def update_signals(pair):
    """Moving average cross on closed M1 candles. A published signal is never moved."""
    now = time.time()
    closed = [c for t, c in sorted(m1[pair].items()) if t + 60 <= now]
    if not closed:
        return
    store = signals[pair]
    last = max(store, default=0)
    fast = slow = closed[0]["close"]
    up = None
    for i, c in enumerate(closed):
        price = c["close"]
        fast += (price - fast) * 0.2
        slow += (price - slow) * 0.08
        state = fast > slow
        when = c["time"] + 60
        if i >= 100 and up is not None and state != up and when - last > 75 * 60:
            d, risk, last = (1 if state else -1), price * 0.0008, when
            store[when] = {"time": when, "side": "BUY" if state else "SELL", "entry": price,
                           "sl": price - d * risk, "alt": {}}
            if now - when < 180 and any(a["online"] for a in ai.status()):
                store[when]["pending"] = True
                threading.Thread(target=review, args=(pair, when), daemon=True).start()
        up = state
    for when, sig in list(store.items()):
        if when < now - 48 * 3600:
            del store[when]
            continue
        d = 1 if sig["side"] == "BUY" else -1
        for rr in ("1.5", "2", "3"):
            if sig["alt"].get(rr, {}).get("result") in ("SL", "TP1"):
                continue
            target = sig["entry"] + d * abs(sig["entry"] - sig["sl"]) * float(rr)
            sig["alt"][rr] = {"tp": [target], "lv": [target], **outcome(sig, target, closed)}
        sig.update(sig["alt"]["3"])


def review(pair, when):
    """Publish only if at least 60% of the AIs that answered agree."""
    with lock:
        sig = dict(signals[pair][when])
        rows = [c for _, c in sorted(m1[pair].items())]
    bars = {n: [c["close"] for c in group(rows, m)[-30:]] for n, m in (("M1", 1), ("M5", 5), ("M15", 15), ("H1", 60))}
    votes = ai.vote(pair, sig["side"], sig["entry"], sig["sl"], bars)
    agree = sum(v["vote"] == sig["side"] for v in votes)
    with lock:
        live = signals[pair].get(when)
        if live:
            live.update(votes=votes, pending=False, rejected=bool(votes) and agree < 0.6 * len(votes))


def refresh_forever():
    global feed_ok
    while True:
        started, worked = time.time(), False
        for pair in PAIRS:
            try:
                rows = fetch(pair, "1min", 30 if len(m1[pair]) > 1000 else 5000)
                with lock:
                    m1[pair].update({c["time"]: c for c in rows})
                    for old in sorted(m1[pair])[:-5000]:
                        del m1[pair][old]
                    update_signals(pair)
                worked = feed_ok = True
            except Exception as error:
                print("data error", pair, str(error).replace(API_KEY, "***"), flush=True)
        feed_ok = worked  # a wrong key or a used-up quota fails every pair
        time.sleep(max(1, int(os.getenv("REFRESH_SECONDS", "60")) - (time.time() - started)))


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
        if not rows:
            raise RuntimeError("no data yet")
        return group(rows, target)[-1500:]
    cached = higher.get((pair, interval))
    if not cached or time.time() - cached[0] > min(source * 60, 900):
        cached = higher[(pair, interval)] = (time.time(), fetch(pair, interval, 500))
    return live_tail(cached[1], rows, target)


FILES = {"/": ("index.html", "text/html"), "/index.html": ("index.html", "text/html"),
         "/styles.css": ("styles.css", "text/css"), "/app.js": ("app.js", "application/javascript")}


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

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        path, query = url.path, urllib.parse.parse_qs(url.query)
        if path == "/health":
            return self.send(200, {"ok": True})
        if path in FILES:
            name, kind = FILES[path]
            with open(os.path.join(ROOT, name), "rb") as f:
                return self.send(200, f.read(), kind)
        if path in ("/quotes", "/signals", "/candles") and not API_KEY:
            return self.send(503, {"error": "market data is not configured"})
        if path == "/status":
            return self.send(200, {"connected": feed_ok, "models": ai.status()})
        if path == "/quotes":
            return self.send(200, quotes())
        if path == "/signals":
            with lock:
                body = json.dumps({p: [signals[p][t] for t in sorted(signals[p])
                                       if not (signals[p][t].get("pending") or signals[p][t].get("rejected"))] for p in PAIRS})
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
    if API_KEY:
        threading.Thread(target=refresh_forever, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8000"))), Handler).serve_forever()
