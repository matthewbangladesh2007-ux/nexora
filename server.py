import asyncio, html, json, math, os, random, re, sqlite3, threading, time
from datetime import datetime, timedelta, timezone
from pathlib import Path
import httpx, requests
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

BASE = Path(__file__).parent
load_dotenv(BASE / ".env", encoding="utf-8-sig")
env = lambda k, d="": (os.getenv(k) or d).strip()
# Default token is for first test only: rotate it via @BotFather /revoke, then update .env
TG_TOKEN = env("TELEGRAM_BOT_TOKEN", "9086076703:AAF-dsXrwL0RGF9lrsUxFKehn3E6H1uOHIc")
ADMIN = env("TELEGRAM_ADMIN_CHAT_ID", "8531877899")
TD_KEY = env("TWELVE_DATA_API_KEY")
TZ = timezone(timedelta(hours=float(env("TZ_OFFSET_HOURS", "6"))))
TIMEOUT = float(env("AI_TIMEOUT", "20"))
PAIRS = {"EUR/USD": 1.085, "GBP/USD": 1.27, "USD/JPY": 150.0, "AUD/USD": 0.66}
HORIZONS = (2, 5, 10, 20)
O = "/chat/completions"
# name: (env prefix, kind, url, default model)
SLOTS = {
    "Gemini": ("GEMINI", "gemini", "https://generativelanguage.googleapis.com/v1beta/models/", "gemini-flash-latest"),
    "ChatGPT": ("OPENAI", "openai", "https://api.openai.com/v1" + O, "gpt-4o-mini"),
    "Claude": ("ANTHROPIC", "claude", "https://api.anthropic.com/v1/messages", "claude-haiku-5-5"),
    "DeepSeek": ("DEEPSEEK", "openai", "https://api.deepseek.com" + O, "deepseek-chat"),
    "Groq": ("GROQ", "openai", "https://api.groq.com/openai/v1" + O, "openai/gpt-oss-120b"),
    "Grok": ("XAI", "openai", "https://api.x.ai/v1" + O, "grok-4"),
    "Mistral": ("MISTRAL", "openai", "https://api.mistral.ai/v1" + O, "mistral-small-latest"),
    "Cohere": ("COHERE", "cohere", "https://api.cohere.com/v2/chat", "command-a-03-2025"),
    "Perplexity": ("PERPLEXITY", "openai", "https://api.perplexity.ai" + O, "sonar"),
    "Together": ("TOGETHER", "openai", "https://api.together.xyz/v1" + O, "meta-llama/Llama-3.3-70B-Instruct-Turbo"),
}
last_votes, state = {}, {"feed": "untested", "telegram": "starting"}

def db(sql, args=()):
    con = sqlite3.connect(BASE / "nexora_audit.db", timeout=10)
    con.row_factory = sqlite3.Row
    try:
        with con:
            cur = con.execute(sql, args)
            return [dict(r) for r in cur.fetchall()], cur.lastrowid
    finally:
        con.close()

db("CREATE TABLE IF NOT EXISTS signals(id INTEGER PRIMARY KEY, ts TEXT, pair TEXT, horizon INT, direction TEXT, confidence REAL, source TEXT, payload TEXT, outcome TEXT)")
db("CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)")

def paused():
    return bool(db("SELECT 1 FROM kv WHERE k='paused' AND v='1'")[0])

def simulated(pair, step):
    price, out, now = PAIRS[pair], [], time.time()
    for i in range(60):
        o = price
        price = o * (1 + random.gauss(0, 0.00012))
        w = o * abs(random.gauss(0, 0.00006))
        out.append({"t": now - (59 - i) * step * 60, "o": o, "h": max(o, price) + w, "l": min(o, price) - w, "c": price})
    return out

async def candles(pair, step):
    if TD_KEY:
        try:
            async with httpx.AsyncClient(timeout=10) as c:
                r = await c.get("https://api.twelvedata.com/time_series", params={"symbol": pair, "interval": f"{step}min", "outputsize": 60, "timezone": "UTC", "apikey": TD_KEY})
            rows = []
            for v in reversed(r.json()["values"]):
                t = datetime.fromisoformat(v["datetime"]).replace(tzinfo=timezone.utc).timestamp()
                rows.append({"t": t, "o": float(v["open"]), "h": float(v["high"]), "l": float(v["low"]), "c": float(v["close"])})
            if len(rows) >= 20:
                state["feed"] = "live (Twelve Data)"
                return rows, "LIVE"
        except Exception:
            pass
    state["feed"] = "SIMULATED (no key / error / rate limit)"
    return simulated(pair, step), "SIMULATED"

