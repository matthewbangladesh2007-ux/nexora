#!/usr/bin/env python3
"""NEXORA: fixed 3m signal server. Python standard library only."""
import hashlib, json, os, random, re, socket, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

DHAKA = timezone(timedelta(hours=6))  # Bangladesh has no DST
TF, QUORUM, STALE = 180, 3, 300
ROOT = os.path.dirname(os.path.abspath(__file__))
BASES = {"EURUSD": 1.08, "GBPUSD": 1.27, "USDJPY": 150.0,
         "AUDUSD": 0.66, "USDCAD": 1.37, "EURJPY": 162.0}
PAIRS = list(BASES) + [p + "-OTC" for p in BASES]
SLOTS = threading.BoundedSemaphore(2)  # limits parallel paid API bursts


def env(*names, default=""):
    for n in names:
        v = os.environ.get(n, "").strip().strip("\"'").strip()
        if v:
            return v
    return default


def log(msg):
    print(f"[{datetime.now(DHAKA):%H:%M:%S}] {msg}", flush=True)


# ---------- market data ----------
def live_candles(pair):
    """1m Yahoo Finance data (unofficial, may be delayed) aggregated to 3m."""
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{pair}=X?interval=1m&range=1d"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=5) as r:
        res = json.load(r)["chart"]["result"][0]
    q, out, last = res["indicators"]["quote"][0], {}, 0
    for t, o, h, l, c in zip(res["timestamp"], q["open"], q["high"], q["low"], q["close"]):
        if None in (o, h, l, c):
            continue
        b, last = t // TF * TF, t
        if b not in out:
            out[b] = {"t": b, "o": o, "h": h, "l": l, "c": c}
        else:
            k = out[b]
            k.update(h=max(k["h"], h), l=min(k["l"], l), c=c)
    if time.time() - last > STALE:
        raise ValueError("stale data (market closed or feed lagging)")
    if len(out) < 10:
        raise ValueError("not enough candles")
    return [out[b] for b in sorted(out)][-30:]


def sim_candles(pair):
    """Deterministic synthetic candles. NOT market data."""
    base, now = BASES[pair.split("-")[0]], int(time.time()) // TF * TF

    def rnd(t, tag):
        seed = hashlib.sha256(f"{pair}{t}{tag}".encode()).digest()
        return random.Random(seed).uniform(-1, 1)

    out = []
    for t in range(now - 29 * TF, now + 1, TF):
        o, c = (base * (1 + 0.0006 * rnd(x, "p")) for x in (t - TF, t))
        w = base * 0.0002
        out.append({"t": t, "o": o, "c": c, "h": max(o, c) + w * abs(rnd(t, "h")),
                    "l": min(o, c) - w * abs(rnd(t, "l"))})
    return out


def markings(c):
    a, b, k = c[-3], c[-2], c[-1]
    rng = (k["h"] - k["l"]) or 1e-9
    body = abs(k["c"] - k["o"]) / rng
    up = (k["h"] - max(k["o"], k["c"])) / rng
    low = (min(k["o"], k["c"]) - k["l"]) / rng
    tags = []
    if body < 0.1:
        tags.append("DOJI")
    elif body > 0.7:
        tags.append("STRONG-BULL" if k["c"] > k["o"] else "STRONG-BEAR")
    if up > 0.6:
        tags.append("UPPER-REJECTION")
    if low > 0.6:
        tags.append("LOWER-REJECTION")
    if b["c"] < b["o"] and k["c"] > k["o"] and k["c"] >= b["o"] and k["o"] <= b["c"]:
        tags.append("BULL-ENGULFING")
    if b["c"] > b["o"] and k["c"] < k["o"] and k["c"] <= b["o"] and k["o"] >= b["c"]:
        tags.append("BEAR-ENGULFING")
    if k["h"] <= b["h"] and k["l"] >= b["l"]:
        tags.append("INSIDE-BAR")
    for name, sign in (("3-UP", 1), ("3-DOWN", -1)):
        if all((x["c"] - x["o"]) * sign > 0 for x in (a, b, k)):
            tags.append(name)
    return tags or ["NEUTRAL"]


def snapshot(pair):
    feed, note = "SIMULATED FEED", "OTC prices are broker-specific; no public feed"
    candles = None
    if not pair.endswith("-OTC"):
        try:
            candles, feed, note = live_candles(pair), "LIVE FEED", "Yahoo Finance 1m (unofficial)"
        except Exception as e:
            note = f"live feed unavailable: {type(e).__name__}: {e}"[:120]
            log(f"FEED {pair} {note}")
    candles = candles or sim_candles(pair)
    now_b = int(time.time()) // TF * TF
    closed = [x for x in candles if x["t"] < now_b]
    price = candles[-1]["c"]
    jpy = "JPY" in pair
    pip, step, dp = (0.01, 0.5, 3) if jpy else (0.0001, 0.005, 5)
    nearest = round(price / step) * step
    dist = abs(price - nearest) / pip
    five = closed[-6:]
    avg = sum(x["h"] - x["l"] for x in five) / len(five) or pip
    mom = max(-100, min(100, round((five[-1]["c"] - five[0]["c"]) / (avg * 3) * 100)))
    return {"pair": pair, "feed": feed, "feed_note": note, "price": round(price, dp),
            "round_number": round(nearest, dp), "distance_pips": round(dist, 1),
            "proximity": "ROUND-WALL" if dist <= 5 else "CLEAR",
            "momentum": mom, "markings": markings(closed),
            "candles": [[round(x[k], dp) for k in "ohlc"] for x in closed[-12:]]}


