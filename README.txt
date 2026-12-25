NEXORA: 3-minute AI council

Run locally
  cp .env.example .env      (add your keys)
  set -a; . ./.env; set +a
  python server.py          then open http://localhost:10000

Deploy on Render (Web Service, Python)
  Build command: pip install -r requirements.txt
  Start command: python server.py
  Add keys under Environment. Render sets PORT. Keep .env out of Git.

Signal rules
  CALL/PUT needs at least 3 of 5 LIVE votes AND more than half of the
  live votes on one side. Otherwise HOLD.
  Status: LOCKED, LOW-QUORUM, NO-MAJORITY, SIM-FEED, CANDLE-ROLLED, DEMO.

Data
  Non-OTC pairs use Yahoo Finance 1m data (unofficial, may be delayed or
  blocked, and can differ from your broker). Data older than 5 minutes, or
  a failed request, falls back to SIMULATED FEED.
  OTC pairs are always simulated. Simulated data is held unless
  ALLOW_SIM_SIGNALS=1.

Warnings
  No accuracy or profitability has been tested. Not financial advice.
  /api/analyze has no login: anyone with your URL can spend your API credits.
  Set spending limits with each provider.
