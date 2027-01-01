"""Real AI voting. Keys come only from environment variables."""
import collections, json, os, re, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor, wait

def env(*names):
    low = {k.upper(): v.strip() for k, v in os.environ.items()}
    return next((low[n] for n in names if low.get(n)), "")

CF = env("CLOUDFLARE_ACCOUNT_ID", "CF_ACCOUNT_ID")
BASES = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "groq": "https://api.groq.com/openai/v1",
    "openrouter": "https://openrouter.ai/api/v1",
    "nvidia": "https://integrate.api.nvidia.com/v1",
    "cloudflare": f"https://api.cloudflare.com/client/v4/accounts/{CF}/ai/v1",
    "cohere": "https://api.cohere.ai/compatibility/v1",
    "deepseek": "https://api.deepseek.com",
    "mistral": "https://api.mistral.ai/v1",
    "anthropic": "https://api.anthropic.com/v1",
}
PREFIX = (("sk-ant-", "anthropic"), ("sk-or-", "openrouter"), ("gsk_", "groq"), ("nvapi-", "nvidia"), ("AIza", "gemini"), ("AQ.", "gemini"))
NAMED = (("OPENROUTER|OPEN_ROUTER", "openrouter"), ("GROQ", "groq"), ("NVIDIA|(^|_)NIM(_|$)", "nvidia"),
         ("CLOUDFLARE|(^|_)CF(_|$)", "cloudflare"), ("COHERE|COMMAND|^CO_API", "cohere"),
         ("GEMINI|GOOGLE|GEMMA", "gemini"), ("DEEPSEEK", "deepseek"), ("MISTRAL", "mistral"), ("ANTHROPIC|CLAUDE", "anthropic"))

KEY_NAMES = {}  # key value -> variable name (the value itself is never sent to the app)
key_log = {}  # (provider, key) -> (state, message) of its latest request


def find_keys():
    """Any sensible variable name works: GEMINI_API_KEY, GEMINI_KEY_2, GOOGLE_KEY, GLM_API_KEY ...
    A known key prefix decides the provider first, otherwise the variable name does."""
    found = {p: [] for p in BASES}
    for name, value in sorted(os.environ.items()):
        name, value = name.upper(), value.strip().strip("\"'")
        if not value or name.startswith("MODEL_") or name.endswith("ACCOUNT_ID") or not re.search("KEY|TOKEN|API", name):
            continue
        provider = next((p for start, p in PREFIX if value.startswith(start)), None) \
            or next((p for pattern, p in NAMED if re.search(pattern, name)), None)
        if provider and (provider != "cloudflare" or CF) and value not in found[provider]:
            found[provider].append(value)
            KEY_NAMES.setdefault(value, name)
    return found

PROVIDERS = find_keys()  # provider: [keys]
# AI: (word in model id, providers in order of preference)
AIS = {"Gemini": ("gemini", "gemini openrouter"), "GPT-OSS": ("gpt-oss", "groq openrouter nvidia"),
       "DeepSeek": ("deepseek", "deepseek openrouter nvidia"), "Qwen": ("qwen", "groq openrouter nvidia"),
       "Claude": ("claude", "anthropic"), "Mistral": ("mistral", "mistral openrouter nvidia"),
       "Nemotron": ("nemotron", "nvidia openrouter"), "Command": ("command", "cohere"),
       "GLM": ("glm", "cloudflare openrouter nvidia"), "Gemma": ("gemma", "gemini openrouter nvidia")}
DEFAULT = {("anthropic", "Claude"): "claude-haiku-5-5",
           ("cloudflare", "GLM"): "@cf/zai-org/glm-4.7-flash", ("cohere", "Command"): "command-a-03-2025"}
state = {n: {"name": n, "online": False, "why": "No API key found", "use": None} for n in AIS}
listed = {}