def pick(choice):
    if choice != "AUTO-BEST":
        return snapshot(choice)
    with ThreadPoolExecutor(6) as ex:
        snaps = list(ex.map(snapshot, BASES))
    live = [s for s in snaps if s["feed"] == "LIVE FEED"]
    return max(live or snaps, key=lambda s: abs(s["momentum"]) - (25 if s["proximity"] == "ROUND-WALL" else 0))


# ---------- council ----------
PROVIDERS = [
    ("Gemini", "gemini", ("GEMINI_API_KEY", "GOOGLE_API_KEY"), "GEMINI_MODEL", "gemini-3.5-flash-lite"),
    ("ChatGPT", "openai", ("OPENAI_API_KEY",), "OPENAI_MODEL", "gpt-6-luna"),
    ("Claude", "claude", ("ANTHROPIC_API_KEY",), "ANTHROPIC_MODEL", "claude-haiku-5-5"),
    ("DeepSeek", "deepseek", ("DEEPSEEK_API_KEY",), "DEEPSEEK_MODEL", "deepseek-v4-flash"),
    ("Groq", "groq", ("GROQ_API_KEY",), "GROQ_MODEL", "openai/gpt-oss-120b"),
]


def request_for(kind, key, model, prompt):
    msgs = [{"role": "user", "content": prompt}]
    if kind == "gemini":
        return (f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                {"x-goog-api-key": key},
                {"contents": [{"parts": [{"text": prompt}]}],
                 "generationConfig": {"responseMimeType": "application/json"}})
    if kind == "claude":
        return ("https://api.anthropic.com/v1/messages",
                {"x-api-key": key, "anthropic-version": "2023-06-01"},
                {"model": model, "max_tokens": 2000, "messages": msgs})
    url = {"openai": "https://api.openai.com/v1/chat/completions",
           "deepseek": "https://api.deepseek.com/chat/completions",
           "groq": "https://api.groq.com/openai/v1/chat/completions"}[kind]
    body = {"model": model, "messages": msgs}
    if kind == "openai":
        body["max_completion_tokens"] = 2000
    else:
        body["max_tokens"] = 2000
    if kind == "deepseek":
        body["thinking"] = {"type": "disabled"}
    if kind == "groq" and "gpt-oss" in model:
        body["reasoning_effort"] = "low"
    return url, {"Authorization": f"Bearer {key}"}, body


def reply_text(kind, data):
    if kind == "gemini":
        return "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"] if not p.get("thought"))
    if kind == "claude":
        return "".join(b.get("text", "") for b in data["content"] if b.get("type") == "text")
    return data["choices"][0]["message"]["content"]


def ask(provider, prompt, timeout):
    name, kind, keys, model_env, default = provider
    key, model = env(*keys), env(model_env, default=default)
    card = {"name": name, "model": model, "status": "NO_KEY", "reason": f"{keys[0]} not set",
            "vote": None, "latency_ms": None, "note": ""}
    if not key:
        log(f"AI {name} NO_KEY")
        return card
    start, code = time.monotonic(), None
    try:
        url, headers, body = request_for(kind, key, model, prompt)
        headers.update({"Content-Type": "application/json", "User-Agent": "NEXORA/1.0"})
        req = urllib.request.Request(url, json.dumps(body).encode(), headers)
        with urllib.request.urlopen(req, timeout=timeout) as r:
            code, raw = r.status, r.read()
        text = reply_text(kind, json.loads(raw))
        ans = json.loads(re.search(r"\{.*\}", text, re.S).group(0))
        vote = str(ans.get("vote", "")).upper().strip()
        if vote not in ("CALL", "PUT", "HOLD"):
            raise ValueError("vote not CALL/PUT/HOLD")
        card.update(status="LIVE", reason="", vote=vote, note=str(ans.get("reason", ""))[:140],
                    latency_ms=round((time.monotonic() - start) * 1000))
    except urllib.error.HTTPError as e:
        code = e.code
        detail = e.read(600).decode("utf-8", "replace").replace(key, "***")
        detail = " ".join(re.sub(r"(sk|gsk|AIza)[\w\-*]{6,}", "***", detail).split())
        card.update(status="ERROR", reason=f"HTTP {code}")
        log(f"AI {name} body: {detail[:300]}")
    except (TimeoutError, socket.timeout):
        card.update(status="TIMEOUT", reason=f"no reply in {timeout}s")
    except urllib.error.URLError as e:
        slow = isinstance(e.reason, (TimeoutError, socket.timeout))
        card.update(status="TIMEOUT" if slow else "ERROR", reason=f"network: {e.reason}"[:80])
    except Exception as e:
        card.update(status="INVALID" if code else "ERROR", reason=f"{type(e).__name__}: {e}".replace(key, "***")[:80])
    log(f"AI {name} {card['status']} http={code} {card['reason']}")
    return card


