NEXORA

Run
  1. cd nexora
  2. Copy .env.example to .env and add your keys.
  3. python server.py
  4. Open http://127.0.0.1:8000

How a scan works
  Fetches 8 pairs, applies the guards, picks the strongest ATR-adjusted
  10-minute move, then asks the council about that one pair.
  Expiry: recent/baseline ATR ratio >=1.5: 2m, >=1.15: 5m, >=0.85: 10m, else 20m.
  CALL or PUT needs 3+ valid votes and a strict majority of them.

API
  GET  /api/status
  POST /api/auto-scan   body: {}
  POST /api/outcome     body: {"id": 1, "outcome": "WIN"}   (WIN, LOSS, SKIP)
  POSTs need Content-Type: application/json.

Models
  deepseek-chat and llama-3.3-70b-versatile are retired. In .env set
  DEEPSEEK_MODEL=deepseek-v4-flash and GROQ_MODEL=openai/gpt-oss-120b.

Limits
  Each scan uses about 8 Twelve Data credits. Check your plan's per-minute and
  daily limits and raise AUTO_SCAN_INTERVAL_SEC to fit.
  Each scan with a clear pair makes up to 5 paid AI calls.
  There is no login. Keep HOST=127.0.0.1 unless you add authentication.

Risk
  Signals are untested predictions, not financial advice. Short-expiry trading
  can lose your whole stake. Paper-trade and review results first.
