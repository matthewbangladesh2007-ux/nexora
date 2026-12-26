"""Nexora FX: forex/metal signal analyzer. Standard library only. Signals only, no order execution."""
import json, os, re, sqlite3, threading, time, urllib.parse, urllib.request
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DIR = Path(__file__).resolve().parent
if (DIR / ".env").is_file():
    for line in (DIR / ".env").read_text(encoding="utf-8-sig").splitlines():
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip())
env = os.environ.get

def key_of(name):
    # also accepts older names such as ANTHROPIC_API_KEY or GEMINI_API_KEY
    pre = name.replace("_KEY", "")[:5]
    return env(name) or next((v.strip() for k, v in os.environ.items() if k.startswith(pre) and "KEY" in k and v.strip()), "")
SYMBOLS = [s.strip() for s in env("SYMBOLS", "XAU/USD,EUR/USD,GBP/USD,USD/JPY,AUD/USD,USD/CAD").split(",") if "USD" in s]
BAR = 900  # M15
# keep the free data plan (800/day, 8/min) safe
SCAN_EVERY = max(BAR, int(len(SYMBOLS) * 86400 / 550))
OPEN_EVERY = 300

# name, key env, default model, OpenAI-compatible URL
AIS = [
 ("Claude", "ANTHROPIC_KEY", "claude-haiku-5-5", ""),
 ("Gemini", "GEMINI_KEY", "gemini-3.5-flash-lite", ""),
 ("ChatGPT", "OPENAI_KEY", "gpt-6-luna", "https://api.openai.com/v1/chat/completions"),
 ("DeepSeek", "DEEPSEEK_KEY", "deepseek-flash", "https://api.deepseek.com/chat/completions"),
 ("Groq", "GROQ_KEY", "openai/gpt-oss-20b", "https://api.groq.com/openai/v1/chat/completions"),
 ("Grok", "XAI_KEY", "grok-4", "https://api.x.ai/v1/chat/completions"),
 ("OpenRouter", "OPENROUTER_KEY", "openrouter/free", "https://openrouter.ai/api/v1/chat/completions"),
 ("Cohere", "COHERE_KEY", "command-a-03-2025", "https://api.cohere.ai/compatibility/v1/chat/completions"),
 ("SambaNova", "SAMBANOVA_KEY", "gpt-oss-120b", "https://api.sambanova.ai/v1/chat/completions"),
 ("NVIDIA", "NVIDIA_KEY", "openai/gpt-oss-120b", "https://integrate.api.nvidia.com/v1/chat/completions"),
]
STATUS = {n: {"name": n, "status": "KEY SET" if key_of(k) else "NO KEY", "vote": "-", "reason": ""} for n, k, _, _ in AIS}
CANDLES, FETCHED, ASKED, CALLS, NOTE = {}, {}, {}, deque(), {"text": "Starting"}

def http(url, headers=None, body=None):
    data = json.dumps(body).encode() if body else None
    req = urllib.request.Request(url, data, {"Content-Type": "application/json", "User-Agent": "NexoraFX/1.0", **(headers or {})})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())

def turso(sql, args):
    def val(a):
        if a is None:
            return {"type": "null"}
        if isinstance(a, int):
            return {"type": "integer", "value": str(a)}
        if isinstance(a, float):
            return {"type": "float", "value": a}
        return {"type": "text", "value": str(a)}
    url = env("TURSO_DATABASE_URL").replace("libsql://", "https://").rstrip("/") + "/v2/pipeline"
    d = http(url, {"Authorization": "Bearer " + env("TURSO_AUTH_TOKEN", "")},
             {"requests": [{"type": "execute", "stmt": {"sql": sql, "args": [val(a) for a in args]}}, {"type": "close"}]})
    first = d["results"][0]
    if first["type"] != "ok":
        raise RuntimeError("Database: " + first["error"]["message"])
    res = first["response"]["result"]
    cast = {"integer": int, "float": float, "text": str}
    return [{c["name"]: (None if v["type"] == "null" else cast[v["type"]](v["value"])) for c, v in zip(res["cols"], row)}
            for row in res["rows"]]