def indicators(k):
    tr = [max(b["h"] - b["l"], abs(b["h"] - a["c"]), abs(b["l"] - a["c"])) for a, b in zip(k, k[1:])]
    atr = sum(tr[-15:-1]) / 14  # excludes the last candle so a spike cannot inflate its own limit
    cl = [x["c"] for x in k]
    def ema(n):
        e = cl[0]
        for x in cl[1:]:
            e += 2 / (n + 1) * (x - e)
        return e
    d = [b - a for a, b in zip(cl[-15:], cl[-14:])]
    up, down = sum(x for x in d if x > 0), -sum(x for x in d if x < 0)
    rsi = 100 * up / (up + down) if up + down else 50
    return {"atr": atr, "ema9": ema(9), "ema21": ema(21), "rsi": round(rsi, 1), "range": k[-1]["h"] - k[-1]["l"], "price": cl[-1]}

def parse_vote(text):
    j = json.loads(re.search(r"\{.*\}", text, re.S).group(0))
    d, c, why = j["direction"], j["confidence"], j["reason"]
    if d not in ("UP", "DOWN", "SKIP") or type(c) not in (int, float) or not math.isfinite(c) or not 0 <= c <= 100 or not isinstance(why, str):
        raise ValueError("schema")
    return {"direction": d, "confidence": c, "reason": why[:300]}

async def ask(client, name, prompt):
    pre, kind, url, default = SLOTS[name]
    key, model = env(pre + "_API_KEY"), env(pre + "_MODEL", default)
    msgs = [{"role": "user", "content": prompt}]
    head, body = {"Authorization": "Bearer " + key}, {"model": model, "messages": msgs}
    if kind == "gemini":
        url += model + ":generateContent"
        head, body = {"x-goog-api-key": key}, {"contents": [{"parts": [{"text": prompt}]}]}
    elif kind == "claude":
        head = {"x-api-key": key, "anthropic-version": "2023-06-01"}
        body["max_tokens"] = 2000
    try:
        r = await asyncio.wait_for(client.post(url, headers=head, json=body), TIMEOUT)
        r.raise_for_status()
        j = r.json()
        if kind == "gemini":
            text = "".join(p.get("text", "") for p in j["candidates"][0]["content"]["parts"])
        elif kind in ("claude", "cohere"):
            blocks = j["content"] if kind == "claude" else j["message"]["content"]
            text = "".join(b.get("text", "") for b in blocks)
        else:
            text = j["choices"][0]["message"]["content"]
        vote = {"model": name, "ok": True, **parse_vote(text)}
    except Exception as e:
        code = getattr(getattr(e, "response", None), "status_code", "")
        vote = {"model": name, "ok": False, "direction": "SKIP", "confidence": 0, "reason": f"Failed: {type(e).__name__} {code}"}
    last_votes[name] = vote
    return vote

def esc(x):
    return html.escape(str(x))

def card(r):
    votes = "\n".join(f"• {esc(v['model'])}: <b>{v['direction']}</b> {v['confidence']:.0f}%" + ("" if v["ok"] else " (failed)") for v in r["votes"]) or "• কোনো AI key নেই"
    return (f"<b>NEXORA #{r['id']}</b>  {r['pair']} ({r['horizon']}m)\n<b>রায়: {r['direction']}</b> | Confidence {r['confidence']}% | Consensus {r['consensus']}%\n"
            f"সময়: {r['suggested_time']}\nEntry zone: <code>{r['entry_zone']}</code>\nNews/Spike: {esc(r['news_risk'])}\nData: {r['source']}\n{esc(r['action'])}\n\n{votes}")

