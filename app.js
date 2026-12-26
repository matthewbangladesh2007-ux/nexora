'use strict';
const $ = id => document.getElementById(id);
const PAIRS = {
  FOREX: 'EURUSD GBPUSD USDJPY AUDUSD USDCAD NZDUSD EURJPY GBPJPY XAUUSD'.split(' '),
  CRYPTO: 'BTCUSDT ETHUSDT BNBUSDT SOLUSDT XRPUSDT ADAUSDT DOGEUSDT AVAXUSDT LINKUSDT'.split(' ')
};
const CCY = 'USD EUR GBP JPY AUD CAD NZD CHF SEK NOK SGD HKD CNH INR BDT ZAR MXN TRY PLN XAU XAG'.split(' ');
const S = {cat: 'FOREX', pair: null, candles: [], source: '', auto: false, round: 0, scanned: 0, hover: -1, token: 0, shown: false, loading: false, busy: 0, tick: 0};
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const isForex = s => s.length === 6 && CCY.includes(s.slice(0, 3)) && CCY.includes(s.slice(3));
const roundNo = () => Math.floor((Date.now() % 864e5) / 18e4) + 1;
const fmt = n => Number(n).toFixed(n >= 1000 ? 2 : n >= 20 ? 3 : n >= 1 ? 5 : 6);

function marketOpen() {
  if (S.cat === 'CRYPTO') return true;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23'}).formatToParts(new Date()).map(x => [x.type, x.value]));
  const h = +p.hour, d = p.weekday;
  if ((p.month === '12' && p.day === '25') || (p.month === '1' && p.day === '1')) return false;
  return !(d === 'Sat' || (d === 'Fri' && h >= 17) || (d === 'Sun' && h < 17));
}

async function getJSON(url, options = {}) {
  const r = await fetch(url, {...options, signal: AbortSignal.timeout(45000)});
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function show(view) {
  for (const id of ['lobby', 'workspace', 'aiview']) $(id).hidden = id !== view;
  if (view !== 'workspace') { S.pair = null; S.token++; setAuto(false); hideResult(); }
  scrollTo(0, 0);
}

function renderCards() {
  const q = $('search').value.trim().toUpperCase();
  document.querySelectorAll('[data-cat]').forEach(b => b.classList.toggle('on', b.dataset.cat === S.cat));
  $('cards').innerHTML = PAIRS[S.cat].filter(p => p.includes(q)).map(p =>
    `<button class="card" data-pair="${p}"><b>${p}</b><small>${S.cat} · 3M</small></button>`).join('') || '<p>No match. Try the custom symbol box.</p>';
}

function openPair(pair) {
  S.cat = isForex(pair) ? 'FOREX' : 'CRYPTO';
  show('workspace');
  Object.assign(S, {pair, candles: [], source: 'Loading…', hover: -1, round: roundNo(), loading: false});
  S.token++;
  $('pair').textContent = pair;
  $('cat').textContent = S.cat;
  $('analyze').textContent = 'ANALYZE ' + pair;
  render();
  load();
}

async function load() {
  if (!S.pair || S.loading) return;
  const token = S.token, pair = S.pair;
  S.loading = true;
  let data = null;
  try {
    if (S.cat === 'CRYPTO') {
      try {
        const rows = await getJSON(`https://api.binance.com/api/v3/klines?symbol=${pair}&interval=3m&limit=100`);
        data = {source: 'Binance', candles: rows.map(k => ({t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4]}))};
      } catch { /* server fallback below */ }
    }
    data = data || await getJSON(`/api/candles?pair=${pair}&tf=3m`);
  } catch (e) {
    data = {source: 'Feed error: ' + e.message, candles: []};
  }
  if (token !== S.token) return;
  Object.assign(S, {candles: data.candles, source: data.source, loading: false});
  render();
}

function render() {
  const last = S.candles.at(-1), open = marketOpen(), demo = S.source.startsWith('DEMO');
  $('price').textContent = last ? fmt(last.c) : '—';
  $('live').textContent = !open ? 'OFF DAY' : demo ? 'DEMO' : last && Date.now() - last.t < 6e5 ? 'LIVE' : 'DELAYED';
  $('live').className = 'badge ' + ($('live').textContent === 'LIVE' ? 'up' : 'hold');
  $('off').hidden = open;
  $('source').textContent = 'Data: ' + S.source;
  const recent = S.candles.slice(-20);
  const up = recent.reduce((a, k) => a + Math.max(k.c - k.o, 0), 0);
  const all = recent.reduce((a, k) => a + Math.abs(k.c - k.o), 0);
  const bull = all ? Math.round(up / all * 100) : 50;
  $('bull').textContent = last ? bull + '%' : '—';
  $('bear').textContent = last ? 100 - bull + '%' : '—';
  const d = last ? (last.c - last.o) / last.o * 100 : 0;
  $('delta').textContent = last ? (d >= 0 ? '+' : '') + d.toFixed(3) + '%' : '—';
  $('delta').className = d >= 0 ? 'up' : 'down';
  drawChart();
  drawRing(last ? bull : 50);
}

