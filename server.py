"""Nexora server: open to anyone with the link, plus /status, /quotes, /signals, /candles.
Configure with environment variables (never write keys into the files):
  TWELVEDATA_API_KEY"""
import gzip
import collections, json, math, os, threading, time, urllib.parse, urllib.request
from datetime import datetime, timezone
import ai
import auth
import binary
import council
import engine
import live
import room
import store
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
API_KEY = next((v.strip() for k, v in sorted(os.environ.items()) if "TWELVE" in k.upper() and v.strip()), "")
REFRESH = int(os.getenv("REFRESH_SECONDS", "1200"))
PER_MINUTE = int(os.getenv("CREDITS_PER_MINUTE", "8"))

PAIRS = "EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD".split()
# timeframe -> (provider interval, minutes per provider bar, minutes per chart bar)
TF = {"M1": ("1min", 1, 1), "M2": ("1min", 1, 2), "M3": ("1min", 1, 3), "M5": ("5min", 5, 5), "M10": ("5min", 5, 10),
      "M15": ("15min", 15, 15), "H1": ("1h", 60, 60), "H4": ("4h", 240, 240), "D1": ("1day", 1440, 1440)}

lock = threading.Lock()
m1 = {p: {} for p in PAIRS}       # pair -> {time: candle}
signals = {p: {} for p in PAIRS}  # Ultra (code + AI): pair -> {time: signal}
pro = {p: {} for p in PAIRS}  # Pro: code only
higher = {}                       # (pair, interval) -> (fetched_at, candles)
calls = collections.deque()
day_calls = [0, 0]                # UTC day, Twelve Data requests used
DAILY = int(os.getenv("TWELVE_DAILY_LIMIT", "750"))


