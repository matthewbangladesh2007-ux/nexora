import datetime
import json
import math
import os
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8080"))
ROOT = os.path.dirname(os.path.abspath(__file__))
TFS = {"1m": 60, "2m": 120, "3m": 180, "5m": 300, "10m": 600}
FOREX = ("XAUUSD XAGUSD WTIUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD "
         "EURGBP EURJPY GBPJPY AUDJPY EURAUD EURCHF CADJPY CHFJPY").split()
FUTURES = {"XAUUSD": "GC=F", "XAGUSD": "SI=F", "WTIUSD": "CL=F"}
BASE = {"XAUUSD": 2600, "XAGUSD": 30, "WTIUSD": 70, "USDJPY": 150, "EURJPY": 162,
        "GBPJPY": 190, "AUDJPY": 98, "CADJPY": 108, "CHFJPY": 170}
STATIC = {"/": ("index.html", "text/html"), "/styles.css": ("styles.css", "text/css"),
          "/app.js": ("app.js", "application/javascript")}
# name: (key variable, model variable, endpoint)
MODELS = {
    "Claude": ("ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "https://api.anthropic.com/v1/messages"),
    "Gemini": ("GEMINI_API_KEY", "GEMINI_MODEL", "https://generativelanguage.googleapis.com/v1beta/models/"),
    "Groq": ("GROQ_API_KEY", "GROQ_MODEL", "https://api.groq.com/openai/v1/chat/completions"),
    "ChatGPT": ("OPENAI_API_KEY", "OPENAI_MODEL", "https://api.openai.com/v1/chat/completions"),
    "DeepSeek": ("DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "https://api.deepseek.com/chat/completions"),
}


def market_off(ts):
    utc = datetime.datetime.fromtimestamp(ts, datetime.timezone.utc)
    march = datetime.datetime(utc.year, 3, 8, 7, tzinfo=datetime.timezone.utc)
    start = march + datetime.timedelta(days=(6 - march.weekday()) % 7)
    nov = datetime.datetime(utc.year, 11, 1, 6, tzinfo=datetime.timezone.utc)
    end = nov + datetime.timedelta(days=(6 - nov.weekday()) % 7)
    ny = utc - datetime.timedelta(hours=4 if start <= utc < end else 5)
    day, hour = ny.weekday(), ny.hour
    return day == 5 or (day == 4 and hour >= 17) or (day == 6 and hour < 17)


def bucket(rows, sec):
    out = []
    for t, o, h, low, c in rows:
        key = t - t % sec
        if out and out[-1]["t"] == key:
            last = out[-1]
            last.update(h=max(last["h"], h), l=min(last["l"], low), c=c)
        else:
            out.append({"t": key, "o": o, "h": h, "l": low, "c": c})
    return out


def demo_rows(pair):
    base = BASE.get(pair, 1.1)
    seed = sum(map(ord, pair))

    def price(t):
        x = t / 60 + seed
        return base * (1 + 0.002 * math.sin(x / 37) + 0.0006 * math.sin(x / 5.3) + 0.0002 * math.sin(x * 2.1))

    now = int(time.time())
    rows = []
    for t in range(now - now % 60 - 6000 * 60, now + 1, 60):
        o, c = price(t), price(min(t + 60, now))
        rows.append((t, o, max(o, c) * 1.0001, min(o, c) * 0.9999, c))
    return rows


def forex_candles(pair, sec):
    symbol = FUTURES.get(pair, pair + "=X")
    url = ("https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(symbol)
           + "?interval=1m&range=5d")
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=6) as res:
            data = json.load(res)["chart"]["result"][0]
        q = data["indicators"]["quote"][0]
        rows = [(t - t % 60, o, h, low, c) for t, o, h, low, c in
                zip(data["timestamp"], q["open"], q["high"], q["low"], q["close"])
                if None not in (o, h, low, c)]
        if not rows:
            raise ValueError("empty feed")
        return "LIVE", bucket(rows, sec)[-500:]
    except (OSError, ValueError, KeyError, IndexError, TypeError):
        return "DEMO", bucket(demo_rows(pair), sec)[-500:]


def local_vote(name, candles):
    closes = [c["c"] for c in candles]

    def ema(n):
        value = closes[0]
        for x in closes[1:]:
            value += (x - value) * 2 / (n + 1)
        return value

    diffs = [b - a for a, b in zip(closes[-15:], closes[-14:])]
    total = sum(map(abs, diffs)) or 1
    strength = sum(d for d in diffs if d > 0) / total * 100
    last = candles[-1]
    score = {"Claude": ema(5) - ema(13), "Gemini": strength - 50, "Groq": closes[-1] - closes[-4],
             "ChatGPT": last["c"] - last["o"], "DeepSeek": closes[-1] - sum(closes[-20:]) / len(closes[-20:])}[name]
    vote = "BUY" if score > 0 else "SELL" if score < 0 else "HOLD"
    reason = {"Claude": "EMA 5/13 cross", "Gemini": "RSI balance", "Groq": "3-bar momentum",
              "ChatGPT": "Current candle body", "DeepSeek": "Distance from 20-bar mean"}[name]
    return {"model": name, "vote": vote, "reason": reason, "source": "LOCAL RULE"}


def ask_model(name, pair, tf, candles):
    key_var, model_var, url = MODELS[name]
    key, model = os.environ.get(key_var), os.environ.get(model_var)
    if not (key and model):
        return local_vote(name, candles)
    prompt = ("Pair %s, timeframe %s. Will the current candle close above or below its open? "
              "Reply with BUY, SELL or HOLD, then a reason under 10 words. Candles: %s"
              % (pair, tf, json.dumps(candles[-20:])))
    messages = [{"role": "user", "content": prompt}]
    headers = {"Content-Type": "application/json"}
    body = {"model": model, "messages": messages}
    if name == "Claude":
        headers.update({"x-api-key": key, "anthropic-version": "2023-06-01"})
        body["max_tokens"] = 200
    elif name == "Gemini":
        headers["x-goog-api-key"] = key
        url += urllib.parse.quote(model) + ":generateContent"
        body = {"contents": [{"parts": [{"text": prompt}]}]}
    else:
        headers["Authorization"] = "Bearer " + key
    try:
        req = urllib.request.Request(url, json.dumps(body).encode(), headers)
        with urllib.request.urlopen(req, timeout=8) as res:
            data = json.load(res)
        if name == "Claude":
            text = "".join(p.get("text", "") for p in data["content"])
        elif name == "Gemini":
            text = data["candidates"][0]["content"]["parts"][0]["text"]
        else:
            text = data["choices"][0]["message"]["content"]
        words = text.strip().split()
        vote = words[0].strip(".,:*").upper()
        if vote not in ("BUY", "SELL", "HOLD"):
            vote = "HOLD"
        return {"model": name, "vote": vote, "reason": " ".join(words[1:])[:90], "source": "LIVE API"}
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError):
        return {"model": name, "vote": "HOLD", "reason": "Provider call failed", "source": "API ERROR"}