function hidpi(canvas) {
  const w = canvas.clientWidth, h = canvas.clientHeight, r = devicePixelRatio || 1;
  canvas.width = w * r; canvas.height = h * r;
  const g = canvas.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  g.font = '11px system-ui';
  return [g, w, h];
}

function drawChart() {
  const [g, w, h] = hidpi($('chart'));
  const data = S.candles.slice(w < 500 ? -45 : -90);
  $('ohlc').textContent = '';
  if (!data.length) { g.fillStyle = '#8fa1c4'; g.fillText(S.source, 8, h / 2); return; }
  const lo = Math.min(...data.map(k => k.l)), hi = Math.max(...data.map(k => k.h));
  const pw = w - 62, step = pw / data.length, span = hi - lo || 1;
  const y = v => 12 + (hi - v) / span * (h - 34);
  for (let i = 0; i <= 4; i++) {
    const v = lo + span * i / 4;
    g.fillStyle = '#243553'; g.fillRect(0, y(v), pw, 1);
    g.fillStyle = '#8fa1c4'; g.fillText(fmt(v), pw + 5, y(v) + 4);
  }
  data.forEach((k, i) => {
    const x = i * step + step / 2;
    g.fillStyle = k.c >= k.o ? '#19d38a' : '#ff4d67';
    g.fillRect(x - .5, y(k.h), 1, y(k.l) - y(k.h));
    g.fillRect(x - step * .32, y(Math.max(k.o, k.c)), step * .64, Math.max(1, Math.abs(y(k.o) - y(k.c))));
  });
  const time = k => new Date(k.t).toISOString().slice(11, 16);
  g.fillStyle = '#8fa1c4';
  g.fillText(time(data[0]), 0, h - 5);
  g.fillText(time(data.at(-1)) + ' UTC', pw - 60, h - 5);
  const i = S.hover < 0 ? -1 : Math.min(data.length - 1, Math.floor(S.hover / step));
  const k = data[i] || data.at(-1);
  if (i >= 0) { g.fillStyle = '#e8eefc88'; g.fillRect(i * step + step / 2, 0, 1, h - 18); g.fillRect(0, y(k.c), pw, 1); }
  $('ohlc').textContent = `${time(k)}  O ${fmt(k.o)}  H ${fmt(k.h)}  L ${fmt(k.l)}  C ${fmt(k.c)}`;
}

