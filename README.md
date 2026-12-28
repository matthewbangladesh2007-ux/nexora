# Nexora
1. Upload all files to the root of your GitHub repo (the files inside the zip, not the zip).
2. Render start command: `python server.py`
3. Add keys under Render > Environment.

## Key names
| AI | Name to use | Also accepted |
|---|---|---|
| Claude | ANTHROPIC_API_KEY | CLAUDE_API_KEY |
| Gemini, Gemma | GEMINI_API_KEY | GOOGLE_API_KEY, GEMMA_API_KEY |
| GPT-OSS, Qwen | GROQ_API_KEY | GROQ_KEY |
| DeepSeek | DEEPSEEK_API_KEY | OpenRouter or NVIDIA key |
| Mistral | MISTRAL_API_KEY | OpenRouter or NVIDIA key |
| Nemotron | NVIDIA_API_KEY | NIM_API_KEY, OpenRouter key |
| Command | COHERE_API_KEY | CO_API_KEY, COMMAND_API_KEY |
| GLM | OPENROUTER_API_KEY | NVIDIA key, or Cloudflare |
| Cloudflare (GLM) | CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID | CF_API_TOKEN, CF_ACCOUNT_ID |
| Market data backup | TWELVEDATA_API_KEY | any name containing TWELVE |

Keys starting with sk-or-, gsk_, nvapi-, AIza or AQ. are recognised from the value, whatever provider the name says.

Why an AI is offline: tap it in the app, or open /status.
Choose a model yourself: MODEL_GEMINI, MODEL_GPT_OSS and so on.
Live prices: forex and gold from Deriv, Bitcoin from Binance. Free Render sleeps: ping /health every 10 minutes.

## Check after deploy
Wait 2 minutes, then open `https://YOUR-APP.onrender.com/selftest`. It asks every AI with your real keys and says which ones answered.

## Signal rule
1. The code finds a setup first.
2. Every connected AI is asked once, in parallel.
3. It is shown only if at least 3 AIs AND more than half of all connected AIs back the code's side. No reply counts as no.
4. It appears 5 seconds before its candle. A rejected setup is not shown or stored.
With fewer than 3 connected AIs there are no signals.

## Timeframes
Binary: M1, M2, M3, M5, M10, M15, M30, H1. Settings per timeframe are in PROFILES in engine.py (starting values, not backtested).
Forex: entries on M1, with M5, M15 and H1 as trend checks.

## Forex result
Stop and target come from engine.py. Stop first is a Loss, target first is a Profit.
Set CLEAR_PASSWORD in Render to protect "clear history" on /dashboard.
Saved signals live in signals.json; a redeploy or restart on a free host can erase them.
