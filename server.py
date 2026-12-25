#!/usr/bin/env python3
"""
3-Minute Market Analysis Terminal - backend server.

Owner / Developer: MATTHEW
Runtime: Python 3.9+ standard library only (no pip install, no build step).
"""

from __future__ import annotations

import json
import math
import os
import re
import socket
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

__author__ = "MATTHEW"

OWNER = "MATTHEW"
SERVER_VERSION = "MarketTerminal/1.0 (Owner: MATTHEW)"
FEED_SOURCE = "NORMAL-LIVE-FEED"
TIMEFRAME = "3m"
ROUND_SECONDS = 180
BASE_DIR = Path(__file__).resolve().parent


def env_int(name: str, default: int, low: int, high: int) -> int:
    try:
        value = int(os.environ.get(name, "").strip() or default)
    except ValueError:
        value = default
    return max(low, min(high, value))


def env_str(name: str, default: str = "") -> str:
    return os.environ.get(name, "").strip() or default


HOST = env_str("HOST", "0.0.0.0")
PORT = env_int("PORT", 8000, 1, 65535)

TWELVEDATA_API_KEY = env_str("TWELVEDATA_API_KEY")
FEED_PRIMARY = env_str("FEED_PRIMARY", "twelvedata" if TWELVEDATA_API_KEY else "yahoo").lower()
ALLOW_YAHOO_FEED = env_str("ALLOW_YAHOO_FEED", "true").lower() in ("1", "true", "yes")
TWELVEDATA_CACHE_SECONDS = env_int("TWELVEDATA_CACHE_SECONDS", 60, 5, 120)
YAHOO_CACHE_SECONDS = env_int("YAHOO_CACHE_SECONDS", 10, 5, 120)
FEED_STALE_SECONDS = env_int("FEED_STALE_SECONDS", 360, 180, 1800)
FEED_TIMEOUT_SECONDS = env_int("FEED_TIMEOUT_SECONDS", 8, 2, 30)

AI_TIMEOUT_SECONDS = env_int("AI_TIMEOUT_SECONDS", 15, 3, 40)
MIN_LIVE_VOTES = env_int("MIN_LIVE_VOTES", 2, 1, 5)
ANALYSIS_CACHE_SECONDS = env_int("ANALYSIS_CACHE_SECONDS", 60, 0, 180)
ANALYZE_MAX_PER_MINUTE = env_int("ANALYZE_MAX_PER_MINUTE", 12, 1, 600)

CANDLE_LIMIT = 80
MINUTE_BARS = CANDLE_LIMIT * 3 + 3
MIN_CANDLES_FOR_ANALYSIS = 22
MAX_UPSTREAM_BYTES = 8 * 1024 * 1024
USER_AGENT = "Mozilla/5.0 (compatible; MarketTerminal/1.0)"

PAIRS = {
    "EURUSD": {"twelve": "EUR/USD", "yahoo": "EURUSD=X"},
    "GBPUSD": {"twelve": "GBP/USD", "yahoo": "GBPUSD=X"},
    "USDJPY": {"twelve": "USD/JPY", "yahoo": "USDJPY=X"},
    "AUDUSD": {"twelve": "AUD/USD", "yahoo": "AUDUSD=X"},
    "USDCAD": {"twelve": "USD/CAD", "yahoo": "USDCAD=X"},
    "NZDUSD": {"twelve": "NZD/USD", "yahoo": "NZDUSD=X"},
    "EURJPY": {"twelve": "EUR/JPY", "yahoo": "EURJPY=X"},
    "GBPJPY": {"twelve": "GBP/JPY", "yahoo": "GBPJPY=X"},
    "XAUUSD": {"twelve": "XAU/USD", "yahoo": None},
}

_raw_auto = [p.strip().upper() for p in env_str("AUTO_PAIRS", ",".join(PAIRS.keys())).split(",") if p.strip()]
AUTO_PAIRS = [p for p in _raw_auto if p in PAIRS] or list(PAIRS.keys())

STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
}

