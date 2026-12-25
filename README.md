# Nexora 3M — Binary (3M) Market Analysis Terminal

**Developer Attribution:** `MATTHEW` (`OWNER = "MATTHEW"`, HTTP header `X-Owner: MATTHEW`)

A zero-dependency, Python 3.9+ standard-library **Binary (3M) Market Analysis Terminal** featuring a live candlestick chart, round-based profit/loss pressure ring, gated Analyze-First council results, and an AI Connections & Health dashboard.

## Core Files
- `index.html` — Terminal layout, 3-view navigation, and `⋮` menu.
- `styles.css` — Dark FinTech theme, vibrant `#10d98a` / `#ff4d6d` chart palette, responsive grid.
- `app.js` — Canvas candlestick engine, crosshair + OHLC readout, 3M round timer/ring, API client.
- `server.py` — Python 3.9+ standard-library server with caching, rate limiting, security headers, Twelve Data primary + Yahoo Finance fallback.
- `README.md` — Deployment and verification guide.

> **Requirements Note:** `requirements.txt` remains **Python standard-library-only** (no third-party pip packages required).

## Local Run
```bash
python3 server.py
```
Open `http://localhost:8080`.

## Render Environment Variables Checklist
- `TWELVEDATA_API_KEY` — Primary live FX/metals candle feed key.
- Optional AI Council key + model pairs (never leaked to the client):
  - `ANTHROPIC_API_KEY` & `ANTHROPIC_MODEL` (Claude)
  - `GEMINI_API_KEY` & `GEMINI_MODEL` (Gemini)
  - `GROQ_API_KEY` & `GROQ_MODEL` (Groq)
  - `OPENAI_API_KEY` & `OPENAI_MODEL` (ChatGPT)
  - `DEEPSEEK_API_KEY` & `DEEPSEEK_MODEL` (DeepSeek)

## 3-Step Post-Deploy Verification Checklist
1. **Initial Hidden-Result Check:** Load the app and confirm the **Analysis** tab is locked/gated and no council cards, percentages, or verdicts appear before clicking `ANALYZE`.
2. **`⋮` AI Health Check:** Open the `⋮` menu → **View: AI Connections & Health** and click **Test Connections** to verify status badges (`CONNECTED`, `MISSING_KEY`, `MISSING_MODEL`) and latencies for Claude, Gemini, Groq, ChatGPT, and DeepSeek.
3. **`ANALYZE` Reveal Check:** Return to **Chart & Timer**, click **ANALYZE**, and confirm the Analysis tab unlocks with the round verdict (`BUY`/`SELL`/`HOLD`), reference price, and council cards.