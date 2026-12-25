NEXORA - চালানোর নিয়ম (Python 3.9+, nexora ফোল্ডারে terminal খুলুন)

copy .env.example .env
pip install -r requirements.txt
uvicorn server:app --host 0.0.0.0 --port 8000

(Mac/Linux: copy এর বদলে cp)
Browser: http://localhost:8000

Setup
- .env ফাইলে AI key ও TWELVE_DATA_API_KEY দিন, তারপর server restart করুন।
- কোনো AI key না থাকলে রায় সবসময় SKIP।
- Twelve Data key না থাকলে ডেটা SIMULATED (শুধু ডেমো)।
- Telegram-এ bot-কে /start পাঠান। Commands: /status /connections /checklist /pause /resume

Rules
- Spike: শেষ candle range > 2.5 x ATR(14) হলে SKIP, confidence 0।
- পুরনো candle (মার্কেট বন্ধ) হলে SKIP।
- সফল AI ভোটের অর্ধেকের বেশি একমত না হলে SKIP। মাত্র ১টি মডেল থাকলে তার ভোটই রায়।
- News check বলতে শুধু ATR spike; কোনো news calendar যুক্ত নেই।

Security
- Token প্রকাশ হয়ে গেছে ধরে নিন: @BotFather > /revoke, তারপর নতুন token .env-এ দিন।
- server.py-র default token মুছে দিন এবং .env / .env.example কোথাও upload করবেন না।
- --host 0.0.0.0 একই Wi-Fi-এর যে কাউকে dashboard খুলতে দেয়; login নেই।
  শুধু নিজের জন্য হলে 127.0.0.1 ব্যবহার করুন।