PROVIDERS = (
    {
        "name": "Groq", "kind": "openai", "key_env": "GROQ_API_KEY",
        "model_env": "GROQ_MODEL", "url_env": "GROQ_BASE_URL",
        "default_url": "https://api.groq.com/openai/v1/chat/completions",
    },
    {
        "name": "Gemini", "kind": "gemini", "key_env": "GEMINI_API_KEY",
        "model_env": "GEMINI_MODEL", "url_env": "GEMINI_BASE_URL",
        "default_url": "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
    },
    {
        "name": "ChatGPT", "kind": "openai", "key_env": "OPENAI_API_KEY",
        "model_env": "OPENAI_MODEL", "url_env": "OPENAI_BASE_URL",
        "default_url": "https://api.openai.com/v1/chat/completions",
    },
    {
        "name": "Claude", "kind": "anthropic", "key_env": "ANTHROPIC_API_KEY",
        "model_env": "ANTHROPIC_MODEL", "url_env": "ANTHROPIC_BASE_URL",
        "default_url": "https://api.anthropic.com/v1/messages",
    },
    {
        "name": "DeepSeek", "kind": "openai", "key_env": "DEEPSEEK_API_KEY",
        "model_env": "DEEPSEEK_MODEL", "url_env": "DEEPSEEK_BASE_URL",
        "default_url": "https://api.deepseek.com/chat/completions",
    },
)

SYSTEM_PROMPT = (
    "You are one member of a five-model market analysis council. Use only the supplied "
    "3-minute candle data for one instrument; the final candle is still forming. Judge the "
    "short-term directional bias of the current candle context. Reply with exactly one JSON "
    'object and nothing else: {"verdict":"BUY"|"SELL"|"HOLD","confidence":<integer 0-100>,'
    '"reason":"<one or two English sentences, at most 240 characters>"}. Choose HOLD when the '
    "evidence is weak or mixed. Never invent news, prices or data."
)

FEED_POOL = ThreadPoolExecutor(max_workers=len(PAIRS), thread_name_prefix="feed")
AI_POOL = ThreadPoolExecutor(max_workers=25, thread_name_prefix="council")


