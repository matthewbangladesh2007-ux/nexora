'use strict';
const $ = id => document.getElementById(id);
const MARKETS = {
  forex: {
    'Metals & Commodities': 'XAUUSD XAGUSD WTIUSD',
    'Majors': 'EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD',
    'Crosses / Minors': 'EURJPY GBPJPY EURGBP AUDJPY CADJPY EURAUD GBPAUD NZDJPY'
  },
  crypto: {'Crypto': 'BTCUSDT ETHUSDT BNBUSDT SOLUSDT XRPUSDT ADAUSDT DOGEUSDT AVAXUSDT LINKUSDT DOTUSDT LTCUSDT MATICUSDT TRXUSDT SUIUSDT NEARUSDT APTUSDT PEPEUSDT SHIBUSDT'}
};
const NOTES = {XAUUSD: 'Gold futures', XAGUSD: 'Silver futures', WTIUSD: 'Crude futures', MATICUSDT: 'now POL'};
const S = {page: 'forex', pair: '', type: '', bars: [], source: '', ws: null, timer: 0, gen: 0, scan: 0, hover: null};
const binanceName = p => p === 'MATICUSDT' ? 'POLUSDT' : p;
const fmt = n => Math.abs(n) < 0.001 ? n.toFixed(8) : Math.abs(n) < 10 ? n.toFixed(5) : n.toFixed(Math.abs(n) < 500 ? 3 : 2);
const closed = () => { const d = new Date(), day = d.getUTCDay(), h = d.getUTCHours(); return day === 6 || (day === 5 && h >= 22) || (day === 0 && h < 22); };
const el = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };

async function getJSON(url, options = {}) {
  const res = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(30000), ...options});
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function loadBars(pair, type) {
  if (type === 'forex') return getJSON(`/api/candles?pair=${pair}&tf=3m`);
  const rows = await getJSON(`https://api.binance.com/api/v3/klines?symbol=${binanceName(pair)}&interval=3m&limit=100`);
  return {source: 'LIVE REST', candles: rows.map(r => ({t: r[0] / 1000, o: +r[1], h: +r[2], l: +r[3], c: +r[4]}))};
}

const analyzeAPI = (pair, candles, council) => getJSON('/api/analyze', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({pair, candles, council})});

function stopFeed() {
  S.gen++; S.scan++;
  clearTimeout(S.timer);
  if (S.ws) { S.ws.onclose = S.ws.onmessage = null; S.ws.close(); S.ws = null; }
}

function view(name) {
  for (const id of ['lobby', 'work', 'ai']) $(id).hidden = id !== name;
  $('menu').hidden = true;
}

function showPage(page) {
  stopFeed(); view('lobby'); S.page = page;
  $('hint').textContent = '';
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === page));
  const box = $('markets');
  box.className = page === 'forex' ? 'fx' : 'cx';
  box.replaceChildren();
  const auto = el('button', `⚡ AUTO FIND BEST ${page.toUpperCase()} MARKET`, 'auto');
  auto.onclick = () => findBest(page, auto);
  box.append(auto);
  for (const [group, list] of Object.entries(MARKETS[page])) {
    const grid = el('div', '', 'grid');
    for (const pair of list.split(' ')) {
      const b = el('button', pair, 'tile');
      if (NOTES[pair]) b.append(el('small', ' ' + NOTES[pair]));
      b.onclick = () => openPair(pair, page);
      grid.append(b);
    }
    box.append(el('h3', group), grid);
  }
}