def http(provider, key, path, body=None, timeout=25):
    req = urllib.request.Request(BASES[provider] + path, json.dumps(body).encode() if body else None,
        {"Authorization": "Bearer " + key, "Content-Type": "application/json", "User-Agent": "nexora/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)

def models(name, provider, key):
    override = env("MODEL_" + name.upper().replace("-", "_"))
    if override:
        return [override]
    if (provider, name) in DEFAULT:
        return [DEFAULT[provider, name]]
    if (provider, key) not in listed:
        listed[provider, key] = [m["id"] for m in http(provider, key, "/models")["data"]]
    word = AIS[name][0]
    found = [m for m in listed[provider, key] if word in m.lower() and not re.search(
        "embed|guard|tts|image|vision|audio|whisper|rerank|safe|code|live|reward|parse", m.lower())]
    if provider == "openrouter":
        found = [m for m in found if m.endswith(":free")]
    # quick models first, so answers arrive before the deadline
    return sorted(sorted(found, reverse=True), key=lambda m: not re.search("flash|mini|instant|small|lite|haiku", m.lower()))[:3]

heard = {}  # model -> what its latest request did

CAP = {"groq": 10, "gemini": 12, "anthropic": 12, "cohere": 12}  # most seconds one request may take; others 30
cooling = {}  # route, or (provider, key) -> (until, state, message)
slow = collections.Counter()  # route -> timeouts in a row


def limit_for(provider):
    try:
        return float(env("AI_TIMEOUT_" + provider.upper()) or CAP.get(provider, 14))
    except ValueError:
        return CAP.get(provider, 14)


def classify(e):
    """(state, plain message). Only 401 and 403 are ever called a key problem."""
    code = getattr(e, "code", None)
    if code == 429:
        return "limited", "Rate limit reached, waiting (key is fine)"
    if code in (401, 403):
        return "auth", f"Key or access refused (HTTP {code})"
    if code == 402:
        return "credit", "No credit left (HTTP 402)"
    if code:
        return "error", f"Provider error (HTTP {code})"
    if isinstance(e, TimeoutError) or "timed out" in str(e):
        return "slow", "No reply in time"
    if isinstance(e, (urllib.error.URLError, OSError)):
        return "network", "Network problem"
    return "error", "Unexpected reply"


def penalise(route, e):
    kind, message = classify(e)
    pause, what = 0, route
    if kind == "limited":
        try:
            pause = max(20, float(e.headers.get("Retry-After") or 60))
        except (AttributeError, TypeError, ValueError):
            pause = 60
    elif kind in ("auth", "credit"):
        # 401 and 402 are about the key; 403 can be one model only
        pause, what = 900, route if e.code == 403 else (route[0], route[2])
    elif getattr(e, "code", None) == 404:
        pause = 3600
    elif kind == "slow":
        slow[route] += 1
        pause = 90 if slow[route] >= 2 else 0
    if pause:
        cooling[what] = (time.time() + pause, kind, message)
    return kind, message


def blocked(route):
    now = time.time()
    for what in (route, (route[0], route[2])):
        if what in cooling and cooling[what][0] > now:
            return cooling[what]
    return None


def routes(s):
    return [r for r in [s["use"], *s.get("spare", [])] if r]


def usable():
    return [s for s in state.values() if s["online"] and any(not blocked(r) for r in routes(s))]


def ready():
    """AIs that can be asked right now (connected and not cooling down)."""
    return len(usable())


def ask(provider, model, key, text, timeout=25, tokens=1000):
    try:
        out = _ask(provider, model, key, text, timeout, tokens)
    except Exception as e:
        key_log[provider, key] = classify(e)
        heard[model] = key_log[provider, key][1]
        raise
    heard[model] = "Answering" if out else "Empty reply"
    key_log[provider, key] = ("ok", "Working")
    return out

def _ask(provider, model, key, text, timeout, tokens):
    body = {"model": model, "max_tokens": tokens, "messages": [{"role": "user", "content": text}]}
    # thinking models answer late or run out of reply space: ask them to think less
    effort = {"gpt-oss": "low", "qwen3": "none"} if provider == "groq" else {}
    extra = next(({"reasoning_effort": v} for k, v in effort.items() if k in model), {})
    try:
        d = http(provider, key, "/chat/completions", {**body, **extra}, timeout)
    except urllib.error.HTTPError as e:
        if e.code != 400 or not extra:
            raise
        d = http(provider, key, "/chat/completions", body, timeout)
    return d["choices"][0]["message"].get("content") or ""

def check(name):
    s, reasons, temporary = state[name], [], False
    for provider in AIS[name][1].split():
        for key in PROVIDERS[provider]:
            try:
                try:
                    found = models(name, provider, key)
                except Exception as e:
                    key_log[provider, key] = classify(e)
                    raise
                why = "no matching model" if not found else ""
                for model in found:
                    try:
                        if ask(provider, model, key, "Reply with: OK").strip():
                            s.update(online=True, use=(provider, model, key), why=f"{provider}: {model}")
                            return
                        why = "empty reply"
                    except urllib.error.HTTPError as e:
                        why = f"HTTP {e.code}"
                        if e.code == 429:  # the key works, it is only rate limited
                            s.update(online=True, use=(provider, model, key), why=f"{provider}: busy, will retry")
                            return
                        temporary = temporary or e.code >= 500
                    except (TimeoutError, urllib.error.URLError):
                        why, temporary = "timeout", True
            except Exception as e:
                temporary = temporary or isinstance(e, (TimeoutError, urllib.error.URLError)) and getattr(e, "code", 500) in (429, 500, 502, 503, 504)
                why = f"{type(e).__name__} {getattr(e, 'code', '')}".strip()
            reasons.append(f"{provider}: {why}")
    if temporary and s["online"]:
        return  # keep the last good connection
    if any("429" in r for r in reasons):
        reasons.insert(0, "Rate limited, will retry (not a key problem)")
    s.update(online=False, use=None, why="; ".join(reasons) or "No API key found")

def spare(name):
    """Every other key, provider and model of this AI, used when the main one fails."""
    routes = []
    for provider in AIS[name][1].split():
        for key in PROVIDERS[provider]:
            try:
                routes += [(rank, (provider, m, key)) for rank, m in enumerate(models(name, provider, key)[:2])]
            except Exception:
                pass
    state[name]["spare"] = [r for _, r in sorted(routes, key=lambda x: x[0]) if r != state[name]["use"]][:12]


def check_forever():
    full = 0
    while True:
        names = list(AIS)
        if time.time() - full >= int(env("AI_CHECK_SECONDS") or 3600):
            full = time.time()
            listed.clear()
        else:
            names = [n for n in AIS if not state[n]["online"]]  # retry only the offline ones
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(check, names))
            list(pool.map(spare, names))
        time.sleep(300)

RULES = ("Use all the data: higher timeframe trend, support and resistance, candles, momentum, volatility and recent results. "
         "You MUST answer UP or DOWN for every item, never skip or hold. If unsure, give a low conf. ")
FOCUS = {"Gemini": "higher timeframe trend", "GPT-OSS": "support and resistance", "DeepSeek": "market structure (HH/HL, BOS, CHoCH)",
         "Qwen": "candlestick patterns", "Claude": "risk and what could go wrong with each side", "Mistral": "momentum (RSI, MACD)",
         "Nemotron": "volatility and ATR", "Command": "breakout versus rejection", "GLM": "liquidity sweeps and price gaps",
         "Gemma": "buying versus selling pressure"}
MIN_AGREE = 3  # fewer AIs agreeing with the code than this: no signal at all
timing = {}  # AI name -> {"sec": seconds of its latest answer, "late": bool, "time": when}
pool = ThreadPoolExecutor(80)


def read_votes(raw):
    """{id: vote} from a reply, skipping thinking text and code fences."""
    raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.S)
    decoder, found = json.JSONDecoder(), {}
    for m in re.finditer(r"\{", raw):
        try:
            item = decoder.raw_decode(raw, m.start())[0]
        except ValueError:
            continue
        for v in item.get("votes", [item]) if isinstance(item, dict) else []:
            try:
                side = str(v["vote"]).strip().upper()
                side = {"BUY": "UP", "SELL": "DOWN", "WAIT": "SKIP", "HOLD": "SKIP"}.get(side, side)
                if side in ("UP", "DOWN"):
                    found[str(v["id"])] = {"vote": side, "conf": max(0, min(100, int(float(v.get("conf") or 0)))),
                                           "reason": str(v.get("reason", ""))[:200]}
            except (KeyError, TypeError, ValueError):
                pass
    return found