def log(message: str) -> None:
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    print(f"[{stamp}] {message}", flush=True)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def round_of(timestamp: float) -> int:
    return int((timestamp % 86400) // ROUND_SECONDS) + 1


def authorize_request(headers, path: str) -> bool:
    """AUTH HOOK: plug session or token validation in here. This build is open access."""
    return True


def http_json(url: str, headers: dict | None = None, payload: dict | None = None, timeout: float = 8):
    request_headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    request_headers.update(headers or {})
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        request_headers["Content-Type"] = "application/json"
    request = urllib.request.Request(
        url, data=body, headers=request_headers, method="POST" if body else "GET"
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read(MAX_UPSTREAM_BYTES).decode("utf-8"))


class FeedError(Exception):
    """Raised when a data provider cannot supply usable bars."""


def clean_bar(t, o, h, l, c, v=0):
    try:
        t, o, h, l, c = int(t), float(o), float(h), float(l), float(c)
        v = float(v or 0)
    except (TypeError, ValueError):
        return None
    if not all(math.isfinite(x) and x > 0 for x in (o, h, l, c)):
        return None
    if t > time.time() + 90:
        return None
    volume = v if math.isfinite(v) and v > 0 else 0
    return (t, o, max(o, h, c), min(o, l, c), c, volume)


def fetch_twelvedata(pair: str) -> list:
    if not TWELVEDATA_API_KEY:
        raise FeedError("Twelve Data key not configured")
    query = urllib.parse.urlencode({
        "symbol": PAIRS[pair]["twelve"], "interval": "1min",
        "outputsize": str(MINUTE_BARS), "timezone": "UTC",
        "apikey": TWELVEDATA_API_KEY,
    })
    data = http_json(f"https://api.twelvedata.com/time_series?{query}", timeout=FEED_TIMEOUT_SECONDS)
    if data.get("status") != "ok":
        raise FeedError(f"Twelve Data error code {data.get('code')}")
    bars = []
    for row in data.get("values", []):
        stamp = datetime.strptime(row["datetime"], "%Y-%m-%d %H:%M:%S")
        bar = clean_bar(
            stamp.replace(tzinfo=timezone.utc).timestamp(),
            row.get("open"), row.get("high"), row.get("low"), row.get("close"), row.get("volume"),
        )
        if bar:
            bars.append(bar)
    if not bars:
        raise FeedError("Twelve Data returned no bars")
    return sorted(bars)


def fetch_yahoo_range(symbol: str, span: str) -> list:
    url = (
        "https://query1.finance.yahoo.com/v8/finance/chart/"
        f"{urllib.parse.quote(symbol)}?interval=1m&range={span}"
    )
    data = http_json(url, timeout=FEED_TIMEOUT_SECONDS)
    result = (data.get("chart") or {}).get("result") or []
    if not result:
        return []
    stamps = result[0].get("timestamp") or []
    quote = ((result[0].get("indicators") or {}).get("quote") or [{}])[0]
    columns = [quote.get(key) or [] for key in ("open", "high", "low", "close", "volume")]
    bars = []
    for index, stamp in enumerate(stamps):
        values = [column[index] if index < len(column) else None for column in columns]
        bar = clean_bar(stamp, *values)
        if bar:
            bars.append(bar)
    return sorted(bars)


def fetch_yahoo(pair: str) -> list:
    symbol = PAIRS[pair]["yahoo"]
    if not ALLOW_YAHOO_FEED or not symbol:
        raise FeedError("Yahoo feed not available for this pair")
    bars = fetch_yahoo_range(symbol, "1d")
    if len(bars) < MINUTE_BARS:
        longer = fetch_yahoo_range(symbol, "5d")
        if len(longer) > len(bars):
            bars = longer
    if not bars:
        raise FeedError("Yahoo returned no bars")
    return bars[-MINUTE_BARS:]


def fetch_minutes(pair: str):
    providers = [
        ("twelvedata", fetch_twelvedata, TWELVEDATA_CACHE_SECONDS),
        ("yahoo", fetch_yahoo, YAHOO_CACHE_SECONDS),
    ]
    if FEED_PRIMARY == "yahoo":
        providers.reverse()
    failures = []
    for name, fetcher, ttl in providers:
        try:
            return fetcher(pair), ttl
        except urllib.error.HTTPError as error:
            failures.append(f"{name}: HTTP {error.code}")
        except FeedError as error:
            failures.append(f"{name}: {error}")
        except Exception as error:
            failures.append(f"{name}: {type(error).__name__}")
    raise FeedError("; ".join(failures))


_feed_cache: dict = {}
_feed_locks = {pair: threading.Lock() for pair in PAIRS}


def load_feed(pair: str) -> dict:
    with _feed_locks[pair]:
        entry = _feed_cache.get(pair)
        if entry and time.monotonic() - entry["at"] < entry["ttl"]:
            return entry
        try:
            bars, ttl = fetch_minutes(pair)
            entry = {"at": time.monotonic(), "ttl": ttl, "bars": bars, "ok": True}
        except FeedError as error:
            log(f"FEED {pair} unavailable ({error})")
            entry = {"at": time.monotonic(), "ttl": 10, "bars": entry["bars"] if entry else [], "ok": False}
        _feed_cache[pair] = entry
        return entry


def is_flat(bars: list) -> bool:
    tail = bars[-10:]
    return (
        len(tail) == 10
        and all(bar[2] == bar[3] for bar in tail)
        and len({bar[4] for bar in tail}) == 1
    )


def market_status(bars: list, fetch_ok: bool, now: float) -> str:
    if bars and now - bars[-1][0] <= FEED_STALE_SECONDS:
        return "CLOSED" if is_flat(bars) else "LIVE"
    if fetch_ok and bars:
        return "CLOSED"
    return "NO_FEED"


def aggregate_candles(bars: list) -> list:
    candles: list = []
    for t, o, h, l, c, v in bars:
        bucket = t - t % ROUND_SECONDS
        if candles and candles[-1]["t"] == bucket:
            candle = candles[-1]
            candle["h"] = max(candle["h"], round(h, 6))
            candle["l"] = min(candle["l"], round(l, 6))
            candle["c"] = round(c, 6)
            candle["v"] += v
        else:
            candles.append({
                "t": bucket, "o": round(o, 6), "h": round(h, 6),
                "l": round(l, 6), "c": round(c, 6), "v": v,
            })
    for candle in candles:
        candle["v"] = int(round(candle["v"]))
    return candles[-CANDLE_LIMIT:]


def snapshot(pair: str):
    entry = load_feed(pair)
    status = market_status(entry["bars"], entry["ok"], time.time())
    return status, aggregate_candles(entry["bars"])


def ema(values: list, period: int) -> float:
    factor = 2 / (period + 1)
    result = values[0]
    for value in values[1:]:
        result = value * factor + result * (1 - factor)
    return result


def rsi(values: list, period: int = 14) -> float:
    deltas = [b - a for a, b in zip(values, values[1:])]
    if len(deltas) < period:
        return 50.0
    gain = sum(max(d, 0) for d in deltas[:period]) / period
    loss = sum(max(-d, 0) for d in deltas[:period]) / period
    for delta in deltas[period:]:
        gain = (gain * (period - 1) + max(delta, 0)) / period
        loss = (loss * (period - 1) + max(-delta, 0)) / period
    if loss == 0:
        return 100.0 if gain > 0 else 50.0
    return 100 - 100 / (1 + gain / loss)


def features(candles: list) -> dict:
    closes = [c["c"] for c in candles]
    ranges = [
        max(c["h"] - c["l"], abs(c["h"] - p["c"]), abs(c["l"] - p["c"]))
        for p, c in zip(candles, candles[1:])
    ][-14:]
    high20 = max(c["h"] for c in candles[-20:])
    low20 = min(c["l"] for c in candles[-20:])
    span = high20 - low20
    return {
        "close": closes[-1],
        "ema9": round(ema(closes, 9), 6),
        "ema21": round(ema(closes, 21), 6),
        "rsi14": round(rsi(closes), 1),
        "atr14": round(sum(ranges) / max(len(ranges), 1), 6),
        "momentum5": round(closes[-1] - closes[-6], 6),
        "high20": high20,
        "low20": low20,
        "range_position_pct": round((closes[-1] - low20) / span * 100) if span else 50,
    }


def setup_score(candles: list) -> float:
    f = features(candles)
    atr = f["atr14"] or 1e-9
    return (
        abs(f["ema9"] - f["ema21"]) / atr
        + abs(f["rsi14"] - 50) / 25
        + abs(f["momentum5"]) / (atr * 3)
    )


_link_status = {provider["name"]: "OFFLINE" for provider in PROVIDERS}


def member(name: str, status: str, verdict: str = "HOLD", confidence: int = 0, reason: str = "") -> dict:
    return {"name": name, "status": status, "verdict": verdict, "confidence": confidence, "reason": reason}


def idle_council(reason: str) -> list:
    return [member(p["name"], _link_status[p["name"]], reason=reason) for p in PROVIDERS]


def plain_text(value, limit: int = 280) -> str:
    text = str(value).replace("\u2019", "'").replace("\u2013", "-").replace("\u2014", "-")
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"[^\x20-\x7E]", "", text).strip()
    return text[:limit]


