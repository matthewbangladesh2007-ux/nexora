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

A second key for one provider can use any similar name, for example GEMINI_API_KEY_2. It is tried if the first fails.
Keys starting with sk-or-, gsk_, nvapi-, AIza or AQ. are recognised from the value, whatever provider the name says.

Why an AI is offline: tap it in the app, or open /status.
Choose a model yourself: MODEL_GEMINI, MODEL_GPT_OSS and so on.
Live prices: forex and gold from Deriv, Bitcoin from Binance. Free Render sleeps: ping /health every 10 minutes.

## AI council
Open /dashboard to choose the Power level (PRO, ULTRA, MAX, ELITE), separately for Forex and Binary; see Signal rule below. No signal is sent without this AI check. Every online AI scans every market, then votes again after seeing the others. COUNCIL_TFS (default M5) sets the Binary timeframes; M1,M5 uses far more API quota.

## Signal rule
UP and DOWN votes are counted, HOLD / WAIT / SKIP and offline AIs are not. The side with more votes gets the signal when its lead reaches the Power level chosen on /dashboard (Forex and Binary separately):

| Level | PRO | ULTRA | MAX | ELITE |
|---|---|---|---|---|
| Lead needed | 1 | 2 | 3 | 4 |

The default is PRO. Bitcoin and Gold are offered in Forex only. A signal also still needs a market setup (or an AI council pick), a fresh price and enough time before entry.

## Forex target
Green zone: 1:3 target. Red zone: stop. Touching 1:1 before the stop counts as Profit (+1R). Tracking then continues until 1:3 is reached or a new signal arrives on that pair.
A stop hit before 1:1 is a Loss. An opposite signal ends a running trade: a Loss if it is behind, otherwise "Closed", which is not counted in the win rate.
Saved signals live in signals.json; a redeploy or restart on a free host can erase them.