def tg(method, timeout=10, **data):
    if not TG_TOKEN:
        return {}
    try:
        j = requests.post(f"https://api.telegram.org/bot{TG_TOKEN}/{method}", json=data, timeout=timeout).json()
        state["telegram"] = "connected" if j.get("ok") else "error: " + str(j.get("description"))
        return j
    except Exception as e:
        state["telegram"] = "error: " + type(e).__name__  # never log the URL (contains token)
        return {}

def send(text, sid=None):
    extra = {}
    if sid:
        extra["reply_markup"] = {"inline_keyboard": [[{"text": x, "callback_data": f"o:{sid}:{x}"} for x in ("WIN", "LOSS", "SKIP")]]}
    return tg("sendMessage", chat_id=ADMIN, text=text[:4000], parse_mode="HTML", **extra).get("ok", False)

def set_outcome(sid, outcome):
    if not db("SELECT 1 FROM signals WHERE id=?", (sid,))[0]:
        return False
    db("UPDATE signals SET outcome=? WHERE id=?", (outcome, sid))
    return True

def stats():
    return db("SELECT COUNT(*) total, COALESCE(SUM(outcome='WIN'),0) win, COALESCE(SUM(outcome='LOSS'),0) loss, COALESCE(SUM(outcome='SKIP'),0) skip FROM signals")[0][0]

def handle(u):
    q = u.get("callback_query")
    if q:
        if str(q["from"]["id"]) != ADMIN:
            return
        m = re.fullmatch(r"o:(\d+):(WIN|LOSS|SKIP)", q.get("data", ""))
        ok = m and set_outcome(int(m[1]), m[2])
        tg("answerCallbackQuery", callback_query_id=q["id"], text=f"#{m[1]} → {m[2]} সেভ হয়েছে" if ok else "পাওয়া যায়নি")
        return
    msg = u.get("message", {})
    if str(msg.get("chat", {}).get("id")) != ADMIN:
        return
    words = msg.get("text", "").split()
    cmd = words[0].split("@")[0] if words else ""
    if cmd in ("/pause", "/resume"):
        db("INSERT OR REPLACE INTO kv VALUES('paused',?)", ("1" if cmd == "/pause" else "0",))
        send("⏸ বিশ্লেষণ বন্ধ" if cmd == "/pause" else "▶️ বিশ্লেষণ চালু")
    elif cmd == "/start":
        send("<b>NEXORA প্রস্তুত</b>\n/status /connections /checklist /pause /resume")
    elif cmd == "/status":
        s = stats()
        send(f"অবস্থা: {'PAUSED' if paused() else 'ACTIVE'}\nSignals {s['total']} | WIN {s['win']} | LOSS {s['loss']} | SKIP {s['skip']}")
    elif cmd in ("/connections", "/checklist"):
        ai = "\n".join(f"{'✅' if env(v[0] + '_API_KEY') else '⬜'} {n}" for n, v in SLOTS.items())
        send(f"{ai}\nForex: {esc(state['feed'] if TD_KEY else 'SIMULATED (no key)')}\nTelegram: {esc(state['telegram'])}")

def poll():
    offset = 0
    tg("deleteWebhook")
    while True:
        j = {}
        try:
            j = requests.get(f"https://api.telegram.org/bot{TG_TOKEN}/getUpdates", params={"offset": offset, "timeout": 30}, timeout=40).json()
            state["telegram"] = "connected" if j.get("ok") else "error: " + str(j.get("description"))
            for u in j.get("result", []):
                offset = u["update_id"] + 1
                handle(u)
        except Exception as e:
            state["telegram"] = "error: " + type(e).__name__
        if not j.get("ok"):
            time.sleep(5)

app = FastAPI(title="NEXORA")
if TG_TOKEN:
    threading.Thread(target=poll, daemon=True).start()

class Analyze(BaseModel):
    pair: str
    horizon: int

class Outcome(BaseModel):
    id: int
    outcome: str

@app.get("/")
def index():
    return FileResponse(BASE / "index.html")

@app.get("/api/status")
def status():
    reg = [{"name": n, "configured": bool(env(v[0] + "_API_KEY")), "model": env(v[0] + "_MODEL", v[3]), "last_vote": last_votes.get(n)} for n, v in SLOTS.items()]
    logs = db("SELECT id,ts,pair,horizon,direction,confidence,source,outcome FROM signals ORDER BY id DESC LIMIT 10")[0]
    return {"paused": paused(), "ai": reg, "forex": state["feed"] if TD_KEY else "SIMULATED (no key)", "telegram": state["telegram"], "stats": stats(), "logs": logs}