def parse_vote(text: str) -> dict:
    decoder = json.JSONDecoder()
    for match in re.finditer(r"\{", text):
        try:
            data, _ = decoder.raw_decode(text[match.start():])
        except ValueError:
            continue
        if not isinstance(data, dict):
            continue
        verdict = str(data.get("verdict", "")).upper()
        if verdict not in ("BUY", "SELL", "HOLD"):
            continue
        confidence = float(data.get("confidence", 0))
        if not math.isfinite(confidence):
            raise ValueError("confidence is not finite")
        return {
            "verdict": verdict,
            "confidence": int(round(max(0, min(100, confidence)))),
            "reason": plain_text(data.get("reason", "")) or "No rationale supplied.",
        }
    raise ValueError("no vote object found")


def call_provider(provider: dict, key: str, model: str, prompt: str) -> str:
    base_url = env_str(provider["url_env"], provider["default_url"])
    if provider["kind"] == "gemini":
        url = base_url.format(model=urllib.parse.quote(model, safe=""))
        data = http_json(
            url,
            headers={"x-goog-api-key": key},
            payload={
                "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json"},
            },
            timeout=AI_TIMEOUT_SECONDS,
        )
        candidates = data.get("candidates") or []
        parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
        return "".join(p.get("text", "") for p in parts if not p.get("thought"))
    if provider["kind"] == "anthropic":
        data = http_json(
            base_url,
            headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
            payload={
                "model": model, "max_tokens": 2048, "system": SYSTEM_PROMPT,
                "messages": [{"role": "user", "content": prompt}],
            },
            timeout=AI_TIMEOUT_SECONDS,
        )
        content = data.get("content") or []
        return "".join(b.get("text", "") for b in content if b.get("type") == "text")
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
    }
    if "gpt-oss" in model or model.startswith("gpt-6"):
        payload["reasoning_effort"] = "low"
    if provider["name"] == "DeepSeek":
        payload["thinking"] = {"type": "disabled"}
    data = http_json(
        base_url,
        headers={"Authorization": f"Bearer {key}"},
        payload=payload,
        timeout=AI_TIMEOUT_SECONDS,
    )
    choices = data.get("choices") or []
    return ((choices[0].get("message") or {}).get("content") or "") if choices else ""


