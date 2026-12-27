# Nexora
১. সব ফাইল GitHub repo-র মূল ফোল্ডারে আপলোড করুন (zip নয়, ভেতরের ফাইল)।
২. Render: Start command `python server.py`
৩. Render > Environment-এ যেগুলো আছে দিন:
TWELVEDATA_API_KEY, GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY, NVIDIA_API_KEY,
COHERE_API_KEY, CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID

কোন AI কেন অফলাইন: অ্যাপে সেই AI-তে ট্যাপ করুন, অথবা /status দেখুন।
নির্দিষ্ট মডেল: MODEL_GEMINI, MODEL_GPT_OSS ইত্যাদি।
মার্কেট: Bitcoin আসে Binance থেকে (key লাগে না), বাকি ৭টা Twelve Data থেকে।
Twelve Data ফ্রি সীমার জন্য ডিফল্ট: REFRESH_SECONDS=900, CREDITS_PER_MINUTE=8 (পুরোনো মান থাকলে মুছুন)।
Render region: Singapore বা Frankfurt।

ঐচ্ছিক ব্যাকআপ উৎস: CUSTOM_DATA_URL=https://.../candles?pair={pair}&interval={interval}
উত্তর হতে হবে JSON তালিকা: [{"time":unix,"open":..,"high":..,"low":..,"close":..}]

লোগো: অফিসিয়াল PNG ফাইল logos/ ফোল্ডারে দিন: gemini.png, gpt-oss.png, deepseek.png, qwen.png,
llama.png, mistral.png, nemotron.png, command.png, glm.png, gemma.png

সিগন্যাল: প্রতি ANALYZE_SECONDS (600) পরপর একটি মার্কেট AI বিশ্লেষণ করে। REFRESH_SECONDS ডিফল্ট 1200।
ফ্রি Render ঘুমিয়ে যায়: কোনো uptime monitor দিয়ে /health প্রতি ১০ মিনিটে ডাকুন। ডিপ্লয়/রিস্টার্টে ইতিহাস মুছতে পারে।

লাইভ দাম: ফরেক্স ও গোল্ড Deriv থেকে (key লাগে না), Bitcoin Binance থেকে। Twelve Data ব্যাকআপ।