def db(sql, args=()):
    if env("TURSO_DATABASE_URL"):
        return turso(sql, args)
    con = sqlite3.connect(DIR / "trades.db", timeout=10)
    con.row_factory = sqlite3.Row
    with con:
        rows = [dict(r) for r in con.execute(sql, args)]
    con.close()
    return rows

db("""CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY, symbol TEXT, side TEXT, t INTEGER, entry REAL,
 sl REAL, tp1 REAL, tp2 REAL, votes TEXT, tp1_t INTEGER, checked INTEGER, result TEXT DEFAULT 'OPEN', exit REAL, pips REAL, usd REAL)""")

def market_open():
    d = datetime.now(timezone.utc)
    wd, h = d.weekday(), d.hour
    return not (wd == 5 or (wd == 4 and h >= 22) or (wd == 6 and h < 22))

def fetch(sym):
    now = time.time()
    while CALLS and now - CALLS[0] > 86400:
        CALLS.popleft()
    if len(CALLS) >= 780 or sum(now - c < 60 for c in CALLS) >= 7:
        return False
    CALLS.append(now)
    FETCHED[sym] = now
    q = urllib.parse.urlencode({"symbol": sym, "interval": "15min", "outputsize": 150, "timezone": "UTC", "apikey": key_of("TWELVEDATA_KEY")})
    d = http("https://api.twelvedata.com/time_series?" + q)
    if "values" not in d:
        raise RuntimeError(d.get("message", "No data"))
    rows = [{"t": int(datetime.fromisoformat(v["datetime"]).replace(tzinfo=timezone.utc).timestamp()),
             **{k[0]: float(v[k]) for k in ("open", "high", "low", "close")}} for v in d["values"]]
    CANDLES[sym] = sorted(rows, key=lambda x: x["t"])
    return True

def pip(sym):
    return 0.1 if sym.startswith("XAU") else 0.01 if ("JPY" in sym or sym.startswith("XAG")) else 0.0001

def pnl(sym, side, entry, price):
    """pips and USD at 0.01 lot, after an estimated spread."""
    spread = float(env("SPREAD_" + sym.replace("/", ""), 3 if sym.startswith("XAU") else 1.5))
    move = (price - entry) * (1 if side == "BUY" else -1) - spread * pip(sym)
    units = 1 if sym.startswith("XAU") else 50 if sym.startswith("XAG") else 1000
    usd = move * units / (price if sym.startswith("USD/") else 1)
    return round(move / pip(sym), 1), round(usd, 2)

def setup(rows):
    c = [r["c"] for r in rows]
    def ema(n):
        out = [c[0]]
        for v in c[1:]:
            out.append(out[-1] + (v - out[-1]) * 2 / (n + 1))
        return out
    fast, slow = ema(20), ema(50)
    diff = [b - a for a, b in zip(c[-15:], c[-14:])]
    up, down = sum(x for x in diff if x > 0), -sum(x for x in diff if x < 0)
    rsi = 100 * up / (up + down) if up + down else 50
    atr = sum(max(r["h"], p["c"]) - min(r["l"], p["c"]) for p, r in zip(rows[-15:], rows[-14:])) / 14
    if fast[-1] > slow[-1] and c[-2] <= fast[-2] and c[-1] > fast[-1] and 45 < rsi < 70:
        return "BUY", atr
    if fast[-1] < slow[-1] and c[-2] >= fast[-2] and c[-1] < fast[-1] and 30 < rsi < 55:
        return "SELL", atr
    return None, atr

