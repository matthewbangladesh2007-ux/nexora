(()=>{
const PAIRS='XAUUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD BTCUSD'.split(' ');
let pair='EURUSD',candles=[],data={note:'',signals:[]},open=false;
const $=s=>document.querySelector(s),get=u=>fetch(u).then(r=>r.ok?r.json():Promise.reject());
document.head.insertAdjacentHTML('beforeend',`<style>#modes{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px}#modes button,#bin button{padding:14px;border-radius:16px;font:inherit;font-weight:800}#modes small{display:block;font-weight:400}header{z-index:60}#nav{z-index:60}#bin{position:fixed;inset:0;z-index:40;overflow:auto;padding:110px 16px 130px;background:#f7f1ee}#bin canvas{width:100%;height:340px}#bin .tabs{display:flex;gap:6px;overflow-x:auto;margin:10px 0}#bin .tabs button{padding:8px 12px}#bbar{height:4px;background:#d9571c}@media(prefers-color-scheme:dark){#bin{background:#111}}</style>`);
$('#home').insertAdjacentHTML('afterbegin','<div id="modes"><button id="mfx">Forex<small>Entry, stop, target</small></button><button id="mbin">Binary<small>UP / DOWN, 1 candle</small></button></div>');
document.body.insertAdjacentHTML('beforeend','<div id="bin" hidden><button id="bback">‹ Back</button> <b>Nexora Binary</b><div class="tabs">'+PAIRS.map(p=>`<button data-p="${p}">${p}</button>`).join('')+'</div><div class="card"><span class="mut">Candle closes in </span><b id="bleft"></b><div id="bbar"></div><p id="bnote" class="mut"></p></div><div class="card"><canvas id="bcv"></canvas></div><div class="card" id="bsig"></div><div class="card" id="bstat"></div><div class="card" id="bins"></div><div class="card"><h2>Last 24 hours</h2><div id="bhist"></div></div></div>');
$('#mfx').onclick=()=>[...document.querySelectorAll('#nav button')].find(b=>b.textContent.includes('Markets'))?.click();
$('#mbin').onclick=()=>{open=true;$('#bin').hidden=false;$('#bin').style.background=getComputedStyle(document.body).background;$('#bbar').style.background=getComputedStyle($('header small')).color;pick(pair)};
const shut=()=>{open=false;$('#bin').hidden=true};$('#bback').onclick=shut;$('#nav').addEventListener('click',shut);$('#back').addEventListener('click',shut);
$('#bin .tabs').onclick=e=>e.target.dataset.p&&pick(e.target.dataset.p);
function pick(p){pair=p;candles=[];document.querySelectorAll('#bin .tabs button').forEach(b=>b.className=b.dataset.p===p?'on':'');get(`/candles?pair=${p}&tf=M1`).then(r=>{if(p===pair)candles=r.slice(-45)}).catch(()=>{});show()}
function draw(){const c=$('#bcv'),w=c.clientWidth,h=340,r=devicePixelRatio||1;c.width=w*r;c.height=h*r;const g=c.getContext('2d');g.scale(r,r);if(!candles.length)return;
const lo=Math.min(...candles.map(k=>k.low)),hi=Math.max(...candles.map(k=>k.high)),Y=v=>h-30-(v-lo)/((hi-lo)||1)*(h-60),step=w/(candles.length+2);
candles.forEach((k,i)=>{const x=i*step+step/2;g.strokeStyle=g.fillStyle=k.close>=k.open?'#0b9b6b':'#e0455a';g.beginPath();g.moveTo(x,Y(k.high));g.lineTo(x,Y(k.low));g.stroke();g.fillRect(x-step*.35,Y(Math.max(k.open,k.close)),step*.7,Math.max(1,Math.abs(Y(k.open)-Y(k.close))))});
g.font='bold 24px sans-serif';g.textAlign='center';const last=candles.at(-1);
data.signals.filter(s=>s.pair===pair).forEach(s=>{let i=candles.findIndex(k=>k.time===s.time),k=candles[i];if(!k){if(s.time!==last.time+60)return;i=candles.length;k=last}
const up=s.side==='UP';g.fillStyle=up?'#0b9b6b':'#e0455a';g.fillText(up?'▲':'▼',i*step+step/2,up?Y(k.low)+24:Y(k.high)-8)})}
const votes=s=>'<div class="chips">'+s.votes.map(v=>`<span class="${v.vote==='UP'?'up':v.vote==='DOWN'?'dn':'mut'}"><b>${String(v.name)}</b> ${v.vote} ${Number(v.conf)}%</span>`).join('')+'</div>';
const at=t=>new Date(t*1000).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'});
const row=s=>`<div style="padding:8px 0"><b class="${s.side==='UP'?'up':'dn'}">${s.side==='UP'?'▲':'▼'} ${s.pair} ${s.side}</b> · ${at(s.time)} · <b>${s.result}</b><br><span class="mut">${s.why.join(', ')}</span>${votes(s)}</div>`;
function show(){const all=data.signals,n=r=>all.filter(s=>s.result===r).length,w=n('WIN'),l=n('LOSS'),mine=all.filter(s=>s.pair===pair).at(-1);
$('#bnote').textContent=data.note;$('#bsig').innerHTML='<h2>Latest signal</h2>'+(mine?row(mine):'<p class="mut">No signal for this pair yet.</p>');
$('#bstat').innerHTML=`<h2>Results</h2><b class="up">Win ${w}</b> · <b class="dn">Loss ${l}</b> · Draw ${n('DRAW')}<br>Win rate ${w+l?Math.round(100*w/(w+l))+'%':'--'} · Net at 80% payout ${(w*.8-l).toFixed(1)} stakes`;
const rate=a=>{const x=a.filter(s=>s[0]).length;return a.length?Math.round(100*x/a.length)+'% ('+x+'/'+a.length+')':'--'},done=all.filter(s=>s.result==='WIN'||s.result==='LOSS');
const names=[...new Set(done.flatMap(s=>s.votes.map(v=>v.name)))];
$('#bins').innerHTML='<h2>All markets</h2>'+PAIRS.map(p=>`<div class="row"><b>${p}</b><span>${rate(done.filter(s=>s.pair===p).map(s=>[s.result==='WIN']))}</span></div>`).join('')+'<h2>AI accuracy</h2>'+(names.map(a=>`<div class="row"><b>${a}</b><span>${rate(done.flatMap(s=>s.votes.filter(v=>v.name===a&&v.vote!=='SKIP').map(v=>[(v.vote===s.side)===(s.result==='WIN')])))}</span></div>`).join('')||'<p class="mut">No finished trades yet.</p>');
$('#bhist').innerHTML=all.slice().reverse().map(row).join('')||'<p class="mut">Nothing yet.</p>';draw()}
let n=0,skew=0,seen=null;
function alerts(d){skew=d.now-Date.now()/1000;const fresh=d.signals.filter(s=>s.result==='Running');if(seen)fresh.filter(s=>!seen.has(s.pair+s.time)).forEach(s=>{navigator.vibrate?.(300);const b=document.createElement('button');b.id='balert';b.style.cssText='position:fixed;left:16px;right:16px;bottom:120px;z-index:70;padding:14px;border:0;border-radius:14px;color:#fff;font-weight:800;background:'+(s.side==='UP'?'#0b9b6b':'#e0455a');b.textContent=(s.side==='UP'?'▲ ':'▼ ')+s.pair+' '+s.side+' · entry '+at(s.time);b.onclick=()=>{open=true;$('#bin').hidden=false;pick(s.pair);b.remove()};document.body.append(b);setTimeout(()=>b.remove(),60000)});seen=new Set(d.signals.map(s=>s.pair+s.time))}
setInterval(()=>{const poll=n++%2===0;if(poll)get('/binary').then(d=>{data=d;alerts(d);if(open)show()}).catch(()=>{$('#bnote').textContent='Connection problem'});if(!open)return;if(!candles.length&&n%5===0)pick(pair);const s=60-Math.floor(Date.now()/1000+skew)%60;$('#bleft').textContent=s+'s';$('#bbar').style.width=(100-s/.6)+'%';const p=pair;
get(`/tick?pair=${p}&tf=M1`).then(r=>{if(p!==pair||!candles.length)return;r.forEach(k=>{const i=candles.findIndex(c=>c.time===k.time);i<0?candles.push(k):candles[i]=k});candles=candles.slice(-45);draw()}).catch(()=>{});},1000);
})();