class Handler(BaseHTTPRequestHandler):
    def send(self, code, body, kind="application/json"):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Owner", "MATTHEW")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if url.path in STATIC:
            name, kind = STATIC[url.path]
            with open(os.path.join(ROOT, name), "rb") as handle:
                return self.send(200, handle.read(), kind)
        if url.path == "/api/council/status":
            return self.send(200, [{"model": n, "live": bool(os.environ.get(k) and os.environ.get(m))}
                                   for n, (k, m, _) in MODELS.items()])
        if url.path == "/api/candles":
            q = dict(urllib.parse.parse_qsl(url.query))
            pair, tf = q.get("pair", ""), q.get("tf", "")
            if pair not in FOREX or tf not in TFS or q.get("cat") != "FOREX":
                return self.send(400, {"error": "Invalid pair, tf or cat"})
            source, candles = forex_candles(pair, TFS[tf])
            return self.send(200, {"source": source, "off": market_off(time.time()), "candles": candles})
        return self.send(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/api/analyze":
            return self.send(404, {"error": "Not found"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 100000:
                raise ValueError("bad size")
            data = json.loads(self.rfile.read(size))
            pair, tf = str(data["pair"])[:12], data["tf"]
            candles = [{k: float(c[k]) for k in "tohlc"} for c in data["candles"][-30:]]
            if not pair.isalnum() or tf not in TFS or len(candles) < 20:
                raise ValueError("bad input")
        except (ValueError, KeyError, TypeError):
            return self.send(400, {"error": "Need pair, tf and at least 20 candles"})
        with ThreadPoolExecutor(max_workers=5) as pool:
            council = list(pool.map(lambda n: ask_model(n, pair, tf, candles), MODELS))
        votes = [m["vote"] for m in council]
        signal = "BUY" if votes.count("BUY") >= 3 else "SELL" if votes.count("SELL") >= 3 else "HOLD"
        agree = round(votes.count(signal) / len(votes) * 100)
        return self.send(200, {"signal": signal, "agreement": agree, "council": council})


if __name__ == "__main__":
    print("Nexora Multi-TF on http://%s:%d" % (HOST, PORT))
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