@app.post("/api/analyze")
async def analyze(a: Analyze):
    if a.pair not in PAIRS or a.horizon not in HORIZONS:
        raise HTTPException(400, "শুধু 4টি pair এবং 2/5/10/20 মিনিট")
    if paused():
        raise HTTPException(423, "সিস্টেম PAUSED। Telegram-এ /resume পাঠান")
    step = 1 if a.horizon == 2 else 5
    k, source = await candles(a.pair, step)
    ind = indicators(k)
    spike = ind["range"] > 2.5 * ind["atr"]
    stale = time.time() - k[-1]["t"] > step * 60 * 3
    votes = []
    names = [n for n, v in SLOTS.items() if env(v[0] + "_API_KEY")]
    if names and not spike and not stale:
        recent = [[round(x[f], 5) for f in "ohlc"] for x in k[-30:]]
        prompt = (f"Forex {a.pair}, predict direction over the next {a.horizon} minutes. Data source: {source}. {step}m OHLC oldest first: {recent}. "
                  f"Indicators: {ind}. Choose SKIP if there is no clear edge. Reply ONLY with JSON: "
                  '{"direction":"UP|DOWN|SKIP","confidence":0-100,"reason":"short Bengali reason"}')
        async with httpx.AsyncClient(timeout=TIMEOUT) as c:
            votes = await asyncio.gather(*(ask(c, n, prompt) for n in names))
    valid = [v for v in votes if v["ok"]]
    direction, confidence, consensus = "SKIP", 0, 0
    if valid:
        top = max(("UP", "DOWN", "SKIP"), key=lambda d: sum(v["direction"] == d for v in valid))
        agree = [v for v in valid if v["direction"] == top]
        if len(agree) * 2 > len(valid):
            direction, consensus = top, round(100 * len(agree) / len(valid))
            confidence = 0 if top == "SKIP" else round(sum(v["confidence"] for v in agree) / len(agree))
    news = "স্বাভাবিক (ATR check only)"
    if spike:
        news = "HIGH (Spike Candle > 2.5x ATR)"
    elif stale:
        news = "STALE DATA (মার্কেট বন্ধ থাকতে পারে)"
    if source == "SIMULATED":
        action = "⚠️ ডেমো ডেটা: এই সিগন্যালে ট্রেড করবেন না"
    elif direction == "SKIP":
        action = "⛔ ট্রেড নেবেন না"
    else:
        action = f"{'🟢 UP' if direction == 'UP' else '🔴 DOWN'} মতামত: entry zone-এর বাইরে গেলে বাদ দিন"
    start = datetime.now(TZ).replace(second=0, microsecond=0) + timedelta(minutes=1)
    dp = 3 if "JPY" in a.pair else 5
    pad = 0.25 * ind["atr"]
    res = {"pair": a.pair, "horizon": a.horizon, "direction": direction, "confidence": confidence, "consensus": consensus, "source": source,
           "suggested_time": f"{start:%H:%M} → {start + timedelta(minutes=a.horizon):%H:%M} (UTC{start:%z})",
           "entry_zone": f"{ind['price'] - pad:.{dp}f} – {ind['price'] + pad:.{dp}f}", "news_risk": news, "action": action, "votes": votes}
    res["id"] = db("INSERT INTO signals(ts,pair,horizon,direction,confidence,source,payload) VALUES(?,?,?,?,?,?,?)",
                   (datetime.now(TZ).isoformat(timespec="seconds"), a.pair, a.horizon, direction, confidence, source, json.dumps(res, ensure_ascii=False)))[1]
    res["telegram_sent"] = await asyncio.to_thread(send, card(res), res["id"])
    return res

@app.post("/api/outcome")
def outcome(o: Outcome):
    if o.outcome not in ("WIN", "LOSS", "SKIP"):
        raise HTTPException(400, "WIN / LOSS / SKIP")
    if not set_outcome(o.id, o.outcome):
        raise HTTPException(404, "Signal পাওয়া যায়নি")
    return {"ok": True}