def judge(items, seconds, on_vote=None):
    """Every online AI judges every item in one request. items: [{"id", ...}].
    Returns {id: [{"name", "vote", "conf", "reasons", "sec"}]}. Late answers are not counted."""
    team = [dict(s) for s in state.values() if s["online"] and s["use"]]  # cooling ones report why
    out = {i["id"]: [] for i in items}
    if not team or not items:
        return out
    text = ("You are a strict, independent short term market analyst. "
            "For EVERY item give your own direction. 'binary' means the direction of the NEXT candle of that timeframe; "
            "The last candle of a binary item is INCOMPLETE and still forming. 'forex' means the direction price is more likely to move by stop_distance first. "
            "Candles are [open,high,low,close], oldest first. " + RULES +
            'Reply only JSON: {"votes":[{"id":"..","vote":"UP|DOWN","conf":0-100,"reason":"one or two short English sentences naming the level, pattern or indicator that decided it"}]} '
            "Items: " + json.dumps(items, separators=(",", ":")))
    begin = time.time()

    def one(s):
        found, problem, todo = {}, "", items
        end = begin + seconds - 1
        chain = [r for r in routes(s) if not blocked(r)][:3]
        if not chain:
            waits = [blocked(r) for r in routes(s)]
            problem = min(waits)[2] if waits else "Not connected"
        n, retried = 0, False
        while n < len(chain) and todo:
            route, left = chain[n], end - time.time()
            n += 1
            if left < 3:
                break
            if blocked(route):
                continue
            share = left if n == len(chain) else min(left, max(8, left * 0.6))
            limit = min(share, limit_for(route[0]))
            tokens = min(3000, 1500 + 150 * len(todo))  # reply room counts against the free limit
            prompt = (f"Pay special attention to {FOCUS.get(s['name'], 'price action')}. " + text
                      + " Answer at once, keep reasons short. Required ids: " + ", ".join(i["id"] for i in todo))
            try:
                try:
                    raw = ask(*route, prompt, limit, tokens)
                except urllib.error.HTTPError as e:
                    if e.code not in (400, 413, 422):
                        raise
                    raw = ask(*route, prompt, max(3, min(end - time.time(), limit)), 900)  # refuses a big reply limit
                slow.pop(route, None)
                found.update(match(read_votes(raw), todo))
                todo = [i for i in items if i["id"] not in found]
                problem = "Reply could not be read" if todo else ""
            except Exception as e:
                kind, problem = penalise(route, e)
                print("judge error", s["name"], route[0], route[1], problem, flush=True)
                if not retried and (kind == "network" or getattr(e, "code", 0) in (500, 502, 503, 504)):
                    retried = True
                    time.sleep(1)
                    chain.insert(n, route)  # one quick retry, then the next route
        sec = time.time() - begin
        late = sec > seconds
        timing[s["name"]] = {"sec": round(sec, 1), "late": late, "time": int(time.time()), "problem": problem}
        if on_vote:
            on_vote(s["name"], {} if late else found, sec, "Too slow" if late else problem)
        return found

    jobs = {pool.submit(one, s): s["name"] for s in team}
    done, unfinished = wait(jobs, timeout=seconds)
    for job in unfinished:
        timing[jobs[job]] = {"sec": None, "late": True, "time": int(time.time()), "problem": "No reply in time"}
    for job in done:
        for key, vote in job.result().items():
            out[key].append({"name": jobs[job], "vote": vote["vote"], "conf": vote["conf"],
                             "reasons": [vote["reason"]] if vote["reason"] else [], "sec": timing[jobs[job]]["sec"]})
    return out


