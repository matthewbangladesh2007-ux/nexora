# ... existing code ...
PAIRS = {
    "EURUSD": 1.085, "GBPUSD": 1.272, "USDJPY": 151.4,
    "AUDUSD": 0.662, "USDCAD": 1.364, "NZDUSD": 0.604,
    "EURJPY": 164.2, "GBPJPY": 192.5, "XAUUSD": 2665.0,
    "BTCUSD": 94500.0, "ETHUSD": 3380.0, "SOLUSD": 215.0,
}
# ... existing code ...
        pair = dict(urllib.parse.parse_qsl(parsed.query)).get("pair", "EURUSD").upper()
        clean_pair = "".join(ch for ch in pair if ch.isalnum()) or "EURUSD"
        if clean_pair not in PAIRS:
            PAIRS[clean_pair] = 150.0 if clean_pair.endswith("JPY") else 1.085
        pair = clean_pair

        if parsed.path == "/api/council/status":