# ---------- market data ----------
def rows_from(url):
    req = urllib.request.Request(url, headers={"User-Agent": "nexora/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def fetch(pair, interval, size):
    if pair == "BTCUSD":  # Binance public data, no key needed (BTC/USDT)
        step = {"1min": "1m", "5min": "5m", "15min": "15m", "1day": "1d"}.get(interval, interval)
        data = rows_from(f"https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval={step}&limit={min(size, 1000)}")
        return [{"time": k[0] // 1000, "open": float(k[1]), "high": float(k[2]), "low": float(k[3]), "close": float(k[4]), "volume": float(k[5])} for k in data]
    try:
        return live.history(pair, interval, size)
    except Exception as error:
        print("live source error", pair, error, flush=True)
        custom = os.getenv("CUSTOM_DATA_URL", "").strip()  # optional backup source
        if API_KEY:
            try:
                return twelve(pair, interval, size)
            except Exception as backup:
                print("backup error", pair, str(backup).replace(API_KEY, "***")[:120], flush=True)
        if not custom:
            raise error  # report the real cause, not the optional backup key
        data = rows_from(custom.replace("{pair}", pair).replace("{interval}", interval))
        return sorted(({k: (int if k == "time" else float)(v[k]) for k in ("time", "open", "high", "low", "close")} for v in data), key=lambda c: c["time"])


def twelve(pair, interval, size):
    while True:
        with lock:
            now = time.time()
            if day_calls[0] != int(now // 86400):
                day_calls[:] = [int(now // 86400), 0]
            if day_calls[1] >= DAILY:
                raise RuntimeError("Twelve Data daily limit reached")
            while calls and now - calls[0] > 60:
                calls.popleft()
            if len(calls) < PER_MINUTE:
                calls.append(now)
                day_calls[1] += 1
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
    cost = sig.get("spread", 0)  # results include the typical spread
    for c in candles:
        low, high = (c["low"], c["high"]) if d > 0 else (c["high"], c["low"])
        if c["time"] < sig["time"]:
            # the minute it was published in: only the live price after publishing counts
            if "made" not in sig or c is not candles[-1] or c["time"] < sig["time"] - 60:
                continue
            low = high = c["close"]
        if (low - sig["sl"]) * d <= cost:  # stop is counted first
            return {"result": "SL", "exitTime": c["time"]}
        if (high - one) * d >= cost:
            return {"result": "TP1", "exitTime": c["time"], "tp": [one], "lv": [one], "goal": sig["tp"][0], "chase": True}
    return {"result": "Running"}


def chase(sig, candles):
    """After the profit at 1:1: did price go on to 1:3 before coming back to the stop?"""
    d = 1 if sig["side"] == "BUY" else -1
    risk, best = abs(sig["entry"] - sig["sl"]), sig.get("best", 1)
    for c in candles:
        if c["time"] < max(sig["exitTime"], sig["time"]):
            continue
        low, high = (c["low"], c["high"]) if d > 0 else (c["high"], c["low"])
        if (low - sig["sl"]) * d <= sig.get("spread", 0):
            sig["swept"] = True  # shown to the user; tracking goes on
        if (high - sig["goal"]) * d >= sig.get("spread", 0):
            return {"chase": False, "hit3": True, "best": 3}
        if risk:
            best = max(best, round((high - sig["entry"]) * d / risk, 1))
    return {"best": best}


STORE = os.path.join(ROOT, "signals.json")


def update_signals(pair):
    """Only follows published signals. Nothing is made from past candles."""
    rows = [c for _, c in sorted(m1[pair].items())]
    for sig in [*signals[pair].values(), *pro[pair].values()]:
        if sig["result"] == "Running":
            sig.update(outcome(sig, rows))
        if sig.get("chase"):
            sig.update(chase(sig, rows))


def keep_awake():
    """Render free plan sleeps without visitors, so the app visits itself."""
    url = os.getenv("RENDER_EXTERNAL_URL", "").rstrip("/")
    while url:
        time.sleep(600)
        try:
            urllib.request.urlopen(url + "/health", timeout=20).close()
        except Exception as error:
            print("keep awake error", type(error).__name__, flush=True)


PRO_STORE = os.path.join(ROOT, "signals_pro.json")


def save():
    for path, book in ((STORE, signals), (PRO_STORE, pro)):
        def snapshot(book=book):
            with lock:
                return {p: [dict(s) for s in book[p].values()] for p in PAIRS}
        store.write(path, snapshot)


def load_saved():
    for path, book, keep in ((STORE, signals, ai.approved), (PRO_STORE, pro, lambda s: True)):
        try:
            with open(path) as f:
                for p, rows in json.load(f).items():
                    book[p].update({s["time"]: s for s in rows if keep(s)})
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            print("saved signals not loaded", type(error).__name__, flush=True)


notes = {}  # source -> last error text
STALE = 180  # seconds without a candle before an open market counts as delayed


def refresh(pairs, every, source):
    saved = 0
    while True:
        started, problem = time.time(), ""
        for pair in pairs:
            try:
                with lock:
                    have, last = len(m1[pair]), max(m1[pair], default=0)
                # ask for enough bars to fill any gap left by an outage
                rows = fetch(pair, "1min", min(1000, max(3, int(started - last) // 60 + 2)) if have > 900 else 5000)
                with lock:
                    m1[pair].update({c["time"]: c for c in rows})
                    for old in sorted(m1[pair])[:-5000]:
                        del m1[pair][old]
                    update_signals(pair)
                if time.time() - saved > 60:
                    saved = time.time()
                    save()
            except Exception as error:
                problem = str(error)[:160]
                print("data error", pair, problem, flush=True)
        notes[source] = f"{source}: {problem}" if problem else ""
        time.sleep(max(1, every - (time.time() - started)))


def on_rows(pair, rows):
    with lock:
        m1[pair].update({c["time"]: c for c in rows})
        if len(m1[pair]) > 5200:
            for old in sorted(m1[pair])[:-5000]:
                del m1[pair][old]
        update_signals(pair)
    notes["Deriv"] = ""


def on_state(problem):
    notes["Deriv"] = "Deriv: " + problem
    print("live source error", problem, flush=True)


def feeds():
    """Honest state of every pair: live, closed (Deriv says so), delayed or waiting."""
    out, now = {}, time.time()
    with lock:
        for pair in PAIRS:
            last = max(m1[pair], default=0)
            state = "closed" if pair in live.closed_pairs else "live" if now - last < STALE else "delayed" if last else "waiting"
            out[pair] = {"state": state, "age": int(now - last) if last else None}
    return out


def status():
    pairs = feeds()
    states = [f["state"] for f in pairs.values()]
    bad = [p for p, f in pairs.items() if f["state"] in ("delayed", "waiting")]
    feed = "down" if "live" not in states or len(bad) >= 4 else "partial" if bad else "ok"
    notice = ["Delayed prices: " + ", ".join(bad)] if bad else []
    notice += [t for t in list(notes.values()) if t and bad]
    return {"version": "39", "connected": feed != "down", "feed": feed, "pairs": pairs, "models": ai.status(),
            "ai_ready": ai.ready(), "ai_needed": ai.MIN_AGREE, "scan": dict(council.scan), "binary": dict(binary.note),
            "note": " | ".join(notice)}


def backup_forever():
    """Twelve Data fills in only for pairs the live stream has left delayed."""
    tried, saved = {}, time.time()
    while True:
        time.sleep(30)
        for pair, f in feeds().items():
            if API_KEY and pair != "BTCUSD" and f["state"] in ("delayed", "waiting") and time.time() - tried.get(pair, 0) > 120:
                tried[pair] = time.time()
                try:
                    on_rows(pair, twelve(pair, "1min", 200))
                except Exception as error:
                    print("data error", pair, str(error).replace(API_KEY, "***")[:120], flush=True)
        if time.time() - saved > REFRESH:
            saved = time.time()
            save()


def group(rows, minutes):
    out = []
    for c in rows:
        start = c["time"] - c["time"] % (minutes * 60)
        if out and out[-1]["time"] == start:
            b = out[-1]
            b["high"], b["low"], b["close"] = max(b["high"], c["high"]), min(b["low"], c["low"]), c["close"]
            if "volume" in c:
                b["volume"] = b.get("volume", 0) + c["volume"]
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
    """Latest real price of every pair: last 40 closes of 3 minute candles and the price 24 hours earlier."""
    out = {}
    with lock:
        for pair in PAIRS:
            times = sorted(m1[pair])
            if not times:
                continue
            day = next(t for t in times if t >= times[-1] - 86400)
            out[pair] = {"time": times[-1], "day": m1[pair][day]["close"],
                         "closes": [c["close"] for c in group([m1[pair][t] for t in times[-123:]], 3)[-40:]]}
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
    with lock:
        cached = higher.get((pair, interval))
    if not cached or time.time() - cached[0] > min(source * 60, 900):
        try:
            cached = (time.time(), fetch(pair, interval, 500))  # network call stays outside the lock
            with lock:
                higher[pair, interval] = cached
        except Exception:
            if not cached:
                raise
    return live_tail(group(cached[1], target) if target > source else cached[1], rows, target)


def tail(pair, tf):
    """The last two chart bars only, small enough to ask for several times a second."""
    interval, source, target = TF[tf]
    with lock:
        times = sorted(m1[pair])[-max(target * 3, 3) if source == 1 else -300:]
        recent = [m1[pair][t] for t in times]
        cached = higher.get((pair, interval))
    if source == 1:
        return group(recent, target)[-2:]
    return live_tail(group(cached[1][-4:], target) if target > source else cached[1], recent, target)[-2:] if cached else []


FILES = {"/": ("index.html", "text/html"), "/index.html": ("index.html", "text/html"),
         "/styles.css": ("styles.css", "text/css"), "/app.js": ("app.js", "application/javascript"),
         "/binary.js": ("binary.js", "application/javascript"),
         "/live-room": ("room.html", "text/html")}


class Handler(BaseHTTPRequestHandler):
    def send(self, code, body, kind="application/json", headers=()):
        if not isinstance(body, (bytes, str)):
            body = json.dumps(body)
        if isinstance(body, str):
            body = body.encode()
        if len(body) > 2000 and kind != "image/png" and "gzip" in (self.headers.get("Accept-Encoding") or ""):
            body, headers = gzip.compress(body, 5), (*headers, ("Content-Encoding", "gzip"))
        self.send_response(code)
        for name, value in (("Content-Type", kind + "; charset=utf-8"), ("Content-Length", str(len(body))),
                            ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"),
                            ("X-Frame-Options", "SAMEORIGIN"), *headers):
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        try:
            data = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 5000)))
            origin = self.headers.get("Origin")
            if origin and urllib.parse.urlparse(origin).netloc != self.headers.get("Host"):
                return self.send(403, {"error": "blocked"})
            if self.path == "/auth":
                email = auth.google_email(data["credential"])
                if not auth.allowed(email):
                    return self.send(403, {"email": email})
                return self.send(200, {"ok": True}, headers=(("Set-Cookie", self.cookie(auth.sign(email), 2592000)),))
            if self.path == "/logout":
                return self.send(200, {"ok": True}, headers=(("Set-Cookie", self.cookie("", 0)),))
            if self.path == "/admin/users" and auth.ADMIN and auth.who(self.headers.get("Cookie")) == auth.ADMIN:
                auth.change(data["email"], data["action"])
                return self.send(200, auth.overview())
            return self.send(404, {"error": "not found"})
        except (ValueError, KeyError, TypeError, AttributeError) as error:
            return self.send(400, {"error": str(error)[:100]})
        except Exception as error:
            print("post error", type(error).__name__, flush=True)
            return self.send(500, {"error": "Could not save. Check the database settings."})

    def cookie(self, value, age):
        secure = "; Secure" if os.getenv("RENDER") else ""
        return f"nx={value}; Path=/; Max-Age={age}; HttpOnly; SameSite=Lax{secure}"

    def page(self, name, fill=()):
        with open(os.path.join(ROOT, name), encoding="utf-8") as f:
            text = f.read()
        for old, new in fill:
            text = text.replace(old, new)
        return self.send(200, text, "text/html")

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        path, query = url.path, urllib.parse.parse_qs(url.query)
        if path == "/mode":
            return self.send(200, {"mode": store.mode()})
        if path == "/health":
            return self.send(200, {"ok": True})
        user = auth.who(self.headers.get("Cookie"))
        if not user and not path.startswith("/logos/"):
            if path in ("/", "/index.html"):
                safe = lambda t: t.replace("'", "").replace('"', "").replace("<", "")
                return self.page("login.html", (("CLIENT", safe(auth.CLIENT)), ("TELEGRAM", auth.TELEGRAM), ("REFERRAL", safe(auth.REFERRAL))))
            return self.send(401, {"error": "sign in"})
        if path == "/me":
            return self.send(200, {"admin": user == auth.ADMIN})
        if path in ("/admin", "/admin/users"):
            if user != auth.ADMIN:
                return self.send(404, {"error": "not found"})
            return self.page("admin.html") if path == "/admin" else self.send(200, auth.overview())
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
            return self.send(200, status())
        if path == "/checking":
            return self.send(200, {"fx": list(council.checking.values()), "bin": list(binary.checking.values())})
        if path == "/room":
            return self.send(200, {**room.view(), "why": {"fx": dict(council.scan), "bin": dict(binary.note)}})
        if path == "/zone":
            return self.send(200, binary.zone_view("recent" in query))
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
            book = pro if query.get("e", [""])[0] == "pro" else signals
            with lock:
                body = json.dumps({p: [book[p][t] for t in sorted(book[p])] for p in PAIRS})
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
    threading.Thread(target=live.stream, args=(PAIRS, on_rows, on_state), daemon=True).start()
    threading.Thread(target=backup_forever, daemon=True).start()
    threading.Thread(target=auth.keep_loaded, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8000"))), Handler).serve_forever()