def ask(ai, prompt):
    name, keyname, model, url = ai
    key, model = key_of(keyname), env(name.upper() + "_MODEL", model)
    if not key:
        return None
    try:
        msg = [{"role": "user", "content": prompt}]
        if name == "Claude":
            d = http("https://api.anthropic.com/v1/messages", {"x-api-key": key, "anthropic-version": "2023-06-01"},
                     {"model": model, "max_tokens": 1000, "messages": msg})
            text = "".join(b.get("text", "") for b in d["content"])
        elif name == "Gemini":
            d = http(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                     {"x-goog-api-key": key}, {"contents": [{"parts": [{"text": prompt}]}]})
            text = "".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
        else:
            d = http(url, {"Authorization": "Bearer " + key}, {"model": model, "messages": msg})
            text = d["choices"][0]["message"]["content"]
        j = json.loads(re.search(r"\{.*?\}", text, re.S).group(0))
        vote = str(j["signal"]).upper()
        if vote not in ("BUY", "SELL", "HOLD"):
            raise ValueError
        STATUS[name].update(status="ONLINE", vote=vote, reason=str(j.get("reason", ""))[:120])
        return vote
    except Exception as e:
        STATUS[name].update(status=f"ERROR {getattr(e, 'code', type(e).__name__)}", vote="-", reason="")
        return None

def scan(sym):
    closed = [r for r in CANDLES[sym] if r["t"] + BAR <= time.time()]
    if len(closed) < 60 or time.time() - closed[-1]["t"] > 2 * BAR + SCAN_EVERY or ASKED.get(sym) == closed[-1]["t"]:
        return
    ASKED[sym] = closed[-1]["t"]
    side, atr = setup(closed)
    if not side or db("SELECT 1 FROM trades WHERE symbol=? AND result='OPEN'", (sym,)):
        return
    votes = "Rules only"
    if any(key_of(a[1]) for a in AIS):
        bars = [[r["o"], r["h"], r["l"], r["c"]] for r in closed[-50:]]
        prompt = (f"{sym} M15 candles [open,high,low,close], oldest first: {bars}. A {side} setup appeared (EMA20/50 pullback). "
                  f"Stop 1.5 ATR, target 3 ATR, ATR={atr:.5f}. Would you take it? Answer {side} to take it, otherwise HOLD. "
                  'JSON only: {"signal":"BUY|SELL|HOLD","reason":"max 12 words"}')
        with ThreadPoolExecutor(10) as pool:
            got = [v for v in pool.map(lambda a: ask(a, prompt), AIS) if v]
        yes = got.count(side)
        if len(got) < 2 or yes / len(got) < 0.6:
            return
        votes = f"{yes}/{len(got)} AI agree"
    e, d = CANDLES[sym][-1]["c"], 1 if side == "BUY" else -1
    db("INSERT INTO trades(symbol,side,t,entry,sl,tp1,tp2,votes,checked) VALUES(?,?,?,?,?,?,?,?,?)",
       (sym, side, int(time.time()), e, e - d * 1.5 * atr, e + d * 1.5 * atr, e + d * 3 * atr, votes, CANDLES[sym][-1]["t"]))

def track(tr):
    d, tp1_t, checked = 1 if tr["side"] == "BUY" else -1, tr["tp1_t"], tr["checked"]
    for r in CANDLES.get(tr["symbol"], []):
        if r["t"] < checked or (r["t"] == checked and checked <= tr["t"] < checked + BAR and r["t"] + BAR <= tr["t"]):
            continue
        partial = r["t"] <= tr["t"] or r["t"] == tp1_t  # only the close is reliable here
        hi, lo = (r["c"], r["c"]) if partial else (r["h"], r["l"])
        best, worst = (hi, lo) if d == 1 else (lo, hi)
        stop = tr["entry"] if tp1_t else tr["sl"]
        result = price = None
        if d * (worst - stop) <= 0:  # if both are touched in one bar, count the stop
            result, price = ("BE" if tp1_t else "LOSS"), stop
        elif d * (best - tr["tp2"]) >= 0:
            result, price = "WIN", tr["tp2"]
        elif not tp1_t and d * (best - tr["tp1"]) >= 0:
            tp1_t = r["t"]
        if result:
            pips, usd = pnl(tr["symbol"], tr["side"], tr["entry"], price)
            db("UPDATE trades SET result=?,exit=?,pips=?,usd=?,tp1_t=? WHERE id=?", (result, price, pips, usd, tp1_t, tr["id"]))
            return
        if r["t"] + BAR <= time.time():
            checked = r["t"]
    db("UPDATE trades SET tp1_t=?,checked=? WHERE id=?", (tp1_t, checked, tr["id"]))