def match(found, items):
    """Models sometimes shorten an id (EURUSD for EURUSD-M1) or change its case."""
    out, plain = {}, lambda x: re.sub(r"[^A-Z0-9]", "", str(x).upper())
    for key, vote in found.items():
        hits = [i["id"] for i in items if plain(i["id"]) == plain(key)] \
            or [i["id"] for i in items if plain(i.get("pair", "")) == plain(key)]
        if len(hits) != 1 and len(items) == 1 and len(found) == 1:
            hits = [items[0]["id"]]
        if len(hits) == 1:
            out[hits[0]] = vote
    return out


def decide(side, strength, votes):
    """The owner's rule. side: UP or DOWN. A signal exists only when at least MIN_AGREE AIs agree with the code
    and more agree than disagree. AIs can stop a signal but never turn it round.
    Returns (show, final strength, agree, against)."""
    yes = sum(v["vote"] == side for v in votes)
    no = sum(v["vote"] in ("UP", "DOWN") and v["vote"] != side for v in votes)
    if yes < MIN_AGREE or yes <= no:
        return False, strength, yes, no
    return True, min(95, strength + round(10 * (yes - no) / (yes + no))), yes, no


def approved(signal):
    """True only for a saved signal that passed the AI rule. Older unchecked ones are never shown again."""
    side = {"BUY": "UP", "SELL": "DOWN"}.get(signal.get("side"), signal.get("side"))
    votes = [{"vote": {"BUY": "UP", "SELL": "DOWN", "WAIT": "SKIP"}.get(v.get("vote"), v.get("vote"))} for v in signal.get("votes") or []]
    return decide(side, 0, votes)[0]


def team():
    return [s["name"] for s in state.values() if s["online"] and s["use"]]


def online():
    return sum(bool(s["online"] and s["use"]) for s in state.values())


def health(s):
    if not s["online"]:
        why = s["why"].lower()
        return "no_key" if "no api key" in why else "auth" if "401" in why or "403" in why else "limited" if "429" in why else "offline"
    waits = [blocked(r) for r in routes(s)]
    return waits[0][1] if waits and all(waits) else "ready"


def keys_of(name):
    """Every key this AI can use: variable name and what happened last. Never the key itself."""
    out = []
    for provider in AIS[name][1].split():
        for key in PROVIDERS[provider]:
            kind, message = key_log.get((provider, key), ("untried", "Not used yet"))
            out.append({"name": KEY_NAMES.get(key, provider), "provider": provider, "state": kind, "note": message})
    return out


def status():
    return [{**{k: s[k] for k in ("name", "online", "why")}, "keys": keys_of(s["name"]), "state": health(s), "last": heard.get(s["use"][1], "") if s["use"] else "",
             "timing": timing.get(s["name"])} for s in state.values()]