def council(prompt):
    try:
        timeout = min(10.0, max(8.0, float(env("AI_TIMEOUT", default="9"))))
    except ValueError:
        timeout = 9.0
    ex = ThreadPoolExecutor(len(PROVIDERS))
    futures = [ex.submit(ask, p, prompt, timeout) for p in PROVIDERS]
    done, _ = wait(futures, timeout=timeout + 0.5)  # hard wall-clock limit
    cards = []
    for p, f in zip(PROVIDERS, futures):
        if f in done:
            cards.append(f.result())
        else:
            log(f"AI {p[0]} TIMEOUT (wall clock)")
            cards.append({"name": p[0], "model": env(p[3], default=p[4]), "status": "TIMEOUT",
                          "reason": f"over {timeout}s", "vote": None, "latency_ms": None, "note": ""})
    ex.shutdown(wait=False)
    return cards


def timing():
    now = time.time()
    entry = (int(now) // TF + 1) * TF
    return {"server_ms": int(now * 1000), "entry_ms": entry * 1000,
            "entry_time": datetime.fromtimestamp(entry, DHAKA).strftime("%H:%M:%S"),
            "seconds_to_close": entry - int(now)}


def analyze(choice):
    started = int(time.time()) // TF
    s = pick(choice)
    prompt = ("You are one voter on a 3-minute candle direction panel. Judge only the data below. "
              "Vote HOLD if there is no clear edge. Reply with JSON only: "
              '{"vote":"CALL|PUT|HOLD","reason":"max 15 words"}\n'
              + json.dumps({k: s[k] for k in ("pair", "feed", "price", "round_number", "distance_pips",
                                              "proximity", "momentum", "markings", "candles")}))
    cards = council(prompt)
    votes = [c["vote"] for c in cards if c["status"] == "LIVE"]
    n, calls, puts = len(votes), votes.count("CALL"), votes.count("PUT")
    lead, top = ("CALL", calls) if calls >= puts else ("PUT", puts)
    direction, status = "HOLD", "NO-MAJORITY"
    if n < QUORUM:
        status = "LOW-QUORUM"
    elif top * 2 > n:
        direction, status = lead, "LOCKED"
    if s["feed"] != "LIVE FEED":
        if env("ALLOW_SIM_SIGNALS") != "1":
            direction, status = "HOLD", "SIM-FEED"
        elif status == "LOCKED":
            status = "DEMO"
    if int(time.time()) // TF != started:
        direction, status = "HOLD", "CANDLE-ROLLED"
    t = timing()
    why = {
        "LOCKED": f"{top} of {n} live votes agree on {direction}.",
        "DEMO": f"Demo only: {top} of {n} votes say {direction} on simulated prices.",
        "LOW-QUORUM": f"Quorum not met: {n} of 5 providers are live and {QUORUM} are required.",
        "NO-MAJORITY": f"No directional majority: {calls} CALL, {puts} PUT, {n - calls - puts} HOLD.",
        "SIM-FEED": "Held because the prices are simulated and cannot support a real signal.",
        "CANDLE-ROLLED": "A new candle opened during analysis. Run it again.",
    }[status]
    down = ", ".join(f"{c['name']} {c['status']}" for c in cards if c["status"] != "LIVE")
    wall = "close to" if s["proximity"] == "ROUND-WALL" else "clear of"
    rationale = (f"{why} {n}/5 live. Momentum is {s['momentum']:+d}; price is {wall} "
                 f"{s['round_number']} ({s['distance_pips']} pips). Next 3m candle opens "
                 f"{t['entry_time']} Dhaka time." + (f" Unavailable: {down}." if down else ""))
    s.pop("candles")
    log(f"RESULT {s['pair']} {direction} {status} live={n}")
    return {**s, **t, "direction": direction, "status": status, "live_votes": n,
            "council": cards, "rationale": rationale}


# ---------- HTTP ----------
class Handler(BaseHTTPRequestHandler):
    def send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def do_GET(self):
        url = urlparse(self.path)
        try:
            if url.path in ("/", "/index.html"):
                with open(os.path.join(ROOT, "index.html"), "rb") as f:
                    return self.send(200, f.read(), "text/html")
            if url.path == "/api/time":
                return self.send(200, timing())
            if url.path != "/api/analyze":
                return self.send(404, {"error": "not found"})
            pair = parse_qs(url.query).get("pair", ["AUTO-BEST"])[0].upper()
            if pair != "AUTO-BEST" and pair not in PAIRS:
                return self.send(400, {"error": "unsupported pair"})
            if not SLOTS.acquire(blocking=False):
                return self.send(429, {"error": "server busy, try again in a few seconds"})
            try:
                return self.send(200, analyze(pair))
            finally:
                SLOTS.release()
        except Exception as e:
            log(f"SERVER ERROR {type(e).__name__}: {e}")
            self.send(500, {"error": "internal error, see server logs"})

    do_HEAD = do_GET


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "10000"))
    log(f"NEXORA listening on 0.0.0.0:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