def poll_member(provider: dict, key: str, model: str, prompt: str) -> dict:
    name = provider["name"]
    try:
        vote = parse_vote(call_provider(provider, key, model, prompt))
        return member(name, "LIVE", vote["verdict"], vote["confidence"], vote["reason"])
    except urllib.error.HTTPError as error:
        log(f"AI {name} returned HTTP {error.code}")
        return member(name, "OFFLINE", reason=f"Provider returned HTTP {error.code}.")
    except (socket.timeout, TimeoutError):
        return member(name, "TIMEOUT", reason="Provider did not answer in time.")
    except urllib.error.URLError as error:
        if isinstance(error.reason, (socket.timeout, TimeoutError)):
            return member(name, "TIMEOUT", reason="Provider did not answer in time.")
        log(f"AI {name} connection failed")
        return member(name, "OFFLINE", reason="Could not connect to the provider.")
    except Exception as error:
        log(f"AI {name} reply rejected ({type(error).__name__})")
        return member(name, "OFFLINE", reason="Provider reply was not a valid vote.")


def run_council(pair: str, candles: list) -> list:
    prompt = json.dumps({
        "instrument": pair, "timeframe": TIMEFRAME, "indicators": features(candles),
        "candles_ohlc_oldest_first": [[c["o"], c["h"], c["l"], c["c"]] for c in candles[-30:]],
    }, separators=(",", ":"))
    results, pending = {}, {}
    for provider in PROVIDERS:
        key = env_str(provider["key_env"])
        model = env_str(provider["model_env"])
        if key and model:
            pending[AI_POOL.submit(poll_member, provider, key, model, prompt)] = provider["name"]
        else:
            missing_reason = (
                "API key is not configured on the server."
                if not key else f"{provider['model_env']} is not configured on the server."
            )
            results[provider["name"]] = member(provider["name"], "OFFLINE", reason=missing_reason)
    done, late = wait(pending, timeout=AI_TIMEOUT_SECONDS + 1)
    for future in done:
        results[pending[future]] = future.result()
    for future in late:
        future.cancel()
        name = pending[future]
        results[name] = member(name, "TIMEOUT", reason="Provider did not answer in time.")
    for name, row in results.items():
        _link_status[name] = row["status"]
    return [results[provider["name"]] for provider in PROVIDERS]