function drawRing(bull) {
  const [g, w, h] = hidpi($('ring'));
  const x = w / 2, y = h / 2, r = Math.min(w, h) / 2 - 14;
  const left = 180 - Math.floor(Date.now() / 1000) % 180;
  const arc = (rad, from, to, color, width) => { g.beginPath(); g.arc(x, y, rad, from, to); g.strokeStyle = color; g.lineWidth = width; g.stroke(); };
  const top = -Math.PI / 2, split = top + Math.PI * 2 * bull / 100;
  arc(r, top, split, '#19d38a', 14);
  arc(r, split, top + Math.PI * 2, '#ff4d67', 14);
  arc(r - 18, top, top + Math.PI * 2 * left / 180, '#f2b84b', 4);
  g.textAlign = 'center'; g.fillStyle = '#e8eefc'; g.font = '700 40px system-ui';
  g.fillText(`0${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, x, y + 8);
  g.font = '12px system-ui'; g.fillStyle = '#8fa1c4';
  g.fillText('ROUND ' + roundNo(), x, y + 32);
}

function hideResult() { S.shown = false; S.busy++; $('result').hidden = true; $('analyze').disabled = false; }

async function analyze() {
  if (!S.pair) return;
  const id = ++S.busy, pair = S.pair;
  S.shown = true;
  S.scanned = roundNo();
  $('analyze').disabled = true;
  $('result').hidden = false;
  $('verdict').textContent = 'Analyzing…'; $('verdict').className = '';
  for (const e of ['conf', 'summary', 'metrics', 'council']) $(e).textContent = '';
  try {
    const d = await getJSON(`/api/analyze?pair=${pair}&tf=3m`);
    if (id !== S.busy) return;
    const tone = v => v === 'BUY' ? 'up' : v === 'SELL' ? 'down' : 'hold';
    $('verdict').textContent = d.verdict; $('verdict').className = tone(d.verdict);
    $('conf').textContent = d.confidence + '% confidence';
    $('summary').textContent = d.summary;
    $('metrics').innerHTML = [['Pair', pair], ['Timeframe', '3M'], ['Support', d.support == null ? '—' : fmt(d.support)], ['Resistance', d.resistance == null ? '—' : fmt(d.resistance)]]
      .map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('');
    $('council').innerHTML = d.council.map(a => `<div class="card"><b>${esc(a.name)}</b><span class="${tone(a.verdict)}">${esc(a.verdict || a.status)}</span><br><small>${esc(a.note)}</small></div>`).join('');
  } catch (e) {
    if (id !== S.busy) return;
    $('verdict').textContent = 'Analysis unavailable';
    $('summary').textContent = e.message + '. Check the server, then try again.';
  }
  $('analyze').disabled = false;
}

function setAuto(on) {
  S.auto = on;
  $('auto').textContent = 'AUTO SCAN: ' + (on ? 'ON' : 'OFF');
  $('auto').setAttribute('aria-pressed', on);
  $('auto').classList.toggle('on', on);
}

async function connections(test) {
  show('aiview');
  $('providers').textContent = 'Checking…';
  $('recheck').disabled = true;
  try {
    const d = await getJSON('/api/council/status' + (test ? '?test=1' : ''));
    $('providers').innerHTML = d.providers.map(p => `<div class="card"><b>${esc(p.name)}</b><span class="${p.status === 'CONNECTED' ? 'up' : 'hold'}">${esc(p.status)}</span><br>Model: ${esc(p.model)}<br>Latency: ${p.latency == null ? '—' : p.latency + ' ms'}<br><small>${esc(p.note)}</small></div>`).join('');
  } catch (e) {
    $('providers').textContent = 'Could not reach the server: ' + e.message;
  }
  $('recheck').disabled = false;
}

const menu = open => { $('menu').hidden = !open; $('menuBtn').setAttribute('aria-expanded', open); };
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!e.target.closest('#menuBtn')) menu(false);
  if (!b) return;
  const {act, cat, pair} = b.dataset;
  if (cat) { S.cat = cat; $('search').value = ''; renderCards(); }
  if (pair) openPair(pair);
  if (act === 'lobby') { show('lobby'); renderCards(); }
  if (act === 'ai') connections(false);
  if (act === 'test') connections(true);
  if (act === 'refresh') { if (S.pair) load(); else $('msg').textContent = 'Select a pair first, then refresh its feed.'; }
  if (act === 'compact') { document.body.classList.toggle('compact'); if (S.pair) render(); }
});
$('menuBtn').onclick = () => menu($('menu').hidden);
$('search').oninput = renderCards;
$('custom').onsubmit = e => {
  e.preventDefault();
  const s = $('symbol').value.toUpperCase().replace(/[\s/-]/g, '');
  if (!/^[A-Z0-9]{5,15}$/.test(s)) { $('msg').textContent = 'Use 5–15 letters or digits, such as USDCHF or DOTUSDT.'; return; }
  $('msg').textContent = '';
  openPair(s);
};
$('analyze').onclick = analyze;
$('auto').onclick = () => { setAuto(!S.auto); if (S.auto) analyze(); };
$('refresh').onclick = load;
$('hide').onclick = () => { setAuto(false); hideResult(); };
$('recheck').onclick = () => connections(true);
$('chart').onpointermove = e => { S.hover = e.offsetX; drawChart(); };
$('chart').onpointerleave = () => { S.hover = -1; drawChart(); };
addEventListener('resize', () => S.pair && render());

setInterval(() => {
  $('clock').textContent = new Date().toISOString().slice(11, 19) + ' UTC';
  if (!S.pair) return;
  const n = roundNo(), left = 180 - Math.floor(Date.now() / 1000) % 180;
  $('round').textContent = 'ROUND ' + n;
  $('progress').style.width = (180 - left) / 1.8 + '%';
  if (n !== S.round) { S.round = n; load(); }
  if (++S.tick % 10 === 0) load();
  if (S.auto && S.scanned !== n && left <= 172) analyze();
  render();
}, 1000);
renderCards();
