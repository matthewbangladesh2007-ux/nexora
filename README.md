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
Open /dashboard to choose how many AIs (1 to 10) must agree, separately for Forex and Binary (default 4). No signal is sent without this AI check. Every online AI scans every market, then votes again after seeing the others. COUNCIL_TFS (default M5) sets the Binary timeframes; M1,M5 uses far more API quota.

## Signal rule
At least the chosen number of AIs must agree. WAIT / SKIP does not count. The setting also limits the AIs voting the other way:

| Setting | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Most against | 0 | 1 | 1 | 1 | 1 | 2 | 2 | 3 | 2 | 3 |

There are 10 AIs, so in practice setting 8 can have at most 2 against, 9 at most 1, and 10 none.