def consensus(council: list, candles: list):
    live = [m for m in council if m["status"] == "LIVE"]
    if len(live) < MIN_LIVE_VOTES:
        return (
            "HOLD", 0,
            f"Only {len(live)} of {len(council)} council models responded; "
            f"{MIN_LIVE_VOTES} are required. Verdict held at HOLD.",
        )
    groups = {v: [m for m in live if m["verdict"] == v] for v in ("BUY", "SELL", "HOLD")}
    verdict = "HOLD"
    for side in ("BUY", "SELL"):
        if len(groups[side]) * 2 > len(live):
            verdict = side
    backers = groups[verdict]
    confidence = 0
    if backers:
        average = sum(m["confidence"] for m in backers) / len(backers)
        confidence = int(round(average * len(backers) / len(live)))
    f = features(candles)
    trend = "above" if f["ema9"] > f["ema21"] else "below"
    summary = (
        f"Council {verdict}: {len(groups['BUY'])} BUY, {len(groups['SELL'])} SELL, "
        f"{len(groups['HOLD'])} HOLD from {len(live)} live models. EMA9 is {trend} EMA21, "
        f"RSI14 {f['rsi14']}, price at {f['range_position_pct']}% of the 20-candle range."
    )
    return verdict, confidence, summary


class RateLimited(Exception):
    """Raised when the AI analysis budget for the current minute is spent."""


_analysis_cache: dict = {}
_analysis_locks = {pair: threading.Lock() for pair in PAIRS}
_analysis_calls: deque = deque()
_rate_lock = threading.Lock()


def spend_analysis_budget() -> None:
    if not any(env_str(p["key_env"]) and env_str(p["model_env"]) for p in PROVIDERS):
        return
    with _rate_lock:
        now = time.monotonic()
        while _analysis_calls and now - _analysis_calls[0] > 60:
            _analysis_calls.popleft()
        if len(_analysis_calls) >= ANALYZE_MAX_PER_MINUTE:
            raise RateLimited()
        _analysis_calls.append(now)


def payload(pair: str, mode: str, status: str, candles: list, verdict: str,
            confidence: int, summary: str, council: list) -> dict:
    if status == "LIVE":
        number = round_of(time.time())
    else:
        number = round_of(candles[-1]["t"]) if candles else 0
        verdict, confidence = "HOLD", 0
    return {
        "owner": OWNER, "pair": pair, "timeframe": TIMEFRAME, "mode": mode,
        "market_status": status, "feed_source": FEED_SOURCE, "round_number": number,
        "last_updated_utc": utc_now_iso(), "verdict": verdict, "confidence": confidence,
        "summary": summary, "candles": candles, "council": council,
    }


def halted_summary(status: str) -> str:
    if status == "CLOSED":
        return "Market closed: the feed is not producing fresh prices. Verdict forced to HOLD."
    return "No market feed is available for this pair. Verdict forced to HOLD."


def candles_payload(pair: str) -> dict:
    status, candles = snapshot(pair)
    summary = ("Live preview. Run ANALYZE for a council verdict."
               if status == "LIVE" else halted_summary(status))
    return payload(pair, "manual", status, candles, "HOLD", 0, summary,
                   idle_council("Link status only. Run ANALYZE to collect a vote."))


def analyze_payload(pair: str, mode: str = "manual", prefix: str = "") -> dict:
    with _analysis_locks[pair]:
        status, candles = snapshot(pair)
        if status != "LIVE":
            return payload(pair, mode, status, candles, "HOLD", 0, halted_summary(status),
                           idle_council("Market halted. The council was not polled."))
        if len(candles) < MIN_CANDLES_FOR_ANALYSIS:
            return payload(pair, mode, status, candles, "HOLD", 0,
                           prefix + "Not enough candle history yet. Verdict held at HOLD.",
                           idle_council("Waiting for more candle history."))
        current_round = round_of(time.time())
        cached = _analysis_cache.get(pair)
        if not (cached and cached["round"] == current_round
                and time.monotonic() - cached["at"] < ANALYSIS_CACHE_SECONDS):
            spend_analysis_budget()
            council = run_council(pair, candles)
            verdict, confidence, summary = consensus(council, candles)
            cached = {
                "at": time.monotonic(), "round": current_round, "council": council,
                "verdict": verdict, "confidence": confidence, "summary": summary,
            }
            _analysis_cache[pair] = cached
            status, candles = snapshot(pair)
        return payload(pair, mode, status, candles, cached["verdict"], cached["confidence"],
                       prefix + cached["summary"], cached["council"])


