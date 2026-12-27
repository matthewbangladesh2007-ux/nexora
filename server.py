"""Nexora server: Google sign-in with an email allow list, plus /status, /signals, /candles.
Configure with environment variables (never write keys into the files):
  GOOGLE_CLIENT_ID, ALLOWED_EMAILS, SESSION_SECRET, TWELVEDATA_API_KEY"""
import base64, collections, hashlib, hmac, json, os, threading, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

ROOT = os.path.dirname(os.path.abspath(__file__))
CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "").strip()
ALLOWED = {e.strip().lower() for e in os.getenv("ALLOWED_EMAILS", "").split(",") if e.strip()}
SECRET = os.getenv("SESSION_SECRET", "").encode()
API_KEY = os.getenv("TWELVEDATA_API_KEY", "").strip()
PER_MINUTE = int(os.getenv("CREDITS_PER_MINUTE", "55"))
SESSION_SECONDS = 12 * 3600
READY = bool(CLIENT_ID and ALLOWED and len(SECRET) >= 32)  # otherwise nobody gets in

PAIRS = "XAUUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD EURJPY GBPJPY EURGBP XAGUSD".split()
AI_NAMES = "Atlas Orion Vega Nova Titan Lyra Zeno Iris Kairo Sol".split()
# timeframe -> (provider interval, minutes per provider bar, minutes per chart bar)
TF = {"M1": ("1min", 1, 1), "M2": ("1min", 1, 2), "M3": ("1min", 1, 3), "M5": ("5min", 5, 5),
      "M15": ("15min", 15, 15), "H1": ("1h", 60, 60), "H4": ("4h", 240, 240), "D1": ("1day", 1440, 1440)}

lock = threading.Lock()
m1 = {p: {} for p in PAIRS}       # pair -> {time: candle}
signals = {p: {} for p in PAIRS}  # pair -> {time: signal}
higher = {}                       # (pair, interval) -> (fetched_at, candles)
calls = collections.deque()


# ---------- sessions ----------
def sign(email):
    body = base64.urlsafe_b64encode(f"{email}|{int(time.time()) + SESSION_SECONDS}".encode()).decode()
    return body + "." + hmac.new(SECRET, body.encode(), hashlib.sha256).hexdigest()


def session_email(cookie_header):
    if not READY:
        return None
    try:
        token = SimpleCookie(cookie_header or "")["nx"].value
        body, mac = token.split(".")
        if not hmac.compare_digest(mac, hmac.new(SECRET, body.encode(), hashlib.sha256).hexdigest()):
            return None
        email, expires = base64.urlsafe_b64decode(body).decode().split("|")
        # the allow list is checked on every request, so removal takes effect at once
        return email if int(expires) > time.time() and email in ALLOWED else None
    except Exception:
        return None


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


def refresh_forever():
    while True:
        started = time.time()
        for pair in PAIRS:
            try:
                rows = fetch(pair, "1min", 30 if len(m1[pair]) > 1000 else 5000)
                with lock:
                    m1[pair].update({c["time"]: c for c in rows})
                    for old in sorted(m1[pair])[:-5000]:
                        del m1[pair][old]
                    update_signals(pair)
            except Exception as error:
                print("data error", pair, str(error).replace(API_KEY, "***"), flush=True)
        time.sleep(max(1, 60 - (time.time() - started)))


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


def candles_for(pair, tf):
    interval, source, target = TF[tf]
    if source == 1:
        with lock:
            rows = [c for _, c in sorted(m1[pair].items())]
        if not rows:
            raise RuntimeError("no data yet")
        return group(rows, target)[-1500:]
    cached = higher.get((pair, interval))
    if not cached or time.time() - cached[0] > min(source * 60, 900):
        cached = higher[(pair, interval)] = (time.time(), fetch(pair, interval, 500))
    return cached[1]


LOGIN = """<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Nexora sign in</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(140deg,#2f6bff,#7a3fe4);color:#101b30}
main{background:#fff;border-radius:26px;padding:34px 26px;width:min(340px,86%);text-align:center;box-shadow:0 30px 60px #0b1a6b55}
h1{margin:0;font-size:32px}#g{display:flex;justify-content:center;min-height:44px;margin-top:20px}#m{color:#cf324b}</style></head>
<body><main><h1>Nexora</h1><p>Private access. Sign in with an approved Gmail account.</p><div id="g"></div><p id="m">__MESSAGE__</p></main>
<script src="https://accounts.google.com/gsi/client" onload="start()"></script>
<script>function start(){var id="__CLIENT__";if(!id)return;google.accounts.id.initialize({client_id:id,callback:async function(r){
var res=await fetch('/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential:r.credential})});
if(res.ok)location.replace('/');else document.getElementById('m').textContent='This account does not have access.'}});
google.accounts.id.renderButton(document.getElementById('g'),{theme:'outline',size:'large',shape:'pill'})}</script></body></html>"""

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
        if path == "/logout":
            return self.send(302, "", "text/plain", [("Location", "/"), ("Set-Cookie", "nx=; Path=/; Max-Age=0")])
        if not session_email(self.headers.get("Cookie")):
            if path in ("/", "/index.html"):
                page = LOGIN.replace("__CLIENT__", CLIENT_ID if READY else "").replace(
                    "__MESSAGE__", "" if READY else "Sign in is not configured yet.")
                return self.send(200, page, "text/html", [("Cross-Origin-Opener-Policy", "same-origin-allow-popups")])
            return self.send(401, {"error": "sign in required"})
        if path in FILES:
            name, kind = FILES[path]
            with open(os.path.join(ROOT, name), "rb") as f:
                return self.send(200, f.read(), kind)
        if path in ("/status", "/signals", "/candles") and not API_KEY:
            return self.send(503, {"error": "market data is not configured"})
        if path == "/status":
            # no AI provider is connected, so every model is reported offline
            return self.send(200, {"models": [{"name": n, "online": False} for n in AI_NAMES]})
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

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 20000 or "application/json" not in self.headers.get("Content-Type", ""):
                raise ValueError
            data = json.loads(self.rfile.read(length))
        except Exception:
            return self.send(400, {"error": "bad request"})
        if self.path == "/chat":
            if not session_email(self.headers.get("Cookie")):
                return self.send(401, {"error": "sign in required"})
            return self.send(200, {"reply": "AI chat models are not connected on this server yet."})
        if self.path != "/login" or not READY:
            return self.send(404, {"error": "not found"})
        try:
            info = id_token.verify_oauth2_token(data["credential"], google_requests.Request(), CLIENT_ID)
            email = info["email"].lower()
            if info.get("email_verified") is not True or email not in ALLOWED:
                raise ValueError
        except Exception:
            return self.send(403, {"error": "access denied"})
        cookie = f"nx={sign(email)}; Path=/; Max-Age={SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax"
        self.send(200, {"ok": True}, headers=[("Set-Cookie", cookie)])


if __name__ == "__main__":
    if not READY:
        print("Locked: set GOOGLE_CLIENT_ID, ALLOWED_EMAILS and SESSION_SECRET (32+ characters).", flush=True)
    if API_KEY:
        threading.Thread(target=refresh_forever, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8000"))), Handler).serve_forever()