async function findBest(page, button) {
  if (page === 'forex' && closed()) { $('hint').textContent = 'Forex is closed (OFF DAY). Scan again after the market reopens.'; return; }
  const gen = S.gen, queue = Object.values(MARKETS[page]).join(' ').split(' '), total = queue.length, found = [];
  let done = 0;
  button.disabled = true;
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (queue.length && gen === S.gen) {
      const pair = queue.shift();
      try {
        const data = await loadBars(pair, page);
        if (data.source !== 'DEMO FALLBACK') {
          const r = await analyzeAPI(pair, data.candles, false);
          if (r.verdict !== 'HOLD') found.push({pair, score: r.score});
        }
      } catch (e) { console.warn(pair, e); }
      $('hint').textContent = `Scanning ${++done} / ${total}`;
    }
  }));
  button.disabled = false;
  if (gen !== S.gen) return;
  found.sort((a, b) => b.score - a.score);
  if (found.length) openPair(found[0].pair, page);
  else $('hint').textContent = 'No live pair has a clear setup right now. Try again next round.';
}

function openPair(pair, type) {
  stopFeed(); view('work');
  Object.assign(S, {pair, type, bars: [], source: '', hover: null});
  $('title').textContent = pair + (NOTES[pair] ? ` (${NOTES[pair]})` : '');
  $('cat').textContent = type.toUpperCase();
  $('cat').style.color = type === 'forex' ? 'var(--violet)' : 'var(--cyan)';
  $('analyze').textContent = 'ANALYZE ' + pair;
  showChart(); update(); connect(S.gen);
}

async function connect(gen) {
  $('msg').textContent = S.bars.length ? '' : 'Loading candles…';
  try {
    const data = await loadBars(S.pair, S.type);
    if (gen !== S.gen) return;
    S.bars = data.candles; S.source = data.source;
    $('msg').textContent = data.source === 'DEMO FALLBACK' ? 'Real feed unavailable. These candles are synthetic and give no signals.' : '';
    update();
    if (S.type === 'forex') S.timer = setTimeout(() => connect(gen), 5000);
    else openSocket(gen);
  } catch (e) {
    if (gen !== S.gen) return;
    S.source = 'OFFLINE';
    $('msg').textContent = 'Feed unavailable. Retrying in 5 seconds.';
    update();
    S.timer = setTimeout(() => connect(gen), 5000);
  }
}

function openSocket(gen) {
  const ws = S.ws = new WebSocket(`wss://stream.binance.com:9443/ws/${binanceName(S.pair).toLowerCase()}@kline_3m`);
  ws.onmessage = event => {
    const k = JSON.parse(event.data).k;
    if (!k || gen !== S.gen) return;
    const bar = {t: k.t / 1000, o: +k.o, h: +k.h, l: +k.l, c: +k.c}, last = S.bars[S.bars.length - 1];
    if (bar.t === last.t) S.bars[S.bars.length - 1] = bar;
    else if (bar.t > last.t) { S.bars.push(bar); if (S.bars.length > 100) S.bars.shift(); }
    S.source = 'LIVE WS'; update();
  };
  ws.onclose = () => {
    if (gen !== S.gen) return;
    S.source = 'RECONNECTING'; update();
    S.timer = setTimeout(() => connect(gen), 2000);
  };
}

let queued = false;
function update() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const last = S.bars[S.bars.length - 1];
    $('price').textContent = last ? fmt(last.c) : '—';
    $('feed').textContent = S.source || 'CONNECTING';
    $('off').hidden = !(S.type === 'forex' && closed());
    drawChart(); drawRing();
  });
}

function canvas(node) {
  const w = node.clientWidth, h = node.clientHeight, r = window.devicePixelRatio || 1;
  if (node.width !== Math.round(w * r) || node.height !== Math.round(h * r)) { node.width = Math.round(w * r); node.height = Math.round(h * r); }
  const c = node.getContext('2d');
  c.setTransform(r, 0, 0, r, 0, 0); c.clearRect(0, 0, w, h);
  c.font = '11px ui-monospace,monospace';
  return [c, w, h];
}