def auto_payload() -> dict:
    futures = {pair: FEED_POOL.submit(snapshot, pair) for pair in AUTO_PAIRS}
    results = {pair: future.result() for pair, future in futures.items()}
    ready = [pair for pair, (status, candles) in results.items()
             if status == "LIVE" and len(candles) >= MIN_CANDLES_FOR_ANALYSIS]
    if ready:
        best = max(ready, key=lambda pair: setup_score(results[pair][1]))
        prefix = f"AUTO picked {best}, the strongest setup of {len(ready)} live pairs. "
        return analyze_payload(best, "auto", prefix)
    best = max(results, key=lambda pair: results[pair][1][-1]["t"] if results[pair][1] else 0)
    status, candles = results[best]
    summary = ("AUTO: live pairs do not have enough history yet. Verdict held at HOLD."
               if status == "LIVE" else "AUTO: no pair has a live feed. " + halted_summary(status))
    return payload(best, "auto", status, candles, "HOLD", 0, summary,
                   idle_council("No eligible live pair. The council was not polled."))


class TerminalHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 30

    def version_string(self) -> str:
        return SERVER_VERSION

    def log_message(self, fmt: str, *args) -> None:
        log(f"HTTP {self.address_string()} {fmt % args}")

    def end_headers(self) -> None:
        self.send_header("X-Owner", OWNER)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; "
            "base-uri 'none'; frame-ancestors 'self'; form-action 'none'",
        )
        super().end_headers()

    def reply(self, code: int, body: bytes, content_type: str, send_body: bool = True) -> None:
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if send_body:
            self.wfile.write(body)

    def reply_json(self, code: int, data: dict, send_body: bool = True) -> None:
        body = json.dumps(data, separators=(",", ":"), allow_nan=False).encode("utf-8")
        self.reply(code, body, "application/json; charset=utf-8", send_body)

    def fail(self, code: int, message: str, send_body: bool = True) -> None:
        self.reply_json(code, {"owner": OWNER, "error": message}, send_body)

    def do_GET(self) -> None:
        self.route(send_body=True)

    def do_HEAD(self) -> None:
        self.route(send_body=False)

    def route(self, send_body: bool) -> None:
        try:
            parsed = urllib.parse.urlsplit(self.path)
            if not authorize_request(self.headers, parsed.path):
                return self.fail(401, "Not authorized.", send_body)
            if parsed.path in STATIC_FILES:
                filename, content_type = STATIC_FILES[parsed.path]
                return self.reply(200, (BASE_DIR / filename).read_bytes(), content_type, send_body)
            if parsed.path not in ("/api/candles", "/api/analyze"):
                return self.fail(404, "Not found.", send_body)
            if not send_body:
                return self.fail(405, "Use GET for API routes.", send_body)
            query = dict(urllib.parse.parse_qsl(parsed.query))
            if query.get("tf", TIMEFRAME) != TIMEFRAME:
                return self.fail(400, "Only tf=3m is supported.")
            if parsed.path == "/api/analyze" and query.get("mode") == "auto":
                return self.reply_json(200, auto_payload())
            pair = query.get("pair", "").upper()
            if pair not in PAIRS:
                return self.fail(400, "Unknown or missing pair.")
            builder = candles_payload if parsed.path == "/api/candles" else analyze_payload
            return self.reply_json(200, builder(pair))
        except RateLimited:
            self.fail(429, "Analysis limit reached. Try again in a minute.")
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception:
            log("ERROR " + traceback.format_exc())
            try:
                self.fail(500, "Internal server error.", send_body)
            except OSError:
                self.close_connection = True


def main() -> None:
    missing = [name for name, _ in STATIC_FILES.values() if not (BASE_DIR / name).is_file()]
    if missing:
        sys.exit(f"Missing files next to server.py: {', '.join(missing)}")
    configured = [p["name"] for p in PROVIDERS if env_str(p["key_env"]) and env_str(p["model_env"])]
    log(f"Owner: {OWNER}")
    log(f"Feed primary: {FEED_PRIMARY}; AI providers active: {', '.join(configured) or 'none'}")
    server = ThreadingHTTPServer((HOST, PORT), TerminalHandler)
    server.daemon_threads = True
    log(f"Listening on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log("Shutting down")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