BUSY = {}

def engine():
    while True:
        try:
            if not key_of("TWELVEDATA_KEY"):
                NOTE["text"] = "Render-এর Environment-এ TWELVEDATA_KEY বসান"
            elif not market_open():
                NOTE["text"] = "Forex market closed (weekend)"
            else:
                NOTE["text"] = "Scanning M15"
                for sym in SYMBOLS:
                    if sym not in BUSY:
                        BUSY[sym] = db("SELECT * FROM trades WHERE symbol=? AND result='OPEN'", (sym,))
                    busy = BUSY[sym]
                    if time.time() - FETCHED.get(sym, 0) >= (OPEN_EVERY if busy else SCAN_EVERY) and fetch(sym):
                        for tr in busy:
                            track(tr)
                        scan(sym)
                        BUSY.pop(sym, None)
                        time.sleep(9)
        except Exception as e:
            NOTE["text"] = "Error: " + str(e).split("apikey")[0][:120]
        time.sleep(15)

def state():
    trades = db("SELECT * FROM trades ORDER BY id DESC LIMIT 500")
    daily = {}
    for t in trades:
        t["digits"] = 2 if pip(t["symbol"]) >= 0.01 else 5
        if t["result"] == "OPEN" and t["symbol"] in CANDLES:
            t["price"] = CANDLES[t["symbol"]][-1]["c"]
            t["pips"], t["usd"] = pnl(t["symbol"], t["side"], t["entry"], t["price"])
        day = (datetime.fromtimestamp(t["t"], timezone.utc) + timedelta(hours=6)).strftime("%Y-%m-%d")
        s = daily.setdefault((day, t["symbol"]), {"day": day, "symbol": t["symbol"], "signals": 0, "wins": 0, "losses": 0, "be": 0, "pips": 0, "usd": 0})
        s["signals"] += 1
        if t["result"] != "OPEN":
            s[{"WIN": "wins", "LOSS": "losses", "BE": "be"}[t["result"]]] += 1
            s["pips"] = round(s["pips"] + t["pips"], 1)
            s["usd"] = round(s["usd"] + t["usd"], 2)
    age = {s: int(time.time() - v) for s, v in FETCHED.items()}
    return {"note": NOTE["text"], "symbols": SYMBOLS, "age": age, "trades": trades[:40],
            "daily": sorted(daily.values(), key=lambda x: x["day"], reverse=True), "ai": list(STATUS.values())}

class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        files = {"/": ("index.html", "text/html"), "/styles.css": ("styles.css", "text/css"),
                 "/app.js": ("app.js", "application/javascript")}
        if u.path in files:
            name, kind = files[u.path]
            body, kind = (DIR / name).read_bytes(), kind + "; charset=utf-8"
        elif u.path == "/api/state":
            body, kind = json.dumps(state()).encode(), "application/json"
        elif u.path == "/api/candles":
            s = urllib.parse.parse_qs(u.query).get("s", [""])[0]
            body, kind = json.dumps(CANDLES.get(s, [])[-60:]).encode(), "application/json"
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_HEAD(self):
        self.send_response(200)
        self.end_headers()

if __name__ == "__main__":
    threading.Thread(target=engine, daemon=True).start()
    port = int(env("PORT", "8080"))
    print("Nexora FX on port", port)
    ThreadingHTTPServer(("0.0.0.0", port), H).serve_forever()