function drawChart() {
  if ($('chartBox').hidden || $('work').hidden) return;
  const [c, w, h] = canvas($('chart'));
  const bars = S.bars.slice(w < 600 ? -50 : -100);
  if (!bars.length) return;
  const hi = Math.max(...bars.map(b => b.h)), lo = Math.min(...bars.map(b => b.l)), range = hi - lo || 1;
  const pw = w - 78, step = pw / bars.length, y = v => 30 + (hi - v) / range * (h - 50);
  const line = (x1, y1, x2, y2, color) => { c.strokeStyle = color; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  for (let i = 0; i <= 4; i++) {
    const v = hi - range * i / 4;
    line(0, y(v), pw, y(v), '#17324a');
    c.fillStyle = '#94a3b8'; c.fillText(fmt(v), pw + 5, y(v) + 4);
  }
  bars.forEach((b, i) => {
    const x = step * (i + 0.5), color = b.c >= b.o ? '#00ff9d' : '#ff2e63';
    line(x, y(b.h), x, y(b.l), color);
    c.fillStyle = color;
    c.fillRect(x - step * 0.35, y(Math.max(b.o, b.c)), step * 0.7, Math.max(1, Math.abs(y(b.o) - y(b.c))));
  });
  const last = bars[bars.length - 1];
  c.setLineDash([4, 4]); line(0, y(last.c), pw, y(last.c), '#00d4ff'); c.setLineDash([]);
  c.fillStyle = '#00d4ff'; c.fillRect(pw, y(last.c) - 9, 78, 18);
  c.fillStyle = '#030712'; c.fillText(fmt(last.c), pw + 5, y(last.c) + 4);
  let shown = last;
  if (S.hover && S.hover.x < pw) {
    shown = bars[Math.max(0, Math.floor(S.hover.x / step))] || last;
    line(S.hover.x, 0, S.hover.x, h, '#94a3b8'); line(0, S.hover.y, pw, S.hover.y, '#94a3b8');
  }
  c.fillStyle = '#e2f4ff';
  c.fillText(`O ${fmt(shown.o)}  H ${fmt(shown.h)}`, 8, 14);
  c.fillText(`L ${fmt(shown.l)}  C ${fmt(shown.c)}`, 8, 27);
}

function drawRing() {
  const now = Math.floor(Date.now() / 1000), left = 180 - now % 180;
  const round = Math.floor(now % 86400 / 180) + 1;
  $('round').textContent = 'ROUND ' + round;
  if ($('focus').hidden) return;
  const last = S.bars[S.bars.length - 1];
  const live = last && last.t === now - now % 180 && S.source.startsWith('LIVE');
  const bull = live && last.h > last.l ? Math.round((last.c - last.l) / (last.h - last.l) * 100) : null;
  $('bull').textContent = bull === null ? '—' : bull + '%';
  $('bear').textContent = bull === null ? '—' : 100 - bull + '%';
  $('delta').textContent = live ? (last.c >= last.o ? '+' : '') + fmt(last.c - last.o) : '—';
  $('delta').className = live ? (last.c >= last.o ? 'buy' : 'sell') : '';
  const [c, w] = canvas($('ring')), m = w / 2, start = -Math.PI / 2;
  const arc = (from, to, color) => { c.strokeStyle = color; c.lineWidth = 18; c.beginPath(); c.arc(m, m, m - 16, start + from * Math.PI * 2, start + to * Math.PI * 2); c.stroke(); };
  arc(0, 1, '#17324a');
  if (bull !== null) { arc(0, bull / 100, '#00ff9d'); arc(bull / 100, 1, '#ff2e63'); }
  c.strokeStyle = '#00d4ff'; c.lineWidth = 4; c.beginPath(); c.arc(m, m, m - 36, start, start + left / 180 * Math.PI * 2); c.stroke();
  c.textAlign = 'center'; c.fillStyle = '#e2f4ff'; c.font = 'bold 46px ui-monospace,monospace';
  c.fillText(`${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`, m, m + 10);
  c.font = '13px ui-monospace,monospace'; c.fillText('ROUND ' + round, m, m + 38);
}

function showChart() {
  S.scan++;
  $('chartBox').hidden = $('actions').hidden = false;
  $('focus').hidden = $('scan').hidden = true;
  $('analyze').disabled = false;
  update();
}

async function analyze() {
  showChart();
  if (!S.bars.length || !S.source.startsWith('LIVE')) { $('msg').textContent = 'Analysis needs a live feed. Press REFRESH and try again.'; return; }
  const token = S.scan, pair = S.pair, start = performance.now();
  $('analyze').disabled = true;
  $('scan').hidden = false;
  const tick = now => {
    if (token !== S.scan) return;
    const p = Math.min(99, Math.round((now - start) / 18));
    $('pct').textContent = p + '%';
    if (p < 99) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try {
    const closedNow = S.type === 'forex' && closed();
    const [r] = await Promise.all([analyzeAPI(pair, S.bars, !closedNow), new Promise(done => setTimeout(done, 1800))]);
    if (token !== S.scan) return;
    if (closedNow) Object.assign(r, {verdict: 'HOLD', confidence: 50, summary: 'OFF DAY: the Forex market is closed.'});
    $('verdict').className = r.verdict;
    $('signal').textContent = r.verdict;
    $('conf').textContent = `${pair} · Confidence score ${r.confidence}% · ${r.engine}`;
    $('summary').textContent = '3M direction: ' + r.summary;
    $('levels').textContent = `Support ${fmt(r.support)} | Resistance ${fmt(r.resistance)} | Scanned ${new Date().toISOString().slice(11, 19)} UTC`;
    cards('council', r.council || [], p => [p.vote, p.confidence === null ? p.status : p.confidence + '% confidence', p.reason]);
    $('chartBox').hidden = $('actions').hidden = $('scan').hidden = true;
    $('focus').hidden = false;
    $('msg').textContent = '';
    update(); scrollTo(0, 0);
  } catch (e) {
    if (token !== S.scan) return;
    showChart();
    $('msg').textContent = 'Analysis failed. Check that server.py is running, then try again.';
  }
}

function cards(id, list, lines) {
  $(id).replaceChildren(...list.map(p => {
    const card = el('div', '', 'card');
    card.append(el('h3', p.name), ...lines(p).map((text, i) => el('p', text, i === 0 && text === 'BUY' ? 'buy' : text === 'SELL' ? 'sell' : '')));
    return card;
  }));
}

async function connections(test) {
  stopFeed(); view('ai');
  $('check').disabled = true;
  $('providers').textContent = 'Checking…';
  try {
    const data = await getJSON('/api/council/status' + (test ? '?test=1' : ''));
    cards('providers', data.providers, p => [p.status, 'Model: ' + p.model, 'Latency: ' + (p.latency === null ? '—' : p.latency + ' ms'), p.note]);
  } catch (e) { $('providers').textContent = 'Cannot reach server.py.'; }
  $('check').disabled = false;
}

document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => b.dataset.go === 'ai' ? connections(false) : showPage(b.dataset.go));
$('dots').onclick = () => { $('menu').hidden = !$('menu').hidden; };
$('force').onclick = $('refresh').onclick = () => {
  $('menu').hidden = true;
  if (!$('work').hidden) openPair(S.pair, S.type);
};
$('testMenu').onclick = $('check').onclick = () => connections(true);
$('back').onclick = () => showPage(S.type);
$('analyze').onclick = $('again').onclick = analyze;
$('view').onclick = showChart;
$('chart').onpointermove = e => { S.hover = {x: e.offsetX, y: e.offsetY}; update(); };
$('chart').onpointerleave = () => { S.hover = null; update(); };
addEventListener('resize', update);
setInterval(() => {
  $('clock').textContent = new Date().toISOString().slice(11, 19) + ' UTC';
  if (!$('work').hidden) { drawRing(); $('off').hidden = !(S.type === 'forex' && closed()); }
}, 250);
