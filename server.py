# ... existing code ...
            self.end_headers()
            self.wfile.write(data)
            return

        pair = dict(urllib.parse.parse_qsl(parsed.query)).get("pair", "EURUSD").upper()
        clean_pair = "".join(ch for ch in pair if ch.isalnum()) or "EURUSD"
        if clean_pair not in PAIRS:
            PAIRS[clean_pair] = 150.0 if clean_pair.endswith("JPY") else 1.085
        pair = clean_pair

        if parsed.path == "/api/council/status":
            return self.send_json(200, {"owner": OWNER, "providers": council_status()})
        if parsed.path == "/api/candles":
# ... existing code ...