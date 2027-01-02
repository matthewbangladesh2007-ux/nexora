// every fresh open starts on Home
if(location.hash)history.replaceState(null,'',location.pathname);
history.scrollRestoration='manual';
// Loaded before app.js. Binary mode reuses every Forex screen; only the signal data and wording differ.
const BIN=true,ENG='ultra'; // Binary with AI only
const SD=s=>BIN?({BUY:'UP',SELL:'DOWN'}[s]||s):s;
let binNotes={};
// Pair ON/OFF belongs to this phone only: {pair: server time it was switched off}
let offPairs={};try{offPairs=JSON.parse(localStorage.getItem('nexora-off')||'{}')||{}}catch(e){}
const hiddenHere=(p,made)=>!!offPairs[p]&&made>=offPairs[p];
const BTF={M1:1,M2:2,M5:5,M10:10,M15:15,H1:60};
const toSide=v=>({UP:'BUY',DOWN:'SELL',SKIP:'WAIT'}[v]||v);
async function binBook(){
  const d=await (await fetch('/binary',{signal:AbortSignal.timeout(8000)})).json(),book={};
  binNotes=d.notes||{};window.skew=d.now-Date.now()/1000;
  for(const s of d.signals.filter(s=>(s.engine||'ultra')===ENG&&!hiddenHere(s.pair,s.made)))(book[s.pair]=book[s.pair]||[]).push({bin:true,tf:s.tf,time:s.time,side:toSide(s.side),
    entry:s.entry||0,sl:s.entry||0,tp:[s.exit||s.entry||0],why:s.why,source:ENG==='pro'?'Code only':'Code + AI',strength:s.strength,verified:s.verified,asked:s.asked,
    result:{WIN:'TP1',LOSS:'SL',DRAW:'Draw'}[s.result]||s.result,exitTime:s.result==='Running'?null:s.time+BTF[s.tf]*60,
    votes:s.votes.map(v=>({...v,vote:toSide(v.vote)}))});
  return book;
}
addEventListener('DOMContentLoaded',()=>{
  document.head.insertAdjacentHTML('beforeend','<style>#modes{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px}#modes button{padding:14px;border-radius:16px;font:inherit;font-weight:800}#modes small{display:block;font-weight:400}'+'body.bin #rr,body.bin #calc{display:none}</style>');
  document.querySelector('#history').insertAdjacentHTML('afterbegin','<div class="card"><h2 id="htitle"></h2><div id="htotal"></div></div>');
  const names=[...document.querySelectorAll('#intro h2,header small')].map(n=>[n,n.textContent]);
  const apply=()=>{document.body.classList.toggle('bin',BIN);
    document.querySelectorAll('.picker button').forEach(b=>{const on=b.dataset.m?(b.dataset.m==='bin')===BIN:b.dataset.e===ENG;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)});
    names.forEach(([n,t])=>n.textContent=BIN?'AI Binary Analyzer':t);
    document.getElementById('htitle').textContent='Medium and Super signals, last 24 hours';
    dispatchEvent(new Event('nx-pick'))};
  apply();
});

// Big result card: only for a trade this screen saw running and then finish. Wins and losses alike.
const openTrades=new Set();
function celebrate(rows){
  const done=rows.filter(r=>r[0].result==='TP1'||r[0].result==='SL');
  for(const [x,pair] of rows){
    const key=(x.bin?'b':'f')+ENG+pair+(x.tf||'')+x.time;
    if(x.result==='Running'){openTrades.add(key);continue}
    if(!openTrades.delete(key)||!(x.result==='TP1'||x.result==='SL'))continue;
    const win=x.result==='TP1',same=done.filter(r=>!!r[0].bin===!!x.bin),w=same.filter(r=>r[0].result==='TP1').length;
    document.getElementById('result')?.remove();
    const el=document.createElement('div');el.id='result';el.className=win?'win':'loss';
    el.innerHTML=`<div><i>${win?'✓':'✗'}</i><h1>${win?'PROFIT':'LOSS'}</h1><p>${pair} · ${SD(x.side)}${x.tf?' · '+x.tf:''}</p><small>Last 24h: ${w} won · ${same.length-w} lost</small>${win?'':'<strong>Tap to see where on the chart</strong>'}<em>Past results do not guarantee future results</em></div>`;
    el.onclick=()=>{el.remove();if(!win)openLoss(pair,x.time)};document.body.append(el);setTimeout(()=>el.remove(),6000);
  }
}

;
const $=id=>document.getElementById(id);
const AI=['Gemini','GPT-OSS','DeepSeek','Qwen','Claude','Mistral','Nemotron','Command','GLM','Gemma'].map(name=>({name,online:false}));
const ALL='XAUUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD BTCUSD'.split(' '),PAIRS=[];
const setPairs=()=>PAIRS.splice(0,PAIRS.length,...ALL.filter(p=>!BIN||p!=='XAUUSD'));setPairs();
let tweening=false,vz=1,focus=null,view={key:'',count:60,off:0},shown={c:[],sig:[],x:null};
const TF={M1:1,M2:2,M5:5,M10:10,M15:15,H1:60,H4:240,D1:1440};
let pair='EURUSD',tf='M1',chart,series,lines=[],cache={},ticket=0;
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const fmt=v=>Number(v).toFixed(v>500?2:v>20?3:5);
const side=s=>s.side==='BUY'?'BUY':'SELL';

const DP=p=>p>500?2:p>20?3:5;
// Groups real M1 candles into a larger timeframe. Nothing is filled in.
function candlesFor(m1,min){
  const out=[];
  for(const c of m1){
    const time=c.time-c.time%(min*60),b=out[out.length-1];
    if(b&&b.time===time){b.high=Math.max(b.high,c.high);b.low=Math.min(b.low,c.low);b.close=c.close}
    else out.push({...c,time});
  }
  return out;
}

// Everything shown comes from your own server and its market data provider
let scanned={},aiInfo=[],version='';
let live=false,connected=false; // server reachable, and market data really arriving
const mini={},day={},seen={};let updated=0;
let feedState={};
const weekend=()=>{const d=new Date(),h=d.getUTCHours(),w=d.getUTCDay();return w===6||(w===0&&h<21)||(w===5&&h>=22)};
const isClosed=p=>p!=='BTCUSD'&&(feedState[p]?.state==='closed'||(weekend()&&seen[p]>0&&Date.now()/1000-seen[p]>300)); // last 60 M1 closes, price 24h ago, newest candle time
const closes=p=>mini[p]||[];
async function get(path){
  if(BIN&&path==='/signals?e='+ENG)return binBook();
  const r=await fetch(path,{signal:AbortSignal.timeout(8000)});
  if(r.status===401){location.reload();throw 0}
  if(!r.ok)throw 0;return r.json();
}
let lastOk=Date.now(),checking=false;
async function checkStatus(){
  if(checking||document.hidden)return;
  checking=true;
  let st=null;
  if(location.protocol.startsWith('http'))try{st=await get('/status')}catch(e){}
  checking=false;
  const recent=Date.now()-lastOk<45000;
  if(st&&st.connected)lastOk=Date.now();
  else if(recent&&live){$('status').lastChild.textContent=$('hb').lastChild.textContent='Reconnecting';return}
  const models=st?st.models:[];aiInfo=models||[];live=Array.isArray(models)&&!!st;connected=live&&!!st.connected;
  if(st){feedState=st.pairs||{};scanned=st.scan||{};version=st.version||'';if(st.note)$('mode').textContent=st.note}
  AI.forEach((a,i)=>{const m=live&&models[i]||{};a.online=!!m.online;if(m.name)a.name=m.name;a.why=m.why});
  $('status').classList.toggle('live',connected);$('status').lastChild.textContent=connected?'Online':'Offline';
  $('hb').classList.toggle('live',connected);$('hb').lastChild.textContent=connected?'Online':'Offline';
  net();
}
let nodes=[],pulseAt=-1e9;
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
function net(){$('count').textContent=`${AI.filter(a=>a.online).length} of 10 AI models connected`}
const faces=[];
const LOGOS={};
'Gemini GPT-OSS DeepSeek Qwen Claude Mistral Nemotron Command GLM Gemma'.split(' ').forEach(n=>{const im=new Image();im.onload=()=>{faces.length=0};im.src='/logos/'+n.toLowerCase()+'.png';LOGOS[n]=im});
function face(i,r,d){
  const c=document.createElement('canvas'),S=Math.ceil(r*2*d);c.width=c.height=S;
  const g=c.getContext('2d');g.scale(S/100,S/100);
  const h=[214,232,252,196,224,268,186,240,206,258][i],f=g.createLinearGradient(0,0,100,100);
  f.addColorStop(0,`hsl(${h} 85% 70%)`);f.addColorStop(1,`hsl(${h} 70% 40%)`);
  const box=(x,y,w,hh,q,col)=>{g.fillStyle=col;g.beginPath();g.roundRect?g.roundRect(x,y,w,hh,q):g.rect(x,y,w,hh);g.fill()};
  g.fillStyle=f;g.beginPath();g.arc(50,50,50,0,7);g.fill();
  const logo=LOGOS[AI[i].name];if(logo&&logo.complete&&logo.naturalWidth){g.fillStyle='#fff';g.fill();g.drawImage(logo,18,18,64,64);return c}
  box(28,76,44,30,14,'#ffffffcc');box(24,27,52,45,i%3===0?22:i%3===1?14:8,'#fff');
  box(i%2?47:34,15,i%2?6:32,14,3,'#fff');box(31,39,38,17,8,`hsl(${h} 45% 18%)`);
  g.fillStyle=`hsl(${h-30} 100% 72%)`;
  if(i%4===2){box(37,45,26,5,2,g.fillStyle)}else for(const x of[41,59]){g.beginPath();g.arc(x,47.5,i%4===3?5:3.5,0,7);g.fill()}
  box(41,62,18,3.5,2,`hsl(${h} 40% 65%)`);
  return c;
}
function orbit(ms){
  requestAnimationFrame(orbit);
  const el=$('net'),w=el.clientWidth;if(!w)return;
  const d=Math.min(2,devicePixelRatio||1),px=Math.round(w*d);
  if(el.width!==px){el.width=el.height=px;faces.length=0}
  const g=el.getContext('2d'),t=still?0:ms/1000,m=w/2,O=w*.375,r=w*.068,age=(performance.now()-pulseAt)/1000,pulse=age<3.2;
  g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,w);g.textAlign='center';g.textBaseline='middle';g.lineCap=g.lineJoin='round';
  const circ=(x,y,q,col,line)=>{g.beginPath();g.arc(x,y,q,0,7);if(line){g.strokeStyle=col;g.lineWidth=line;g.stroke()}else{g.fillStyle=col;g.fill()}};
  circ(m,m,O,'#dce3ef',1);g.setLineDash([2,9]);g.lineDashOffset=-t*9;circ(m,m,O*1.13,'#b7c6e8',1.5);g.lineDashOffset=t*14;circ(m,m,O*.42,'#b7c6e8',1.5);g.setLineDash([]);g.lineDashOffset=0;circ(m,m,O*.64,'#e8edf5',1);
  nodes=AI.map((a,i)=>{const k=i*Math.PI/5+t*.07-Math.PI/2;return[m+O*Math.cos(k),m+O*Math.sin(k)]});
  AI.forEach((a,i)=>{
    const [x,y]=nodes[i],ux=(x-m)/O,uy=(y-m)/O,col=a.online?'#0a9b6c':'#d94359';
    const path=amp=>{g.beginPath();g.moveTo(m,m);for(let n=1;n<10;n++){const u=n/10,j=Math.sin(t*23+n*2.7+i*5)*Math.sin(t*11+n+i)*amp;g.lineTo(m+ux*O*u-uy*j,m+uy*O*u+ux*j)}g.lineTo(x,y);g.stroke()};
    g.strokeStyle=a.online?'#0a9b6c30':'#d9435955';g.lineWidth=a.online?5:1.2;g.setLineDash(a.online?[]:[3,6]);path(0);g.setLineDash([]);
    if(a.online){g.strokeStyle=col;g.lineWidth=1.3;path(4)}
    for(let n=0;a.online&&n<2;n++){
      const u=1-((t*(pulse?1.5:.5)+i*.13+n*.5)%1);
      const c=pulse?'#2456e6':col;
      circ(m+ux*O*u,m+uy*O*u,pulse?6:4,c+'33');circ(m+ux*O*u,m+uy*O*u,pulse?3:1.9,c);
    }
    circ(x,y,r+7,col+'1f');if(pulse&&a.online){const h=Math.max(0,Math.sin((age*2.4-i*.1)*Math.PI));circ(x,y,r+7+h*7,`rgba(36,86,230,${h*.28})`)}circ(x,y,r+3,'#fff');circ(x,y,r+3,col,2);
    g.drawImage(faces[i]||(faces[i]=face(i,r,d)),x-r,y-r,r*2,r*2);
    circ(x+r*.75,y+r*.75,4.5,col);circ(x+r*.75,y+r*.75,4.5,'#fff',1.5);
    g.fillStyle='#14213d';g.font='700 10.5px "Manrope",sans-serif';g.fillText(a.name,x,y+r+13);
  });
  if(pulse)for(let n=0;n<3;n++){const u=age*.9-n*.3;if(u>0&&u<1)circ(m,m,w*.12+u*w*.36,`rgba(36,86,230,${1-u})`,3)}
  const c=w*.125*(1+Math.sin(t*2)*.025),f=g.createLinearGradient(m-c,m-c,m+c,m+c);f.addColorStop(0,prefs.a1||'#4a7dff');f.addColorStop(1,prefs.a2||'#152c7a');
  circ(m,m,c+16,'#2456e610');circ(m,m,c+8,'#2456e61c');g.shadowColor='rgba(36,86,230,.45)';g.shadowBlur=26;g.shadowOffsetY=8;circ(m,m,c,f);g.shadowColor='transparent';g.shadowBlur=g.shadowOffsetY=0;circ(m,m,c-5,'#ffffff40',1);
  g.strokeStyle='#2456e6';g.lineWidth=2;g.beginPath();g.arc(m,m,c+12,t,t+1.6);g.stroke();
  g.fillStyle='#fff';g.font=`800 ${c*.38}px "Manrope",sans-serif`;g.fillText('Nexora',m,m-5);g.font=`700 ${c*.21}px "Manrope",sans-serif`;g.fillText((window.runCount||0)+' running',m,m+c*.36);
}
$('net').onclick=e=>{const b=$('net').getBoundingClientRect(),i=nodes.findIndex(n=>Math.hypot(n[0]-(e.clientX-b.left),n[1]-(e.clientY-b.top))<30);if(i>=0)openAI(i)};
function world(){
  $('world').innerHTML=[['New York','America/New_York'],['London','Europe/London'],['Dubai','Asia/Dubai'],['Dhaka','Asia/Dhaka'],['Tokyo','Asia/Tokyo']].map(([n,z])=>`<div><b>${new Date().toLocaleTimeString('en-GB',{timeZone:z}).slice(0,5)}</b>${n}</div>`).join('');
}
function ticker(){
  const h=PAIRS.filter(p=>mini[p]).map(p=>`<span>${p} <b>${quote(p)}</b></span>`).join('');
  $('run').innerHTML=h+h;
}

let current=null,price=0;

// Votes are shown only when the server sends real ones
function votes(x){return x.votes||[]}
const cls=v=>v==='BUY'?'up':v==='SELL'?'dn':'mut';
function breakdown(x){
  return boxes(x);const v=votes(x);if(!v.length)return'<p class="mut">Source: moving average crossover on closed M1 candles. This signal has no AI votes.</p>';
  const count=k=>v.filter(a=>a.vote===k).length,yes=v.filter(a=>a.vote===side(x));
  const avg=yes.length?Math.round(yes.reduce((t,a)=>t+Number(a.confidence),0)/yes.length):0;
  const top=[...yes].sort((a,b)=>b.confidence-a.confidence).slice(0,3);
  return`<h2>Why ${side(x)}?</h2><p><b>${yes.length} of ${v.length} AI agree (${Math.round(yes.length/v.length*100)}%)</b><br>Average confidence of those: ${avg}%</p>
  <div class="bar ${cls(side(x))}"><i style="width:${yes.length/v.length*100}%"></i></div>
  <p class="mut">BUY ${count('BUY')}, SELL ${count('SELL')}, WAIT ${count('WAIT')}</p>
  <p>${esc(x.summary||'Strongest reasons: '+top.map(a=>a.reason).join(' '))}</p>
  ${v.map(a=>`<div class="vote" onclick="openAI(${AI.findIndex(m=>m.name===a.name)})"><div class="row" style="border:0;padding:0"><b>${esc(a.name)}</b><b class="${cls(a.vote)}">${esc(a.vote)} ${Number(a.confidence)}%</b></div><div class="bar ${cls(a.vote)}"><i style="width:${Number(a.confidence)}%"></i></div><span class="mut">${esc(a.reason)}</span></div>`).join('')}`;
}
function accuracy(list){
  const done=list.filter(t=>t.result==='TP1'||t.result==='SL');
  const rate=(ok,n)=>n?Math.round(ok/n*100)+'%':'--';
  const all=rate(done.filter(t=>t.result==='TP1').length,done.length);
  const each=AI.map(a=>{let ok=0,n=0;done.forEach(t=>{const v=votes(t).find(m=>m.name===a.name);if(!v||v.vote==='WAIT')return;n++;if((v.vote===side(t))===(t.result==='TP1'))ok++});return{name:a.name,p:rate(ok,n),n}});
  return`<div class="acc"><div class="ring" style="--p:${parseInt(all)||0}"><b>${all}</b></div><div><h2>Win rate</h2><span class="mut">All signals on ${pair}: ${done.length} closed in 24h${done.some(t=>!t.bin)?` · 1:1 won ${done.filter(t=>!t.bin&&t.result==='TP1').length} · full 1:3 ${done.filter(t=>t.hit3).length}`:''}</span></div></div>`+(done.some(t=>votes(t).length)?`<div class="grid5">${each.map(e=>`<div><b>${e.p}</b>${esc(e.name)}<br><span class="mut">${e.n} calls</span></div>`).join('')}</div>`:'');
}
function openAI(i){
  const a=AI[i];if(!a)return;
  const v=current&&votes(current).find(m=>m.name===a.name);
  $('info').innerHTML=`<h2>${esc(a.name)}</h2><p class="${a.online?'up':'dn'}"><b>${a.online?'Connected':'Not connected'}</b></p>`+(v?`<p style="margin-top:10px">${pair}: <b class="${cls(v.vote)}">${esc(v.vote)} ${conf(v)}%</b><br>${esc((v.reasons||[v.reason]).filter(Boolean).join(' · '))}</p>`:'<p>No analysis yet.</p>');
  if(!$('sheet').open)$('sheet').showModal();
}

// Money result: the stop loss equals the chosen risk, so 1:3 means -$1 or +$3. Spread not included.
// The field "pips" holds dollars.
const riskUsd=()=>(window.prefs&&prefs.risk)||1;
function pl(x,pair,price){
  if(x.bin)return{pips:x.result==='TP1'?.8:x.result==='SL'?-1:0,usd:null};
  const r=String(x.result),exit=x.closedAt?x.closedAt:r.startsWith('TP')?x.tp[0]:r==='SL'?x.sl:price;
  const gap=Math.abs(x.entry-x.sl);
  return{pips:gap?(exit-x.entry)*(side(x)==='BUY'?1:-1)/gap*riskUsd():0,usd:null};
}
const sign=n=>(n>=0?'+':'-')+Math.abs(n).toFixed(2);
function cash(n){const a=Math.abs(n),t=n<0&&a>=.005?'-':'+';return t+a.toFixed(1)+(BIN?' stake':'R')}
function plText(p){return cash(p.pips)}
function pipSum(rows,name){return rows.filter(r=>r[1]===name&&(!r[0].bin||r[0].entry)).reduce((t,[x,p,px])=>{const exit=x.bin?x.tp[0]:x.closedAt?x.closedAt:String(x.result).startsWith('TP')?x.tp[0]:x.result==='SL'?x.sl:px,size=p.endsWith('JPY')||p==='XAGUSD'?.01:p==='XAUUSD'?.1:p==='BTCUSD'?1:.0001;return t+(exit-x.entry)*(side(x)==='BUY'?1:-1)/size},0)}
function summary(rows){ // rows: [signal, pair, price]
  const v=rows.map(r=>({x:r[0],p:pl(...r)})),win=v.filter(a=>a.x.result!=='Running'&&a.x.result!=='Closed'&&a.p.pips>0).length,loss=v.filter(a=>a.x.result!=='Running'&&a.x.result!=='Closed'&&(BIN?a.p.pips<0:a.p.pips<=0)).length;
  return{n:v.length,win,loss,run:v.filter(a=>a.x.result==='Running').length,pips:v.reduce((t,a)=>t+a.p.pips,0),usd:v.every(a=>a.p.usd!==null)?v.reduce((t,a)=>t+a.p.usd,0):null};
}
// Every count is a shortcut: it opens History filtered to exactly what it counted (pair = one market only)
const tiles=(m,p='')=>`<div class="stats">${[['all',m.n,'','Signals'],['win',m.win,'up','Profit'],['loss',m.loss,'dn','Loss'],['run',m.run,'','Running']].map(([k,n,c,t])=>`<div role="button" tabindex="0" onclick="openHistory('${k}','${p}')"><b class="${c}">${n}</b>${t} ›</div>`).join('')}</div><p class="${m.pips>=0?'up':'dn'}"><b>Net ${cash(m.pips)}</b>${m.usd===null?'':' ('+(m.usd<0?'-':'+')+'$'+Math.abs(m.usd).toFixed(2)+')'}</p>`;
let histPair='',jump=false;
function openHistory(f,p='',list){
  if(f==='loss'&&!list){const l=losses().filter(r=>!p||r.pair===p).at(-1);if(l)return openLoss(l.pair,l.time)}
  histPair=p;jump=true;
  document.querySelector('.chips[data-for="history"]').children[['all','win','loss','run'].indexOf(f)].click();
  if(location.hash==='#history')load();else go('history');
}
const losses=()=>Object.entries(window.lastBook||{}).flatMap(([p,l])=>l.filter(x=>x.result==='SL'&&x.time>=Date.now()/1000+(window.skew||0)-86400).map(x=>({pair:p,time:x.time}))).sort((a,b)=>a.time-b.time||a.pair.localeCompare(b.pair));
function openLoss(name,time){
  if($('sheet').open)$('sheet').close();
  openTrade(name,time,'M1');
}
// A loss tapped inside the AI Zone: close the room first, then show it on the chart
function lossFromRoom(name,time){addEventListener('popstate',()=>setTimeout(()=>openLoss(name,time),50),{once:true});history.back()}
const pips=(p,d)=>p==='BTCUSD'?'$'+d.toFixed(2):(d/(p.endsWith('JPY')?.01:.0001)).toFixed(1)+' pips';
function lossBar(x){
  const bar=$('lossbar');
  if(!x||!focus||x.result!=='SL'){bar.hidden=true;return}
  bar.hidden=false;
  const all=losses(),i=all.findIndex(r=>r.pair===pair&&r.time===x.time),v=votes(x),open=x.entry,close=x.tp[0];
  const nav=(k,t)=>all[i+k]?`<button type="button" onclick="openLoss('${all[i+k].pair}',${all[i+k].time})">${t}</button>`:`<button type="button" disabled>${t}</button>`;
  put('lossbar',`<div class="lbh"><b>✕ Loss · ${pair} · ${hm(x.time)}</b><span>${i+1} of ${all.length}</span></div><p>Signal said <b>${SD(x.side)}</b>, but this candle closed <b>${x.side==='BUY'?'DOWN':'UP'}</b>${open?`: ${fmt(open)} → ${fmt(close)} (${pips(pair,Math.abs(close-open))} against)`:''}.</p><p class="mut">Signal was based on: ${esc((x.why||[]).join(' · ')||'no reason saved')}${v.length?` · ${v.filter(a=>a.vote===x.side).length} of ${v.length} AI agreed`:''}</p><div class="lbn">${nav(-1,'‹ Older')}<button type="button" onclick="openHistory('loss','',true)">All losses</button>${nav(1,'Newer ›')}</div>`);
}
// redraw only when something changed, so a tap is not lost to the 2 second refresh
const put=(id,html)=>{const e=$(id);if(e&&e._html!==html)e.innerHTML=e._html=html};
const label=r=>r==='TP1'?'Profit':r==='SL'?'Loss':r;
// Strength of the setup in percent. It is not a chance of winning.
const level=x=>{const n=Number(x.strength);if(!n)return'';
  return`<span class="up"><b>${n>=75?'Super':'Medium'}</b> · Strength ${n}%</span>`};
// One row per AI: its vote, its own confidence on this signal, and its real win record over the last 24 hours
let aiRows=[];
function record(name){
  const d=aiRows.filter(([x])=>(x.result==='TP1'||x.result==='SL')&&votes(x).some(v=>v.name===name&&v.vote===x.side));
  return{n:d.length,won:d.filter(r=>r[0].result==='TP1').length};
}
const conf=v=>Number(v.conf??v.confidence)||0;
const tally=x=>{const v=votes(x),no=v.filter(a=>a.vote!==x.side&&a.vote!=='WAIT'&&a.vote!=='SKIP').length;return`${v.filter(a=>a.vote===x.side).length} of ${v.length} AI agreed · ${no} against`};
// For/against meter and one box per AI; tap a box to read why
const openVotes=new Set(),seenVotes={};
function keepVote(el){el.open?openVotes.add(el.dataset.k):openVotes.delete(el.dataset.k)}
function chips(x,why){
  const v=votes(x);if(!v.length)return`<div class="aip mut"><div class="aih">${level(x)||'No AI vote'}</div></div>`;
  const yes=v.filter(a=>a.vote===x.side),no=v.filter(a=>a.vote==='BUY'||a.vote==='SELL').filter(a=>a.vote!==x.side);
  const id=(x.bin?'b':'f')+x.time+(x.tf||'')+(x.entry||'')+(why?'w':'');
  const fresh=Date.now()-(seenVotes[id]=seenVotes[id]||Date.now())<1500?' fresh':'';
  const all=[...v,...(x.asked||[]).filter(n=>!v.some(a=>a.name===n)).map(name=>({name}))];
  const one=(a,i)=>{const side=a.vote==='BUY'||a.vote==='SELL'?a.vote:'',r=record(a.name),k=id+a.name,note=(a.reasons||[a.reason]).filter(Boolean).join(' · ');
    const tag=side?`<em class="${side==='BUY'?'u':'d'}">${side==='BUY'?'▲':'▼'} ${SD(side)}</em>`:`<em>${a.vote?'HOLD':'NO REPLY'}</em>`;
    return`<details class="vb" style="--i:${i}" data-k="${esc(k)}" ${openVotes.has(k)?'open':''} ontoggle="keepVote(this)"><summary><b>${esc(a.name)}</b>${tag}<span class="cf"><i style="width:${side?Number(conf(a)):0}%"></i></span><strong>${side?conf(a)+'%':'--'}</strong></summary><p>${esc(note||'No reason given')}</p><small>24h: ${r.n?`${r.won}/${r.n} won`:'--'}${a.sec?` · ${Number(a.sec)}s`:''}</small></details>`};
  const avg=yes.length?Math.round(yes.reduce((t,a)=>t+Number(conf(a)),0)/yes.length):0;
  const past=rows=>rows.length?`${Math.round(rows.filter(r=>r.result==='TP1').length/rows.length*100)}% (${rows.filter(r=>r.result==='TP1').length}/${rows.length})`:'no results yet';
  const done=Object.values(window.lastBook||{}).flat().filter(r=>!!r.bin===!!x.bin&&(r.result==='TP1'||r.result==='SL'));
  return`<div class="aip vp${fresh}" onclick="if(event.target.closest('details'))event.stopPropagation()"><div class="hero"><div class="dir ${x.side==='BUY'?'u':'d'}">${x.side==='BUY'?'▲':'▼'} ${esc(SD(x.side))}</div><div class="score"><b>${avg}%</b><small>AI confidence</small></div></div><div class="aih"><b>${yes.length}/${v.length} AI agree</b>${level(x)}</div><div class="meter"><i style="width:${Math.round(yes.length/v.length*100)}%"></i></div><small>Actual win rate, 24h: ${past(done)}</small><div class="vgrid">${all.map(one).join('')}</div></div>`;
}
// The room opens on top of the app, so going back never reloads the page
function openRoom(){
  if(document.getElementById('roomframe'))return;
  const f=document.createElement('iframe');f.id='roomframe';f.title='Live AI Room';f.src='/live-room?m='+(BIN?'bin':'fx');
  f.style.cssText='position:fixed;inset:0;width:100%;height:100%;border:0;z-index:2000;background:#0a0f24';
  history.pushState({room:1},'');document.body.append(f);
}
addEventListener('popstate',()=>document.getElementById('roomframe')?.remove());
const reach=x=>[x.best?(x.hit3?'1:3 reached ✓':`Best so far 1:${x.best}`):'',x.chase?'still tracking 1:3':'',x.swept?'price crossed the stop level after 1:1':'',x.replaced?'ended by a new signal':''].filter(Boolean).join(' · ');
const line=(x,name,px)=>{const p=pl(x,name,px);return`<div class="row" data-s="${x.result==='Running'?'run':p.pips>0?'win':BIN&&p.pips===0?'draw':'loss'}" style="cursor:pointer;flex-wrap:wrap" onclick="tradeInfo('${name}',${Number(x.time)},'${x.tf||'M1'}')">${reach(x)?`<small class="mut" style="flex-basis:100%">${reach(x)}</small>`:''}<span><b class="${cls(x.side)}">${esc(SD(x.side))}</b> ${coins(name)} ${name}<br><span class="mut">${new Date(x.time*1000).toLocaleTimeString('en-GB').slice(0,5)}${x.bin?' · '+x.tf:''}</span></span><b class="${p.pips>=0?'up':'dn'}" style="text-align:right">${esc(label(x.result))}${x.result==='SL'?' · on chart':''} ›<br>${plText(p)}${x.hit3?'<br><small>1:3 reached ✓</small>':''}</b>${chips(x)}</div>`};

const hm=t=>new Date(t*1000).toLocaleTimeString('en-GB').slice(0,5);
function openTrade(name,time,frame='M1'){pair=name;tf='M1';focus=time;view.key='';if(location.hash==='#chart')load();else go('chart');scrollTo(0,0)}
function zoom(f){view.count=Math.round(Math.min(300,Math.max(20,view.count*f)));paint()}
function full(){const on=$('wrap').classList.toggle('max');$('full').textContent=on?'Close':'Full screen';paint()}
function latest(){vz=1;vp=0;focus=null;view.off=0;view.count=60;load()}
function candle(g,up,px,top,bot,by,bw,bh){
  const p=window.prefs||{},c=up?p.cu||'#0b9b6b':p.cd||'#e0455a',edge=c==='#ffffff'?'#334155':c;
  g.fillStyle=edge;g.fillRect(px-.5,top,1,bot-top);g.fillRect(px-bw/2,by,bw,bh);
  if(c!==edge&&bw>2&&bh>2){g.fillStyle=c;g.fillRect(px-bw/2+1,by+1,bw-2,bh-2)}
}
function draw(candles,sig,x){
  shown={c:candles,sig,x};
  const key=pair+tf;
  if(view.key!==key){
    view={key,count:60,off:0};vz=1;vp=0;
    if(focus&&x){const i=candles.findIndex(c=>c.time+TF[tf]*60>x.time);if(i>=0){const e=x.exitTime?candles.findIndex(c=>c.time+TF[tf]*60>x.exitTime):i,len=Math.max(0,e-i);view.count=Math.min(300,Math.max(60,len+40));view.off=Math.max(0,candles.length-i-view.count+20);
      if(x.bin&&x.result==='SL'){view.count=40;view.off=candles.length-i-18}}}
  }
  paint();
}
// A finished trade leaves the running chart. Opened from History, it shows its red and green zones again.
const zoned=x=>x&&(x.bin||x.result==='Running'||focus===x.time)?x:null;
function paint(){
  const el=$('chart'),w=el.clientWidth,h=el.clientHeight,d=devicePixelRatio||1,{c,sig}=shown,x=zoned(shown.x);
  if(!w||!c.length)return;
  if(el.width!==Math.round(w*d)||el.height!==Math.round(h*d)){el.width=Math.round(w*d);el.height=Math.round(h*d)}
  const g=el.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
  view.off=Math.max(-view.count*.6,Math.min(view.off,c.length-10));
  const endF=c.length-view.off,startF=endF-view.count,i0=Math.max(0,Math.floor(startF)),part=c.slice(i0,Math.max(i0+2,Math.min(c.length,Math.ceil(endF))));
  const R=w-62,B=h-22,step=(x&&!x.bin?R-66:R)/view.count,span=TF[tf]*60;
  const all=part.flatMap(k=>[k.high,k.low]).concat(x&&!x.bin&&view.count>=50&&vz===1?[x.sl,x.goal??x.tp[0]]:[]);
  const top=Math.max(...all),bot=Math.min(...all),half0=(top-bot)/2,mid=(top+bot)/2+vp*half0*2,half=(top-bot)/2*vz,hi=mid+half,lo=mid-half,Y=v=>24+(hi-v)/(hi-lo||1)*(B-48);const shift=(i0-startF)*step;scale={hi,lo,B,R,step,part,shift};
  const X=t=>{const i=part.findIndex(k=>t>=k.time&&t<k.time+span);return i<0?null:shift+i*step+step/2};
  g.font='10px sans-serif';
  if(x&&!x.bin){const from=Math.max(0,X(x.time)??(x.time<part[0].time?0:R)),far=x.goal??(x.lv||x.tp).at(-1);
    const zone=(v,col)=>{g.fillStyle=col;g.fillRect(from,Math.min(Y(x.entry),Y(v)),R-from,Math.abs(Y(v)-Y(x.entry)))};
    zone(far,'#0b9b6b24');zone(x.sl,'#e0455a30')}
  const pad=(hi-lo)*24/(B-48);for(const v of levels(lo-pad,hi+pad,B/55)){g.fillStyle='#e6ecf6';g.fillRect(0,Y(v),R,1);g.fillStyle='#667794';g.fillText(v.toFixed(DP(v)),R+3,Y(v)+3)}
  const marks=timeMarks(part,TF[tf],step);g.fillStyle='#e6ecf6';marks.forEach(i=>g.fillRect(shift+i*step+step/2,0,1,B));
  g.save();g.beginPath();g.rect(0,0,R,B);g.clip();
  const before=c.indexOf(part[0]);
  (ind.ema?[[8,'#0b9b6b'],[13,'#7aa35a'],[21,'#d98a3d'],[34,'#e0455a']]:[]).forEach(([n,col])=>{let e=c[Math.max(0,before-n*3)].close;g.strokeStyle=col+'99';g.lineWidth=1.2;g.beginPath();c.slice(Math.max(0,before-n*3),before+part.length).forEach((k,i,a)=>{e+=(k.close-e)*2/(n+1);const j=i-(a.length-part.length);if(j>=0)g[j?'lineTo':'moveTo'](shift+j*step+step/2,Y(e))});g.stroke()});
  part.forEach((k,i)=>candle(g,k.close>=k.open,shift+i*step+step/2,Y(k.high),Y(k.low),Y(Math.max(k.open,k.close)),step*.7,Math.max(1,Math.abs(Y(k.open)-Y(k.close)))));
  g.restore();
  g.fillStyle='#667794';
  marks.forEach(i=>{const x0=shift+i*step+step/2-13;if(x0>-10&&x0<R-26)g.fillText(TF[tf]>=1440?new Date(part[i].time*1000).toLocaleDateString('en-GB').slice(0,5):hm(part[i].time),x0,h-7)});
  const tag=(px,py,text,color)=>{g.font='bold 10px sans-serif';const tw=g.measureText(text).width+10,l=Math.max(0,Math.min(px-tw/2,R-tw));g.fillStyle=color;g.fillRect(l,py-9,tw,18);g.fillStyle='#fff';g.fillText(text,l+5,py+4)};
  binMarks(g,sig.map(s=>({...s,at:s.time,time:s.time-s.time%span})),part,X,Y,B,R,span);
  if(focus&&x&&x.bin&&x.result==='SL'&&x.time===focus){
    const bx=X(x.time);
    if(bx!==null){
      const wide=Math.max(step,18),red='#e0455a';
      g.save();g.fillStyle='#e0455a24';g.fillRect(bx-wide/2,0,wide,B);
      g.strokeStyle=red;g.lineWidth=1;g.setLineDash([4,3]);g.strokeRect(bx-wide/2,1,wide,B-2);
      for(const [v,col] of [[x.entry,'#2456e6'],[x.tp[0],red]]){if(!v)continue;g.strokeStyle=col;g.beginPath();g.moveTo(bx,Y(v));g.lineTo(R,Y(v));g.stroke()}
      g.setLineDash([]);tag(bx,12,'LOSS HERE',red);
      if(x.entry){const a=Y(x.entry),z=Y(x.tp[0]),push=Math.max(0,20-Math.abs(a-z))/2*(a<=z?1:-1);tag(R+31,a-push,'OPEN','#2456e6');tag(R+31,z+push,'CLOSE',red)}
      g.restore();
    }
  }
  if(x&&!x.bin){
    const from=Math.max(0,X(x.time)??0),lv=[x.goal??(x.lv||x.tp).at(-1)];
    const flag=(v,name,col)=>{const y=Y(v),l=R-62;g.fillStyle=col;g.fillRect(from,y,l-from,1.2);g.beginPath();g.moveTo(l-7,y);g.lineTo(l,y-13);g.lineTo(R-2,y-13);g.lineTo(R-2,y+13);g.lineTo(l,y+13);g.fill();g.fillStyle='#fff';g.textAlign='center';g.font='bold 9px sans-serif';g.fillText(name,l+30,y-2);g.fillText(v.toFixed(DP(v)),l+30,y+9);g.textAlign='left'};
    lv.forEach((v,i)=>flag(v,cash(Math.abs(v-x.entry)/Math.abs(x.entry-x.sl)*riskUsd()),'#0b9b6b'));flag(x.sl,cash(-riskUsd()),'#e0455a');flag(x.entry,'ENTRY','#2f5bea');
    const px=x.exitTime&&X(x.exitTime);
  }
  if(view.off<1){const k=part[part.length-1],py=Y(k.close),col=k.close>=k.open?(window.prefs?.cu==='#ffffff'?'#334155':window.prefs?.cu||'#0b9b6b'):window.prefs?.cd||'#e0455a';if(py>0&&py<B){g.strokeStyle=col;g.lineWidth=1;g.setLineDash([2,3]);g.beginPath();g.moveTo(0,py);g.lineTo(R,py);g.stroke();g.setLineDash([]);tag(R+31,py,k.close.toFixed(DP(k.close)),col)}}
  if(!isClosed(pair)){
    const left=Math.ceil(span-(Date.now()/1000+(window.skew||0))%span),t=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0'),hot=left<=10?'#d9304f':'#2456e6';
    const box=(bx,by,text,size)=>{g.font=`bold ${size}px sans-serif`;g.fillStyle=hot;g.fillRect(bx,by,g.measureText(text).width+12,size+9);g.fillStyle='#fff';g.fillText(text,bx+6,by+size+3)};
    const r=$('ray')?.getBoundingClientRect(),seen=r&&r.width&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('#ray');
    if(view.off<1&&!seen){const py=Math.max(10,Math.min(B-32,Y(part[part.length-1].close)));box(R+8,py+11,t,11)}
  }
}
// Buy/Sell label on the candle where the signal arrives; tick or cross on the next (traded) candle
function binMarks(g,sig,part,X,Y,B,R,span){
  const fit=v=>Math.max(14,Math.min(B-14,v));
  g.save();g.beginPath();g.rect(0,0,R,B);g.clip();g.textAlign='center';
  sig.forEach(s=>{
    const buy=s.side==='BUY',dir=buy?1:-1,px=X(s.time-span),k=part.find(q=>q.time===s.time-span);
    if(px!==null&&k){const tip=fit((buy?Y(k.low)+8:Y(k.high)-8)),mid=fit(tip+dir*17);
      g.fillStyle=buy?'#089981':'#f23645';g.beginPath();
      g.rect(px-19,mid-11,38,22);g.moveTo(px-6,mid-dir*11);g.lineTo(px,mid-dir*18);g.lineTo(px+6,mid-dir*11);g.fill();
      g.fillStyle='#fff';g.font='600 12px sans-serif';g.fillText(buy?'Buy':'Sell',px,mid+4)}
    if(s.result!=='TP1'&&s.result!=='SL')return;
    if(!s.bin&&focus!==s.at)return; // Forex: no win/loss sticker on the running chart
    const nx=X(s.time),n=part.find(q=>q.time===s.time);if(nx===null||!n)return;
    const win=s.result==='TP1',y=fit(buy?Y(n.high)-18:Y(n.low)+18);
    g.fillStyle=win?'#6cbf3a':'#f23645';g.fillRect(nx-9,y-9,18,18);
    g.strokeStyle='#fff';g.lineWidth=2.8;g.lineCap='round';g.beginPath();
    if(win){g.moveTo(nx-5,y);g.lineTo(nx-1.5,y+4);g.lineTo(nx+5,y-4)}
    else{g.moveTo(nx-4,y-4);g.lineTo(nx+4,y+4);g.moveTo(nx+4,y-4);g.lineTo(nx-4,y+4)}
    g.stroke()});
  g.restore();
}
const touch=new Map();
let axis=null;
$('chart').onpointerdown=e=>{if(e.clientX-$('chart').getBoundingClientRect().left>$('chart').clientWidth-64)axis={id:e.pointerId,y:e.clientY};touch.set(e.pointerId,e.clientX);try{$('chart').setPointerCapture(e.pointerId)}catch(_){}};
$('chart').onpointerup=$('chart').onpointercancel=e=>{touch.delete(e.pointerId);axis=null};
$('chart').onpointermove=e=>{
  if(!touch.has(e.pointerId))return;
  if(axis&&axis.id===e.pointerId){vz=Math.min(6,Math.max(.3,vz*Math.exp((e.clientY-axis.y)*.008)));axis.y=e.clientY;paint();return}
  const old=[...touch.values()],prev=touch.get(e.pointerId);touch.set(e.pointerId,e.clientX);
  if(touch.size===2){const now=[...touch.values()],a=Math.abs(old[0]-old[1]),b=Math.abs(now[0]-now[1]);if(a>10&&b>10)zoom(a/b)}
  else{view.off+=(e.clientX-prev)/(($('chart').clientWidth-62)/view.count);paint()}
};
$('chart').ondblclick=latest;
$('chart').onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?1.15:.87)};
$('rr').innerHTML='<p class="mut">Target is always 1:3. Touching 1:1 counts as profit, counted at 1:1.</p>';
const oneR=x=>+(x.entry+(x.entry-x.sl)).toFixed(DP(x.entry)); // 1:1 price, works for BUY and SELL
let candlesAt=0;
async function candlesNow(name){ // full history every 30 s; /tick keeps the newest candle live in between
  if(view.key===name+tf&&shown.c.length&&Date.now()-candlesAt<30000)return shown.c.slice();
  const c=await get(`/candles?pair=${name}&tf=${tf}`);candlesAt=Date.now();return c;
}
async function load(){
  const id=++ticket,name=pair;let book={},candles=[],failed=false;
  const fail=empty=>()=>{failed=true;return empty};
  if(live)[,book,candles]=await Promise.all([loadQuotes(),get('/signals?e='+ENG).catch(fail({})),candlesNow(name).catch(fail([]))]);
  else await loadQuotes();
  if(id!==ticket)return;
  const px=p=>mini[p]?.at(-1);
  showDataState(failed);showQuote(name);
  window.lastBook=book;
  const rows=Object.keys(book).flatMap(p=>book[p].map(x=>[x,p,px(p)??x.entry])).filter(r=>r[0].result==='Running'||r[0].time>=Date.now()/1000-86400);
  aiRows=rows;
  put('total',tiles(summary(rows)));put('htotal',tiles(summary(rows)));
  const latest=Math.max(0,...rows.map(r=>r[0].time));
  if(live&&newest&&latest>newest){const r=rows.find(a=>a[0].time===latest);alertPulse('New signal: '+r[1]+' '+SD(r[0].side))}
  if(live)newest=latest;
  $('hpair').hidden=!histPair;$('hpair').textContent=histPair+' only  ✕';
  $('hlist').innerHTML=rows.filter(r=>!histPair||r[1]===histPair).sort((a,b)=>b[0].time-a[0].time).map(r=>line(...r)).join('')||'No signals.';
  list(rows);hero(rows);ticker();celebrate(rows);whyBoard();
  const mine=rows.filter(r=>r[1]===name),here=mine.map(r=>r[0]).filter(x=>!BIN||x.tf===tf),run=here.filter(x=>x.result==='Running').at(-1)||here.filter(x=>x.chase).at(-1);
  const chosen=focus?here.find(x=>x.time===focus):run;
  current=chosen||null;lossBar(chosen);price=px(name)??candles.at(-1)?.close??0;
  $('pname').textContent=name+' · '+(BIN?'1 minute chart':'signals based on M1');
  put('pstats',tiles(summary(mine),name));
  $('plist').innerHTML=[...mine].reverse().map(r=>line(...r)).join('')||'No signals.';
  $('signal').innerHTML=chosen&&chosen.bin?`<h2 class="${cls(chosen.side)}">${esc(label(chosen.result))}: ${SD(chosen.side)} · NEXT CANDLE ENTRY ${hm(chosen.time)}</h2><p class="mut">${esc(chosen.why.join(' · '))}</p>${chips(chosen,true)}`:chosen?`<h2 class="${cls(chosen.side)}">${esc(label(chosen.result))}: ${esc(chosen.side)} at ${hm(chosen.time)}</h2>`+[['Entry',chosen.entry],['Stop loss',chosen.sl],['1:1 (counts as profit)',oneR(chosen)],[chosen.hit3?'1:3 target reached ✓':'1:3 target',chosen.goal??chosen.tp[0]]].map(r=>`<div class="row"><span>${r[0]}</span><b>${Number(r[1]).toFixed(DP(r[1]))}</b></div>`).join('')+`<p class="mut">${esc(chosen.source||'')}${chosen.why?': '+esc(chosen.why.join(' · ')):''}</p>`+(reach(chosen)?`<p><b>${reach(chosen)}</b></p>`:'')+(chosen.moves||[]).map(m=>`<p><b>${hm(m.time)}</b> ${esc(m.text)}</p>`).join('')+breakdown(chosen):'<h2>No running signal</h2><p class="mut">A signal appears when the scanner finds a clean setup.</p>'+(scanned[name]?`<p class="mut">Last check ${hm(scanned[name].time)}: ${esc(scanned[name].text)}</p>`:'');
  $('acc').innerHTML=accuracy(mine.map(r=>r[0]));
  if(!candles.length){ // never leave another pair's chart on screen
    ['chart','aic','rsi'].forEach(i=>{$(i).width=$(i).width});scale=null;
    ['aiwhy','aitags','aimode'].forEach(i=>$(i).textContent='');$('aitags').dataset.v='';
  }
  draw(candles,here,chosen);gauge(chosen);aiVotes(here);
  if(jump&&location.hash==='#history'){jump=false;$('hlist').parentNode.scrollIntoView()}
}
// Why a market has no signal right now
function whyBoard(){
  const ai=AI.filter(a=>a.online).length;
  const rows=PAIRS.map(p=>{
    const s=scanned[p],age=seen[p]?Math.round(Date.now()/1000-seen[p]):null;
    const data=age===null?'No price data':isClosed(p)?'Market closed':age>180?'Prices are old':'Prices live';
    const text=BIN?Object.entries(binNotes).map(([t,n])=>{const part=String(n).split('; ').find(q=>q.includes(p));return part?t+': '+part:''}).filter(Boolean).join(' | '):s&&s.text;
    return`<div class="why"><div class="aivh"><b>${p}</b><span class="${data==='Prices live'?'up':'dn'}">${data}</span></div><p>${esc(offPairs[p]?'Switched off on this phone':text||'Waiting for the next check')}</p>${!BIN&&s?`<small class="mut">Last check ${hm(s.time)}</small>`:''}</div>`}).join('');
  const team=aiInfo.map(a=>{const t=a.timing,ok=a.online&&!(t&&(t.late||t.problem));
    const state=!a.online?'Offline: '+(a.why||''):!t?'Online, not asked yet':t.problem?t.problem:t.late?'Too slow':'Answered in '+t.sec+'s';
    return`<div class="why"><div class="aivh"><b>${esc(a.name)}</b><span class="${ok?'up':'dn'}">${ok?'Working':'Not working'}</span></div><p>${esc(state)}</p></div>`}).join('');
  put('whyboard',`<h2>Why no signal</h2><p class="mut">Version ${esc(version)}</p><p class="mut">${ai} AI online. A signal appears only when at least 3 AI agree with the code.</p>${rows}<h2 style="margin-top:14px">AI status</h2>${team}`);
}
async function loadQuotes(){
  let q={};
  if(live)try{q=await get('/quotes')}catch(e){}
  PAIRS.forEach(p=>{if(q[p]){mini[p]=q[p].closes;day[p]=q[p].day;seen[p]=q[p].time}else{delete mini[p];delete day[p];delete seen[p]}});
  updated=Math.max(0,...Object.values(q).map(x=>x.time));
}
// Says plainly when there is no data, or when prices have stopped moving
function showDataState(failed){
  const when=()=>new Date(updated*1000).toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  $('mode').textContent=!live?'Cannot reach the server. It may be waking up, retrying.'
    :!connected?'Live prices are delayed or reconnecting.'+(updated?` Last price: ${when()}.`:'')
    :!updated?'Waiting for market data.'
    :isClosed(pair)?`${pair} market is closed. Past candles stay available for analysis. Last price: ${new Date(seen[pair]*1000).toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}.`
    :Date.now()/1000-updated>300?`Last price: ${when()}. The data feed has stopped.`
    :failed?'Some data could not be loaded. Retrying.':'';
}
function showQuote(p){
  const v=mini[p]?.at(-1),ch=v===undefined?null:(v/day[p]-1)*100,c=ch===null?'':ch>=0?'up':'dn';
  $('bid').textContent=v===undefined?'--':v.toFixed(DP(v));$('bid').className=c;
  $('chg').textContent=ch===null?'':(ch>=0?'+':'')+ch.toFixed(2)+'% (24h)';$('chg').className=c;
}
function quote(p){const v=closes(p).at(-1);return v===undefined?'--':v.toFixed(DP(v))}
function spark(p){
  const v=closes(p);if(v.length<2)return'<small class="mut">No chart data</small>';
  const a=Math.min(...v),b=Math.max(...v);
  return`<svg viewBox="0 0 ${v.length-1} 24" preserveAspectRatio="none" class="${v.at(-1)>=v[0]?'up':'dn'}"><polygon points="0,24 ${v.map((y,i)=>i+','+(22-(y-a)/(b-a||1)*20).toFixed(1)).join(' ')} ${v.length-1},24"/><polyline points="${v.map((y,i)=>i+','+(22-(y-a)/(b-a||1)*20).toFixed(1)).join(' ')}"/></svg>`;
}
function list(rows=[]){
  const q=$('search').value.toUpperCase();
  $('list').innerHTML=PAIRS.filter(p=>p.includes(q)).map(p=>{const m=summary(rows.filter(r=>r[1]===p));return`<button data-s="${m.n?(m.pips>0?'win':'loss'):''}${m.run?' run':''}" class="tile" onclick="pair='${p}';focus=null;go('chart')"><b>${p}</b><em data-p="${p}">${quote(p)}</em>${spark(p)}<small class="mut">${m.n} signal${m.n===1?'':'s'}</small><span class="wr${m.win+m.loss?'':' none'}" aria-label="Win share of closed trades"><i style="width:${m.win+m.loss?100*m.win/(m.win+m.loss):0}%"></i></span><small><span class="up">${m.win} win</span> / <span class="dn">${m.loss} loss</span></small><small class="pips ${m.pips>=0?'up':'dn'}">${cash(m.pips)}</small><small class="mut">${sign(pipSum(rows,p))} pips</small></button>`}).join('');
}
// Clock and candle countdown
function tick(){
  const d=new Date(),now=d.getTime()/1000+(window.skew||0);
  $('time').textContent=d.toLocaleTimeString('en-GB');
  $('date').textContent=d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const span=TF[tf]*60,left=Math.ceil(span-now%span),two=n=>String(n).padStart(2,'0');
  $('left').textContent=tf==='M1'?left+'s':(left>=3600?Math.floor(left/3600)+':':'')+two(Math.floor(left%3600/60))+':'+two(left%60);
  $('prog').style.width=(100-left/span*100)+'%';
  if(isClosed(pair)){$('left').textContent='Market closed';$('prog').style.width='0%'}
  world();if(Math.floor(now)%5===0||!$('run').innerHTML)ticker();
}
setInterval(tick,1000);tick();
const ICONS={home:'<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',markets:'<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',chart:'<path d="M7 3v18M4 7h6v9H4zM17 3v18M14 9h6v7h-6z"/>',history:'<path d="M3 12a9 9 0 1 0 3-6.7M3 3v4h4M12 7v5l3 2"/>'};
let newest=0,toastTimer;
function alertPulse(text){
  pulseAt=performance.now();
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500);
}
const PAGES={home:'Home',markets:'Markets',chart:'Chart',history:'History'};
function go(p){location.hash=p}
function route(){
  let p=location.hash.slice(1);if(!PAGES[p])p='home';
  const el=p==='chart'?'chart-page':p;
  if(p!=='chart')focus=null;
  document.body.dataset.page=p;scrollTo(0,0);if(p!=='history'){histPair='';jump=false}
  document.querySelectorAll('.page').forEach(x=>x.classList.toggle('show',x.id===el));
  $('back').hidden=p==='home';
  $('nav').innerHTML=Object.entries(PAGES).map(([k,v])=>`<button class="${k===p?'on':''}" onclick="go('${k}')"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${v}</button>`).join('');
  load();
}
$('search').oninput=load;
onhashchange=route;
net();requestAnimationFrame(orbit);checkStatus().then(route);
let refreshing=false;
setInterval(async()=>{if(refreshing)return;refreshing=true;try{await checkStatus();await load()}finally{refreshing=false}},2000);
setInterval(()=>{if(!document.hidden&&document.body.dataset.page==='chart')paint()},250);

function hero(rows){
  const done=rows.filter(r=>r[0].result==='TP1'||r[0].result==='SL').sort((a,b)=>(a[0].exitTime||a[0].time)-(b[0].exitTime||b[0].time));
  let sum=0,wins=0;const v=[0,...done.map(r=>{const p=pl(...r).pips;if(p>0)wins++;return sum+=p})];
  const lo=Math.min(...v),hi=Math.max(...v),n=Math.max(1,v.length-1),pts=v.map((y,i)=>(i/n*300).toFixed(1)+','+(84-(y-lo)/(hi-lo||1)*76).toFixed(1)).join(' ');
  $('hero').onclick=()=>openHistory('all');$('hero').style.cursor='pointer';$('hero').innerHTML=`<p class="mut">Net result, closed signals, last 24 hours</p><div class="big"><b class="${sum>=0?'up':'dn'}">${done.length?cash(sum):'--'}</b><span><strong>${done.length?Math.round(wins/done.length*100)+'%':'--'}</strong><span class="mut">win rate of ${done.length}</span></span></div><svg class="${sum>=0?'up':'dn'}" viewBox="0 0 300 92" preserveAspectRatio="none"><polygon points="0,92 ${pts} 300,92"/><polyline points="${pts}" vector-effect="non-scaling-stroke"/></svg>`;
}
function gauge(x){
  if(!x||x.bin||x.result!=='Running'||!price)return;
  const k=Math.max(0,Math.min(1,(price-x.sl)/(x.tp[0]-x.sl)))*100;
  $('signal').querySelector('h2').insertAdjacentHTML('afterend',`<div class="gauge"><i style="left:${k}%"></i></div><div class="ends mut"><span>Stop loss</span><span>Target</span></div>`);
}
document.querySelectorAll('.chips').forEach(box=>{
  [['all','All'],['win',box.dataset.for==='markets'?'Net positive':'Profit'],['loss',box.dataset.for==='markets'?'Net negative':'Loss'],['run','Running']].forEach(([k,label],i)=>{
    const b=document.createElement('button');b.textContent=label;b.className=i?'':'on';
    b.onclick=()=>{$(box.dataset.for).dataset.f=k;[...box.children].forEach(c=>c.className=c===b?'on':'')};box.append(b);
  });
});
var scale,cross=null,hold;
const basePaint=paint;
paint=function(){
  basePaint();if(!cross||!scale)return;
  const el=$('chart'),g=el.getContext('2d'),{hi,lo,B,R,step,part}=scale;
  const i=Math.max(0,Math.min(part.length-1,Math.floor((cross.x-scale.shift)/step))),k=part[i],x=scale.shift+i*step+step/2,y=Math.max(0,Math.min(B,cross.y)),v=hi-(y-24)/(B-48)*(hi-lo);
  g.fillStyle='#0e1b3366';g.fillRect(x,0,1,B);g.fillRect(0,y,R,1);
  g.fillStyle='#0e1b33';g.fillRect(R,y-9,62,18);g.fillRect(2,2,Math.min(R-4,330),18);
  g.fillStyle='#fff';g.font='bold 10px sans-serif';g.fillText(v.toFixed(DP(v)),R+4,y+4);
  g.fillText(`${hm(k.time)}  O ${k.open.toFixed(DP(k.open))}  H ${k.high.toFixed(DP(k.high))}  L ${k.low.toFixed(DP(k.low))}  C ${k.close.toFixed(DP(k.close))}`,7,14);
};
const cv=$('chart'),down=cv.onpointerdown,move=cv.onpointermove,up=cv.onpointerup;
const at=e=>{const b=cv.getBoundingClientRect();return{x:e.clientX-b.left,y:e.clientY-b.top}};
let start;
cv.onpointerdown=e=>{down(e);clearTimeout(hold);start=at(e);if(touch.size===1&&!axis)hold=setTimeout(()=>{cross=start;paint();navigator.vibrate?.(15)},350);else cross=null};
cv.onpointermove=e=>{if(!touch.has(e.pointerId))return;const p=at(e);if(cross){cross=p;paint();return}if(Math.hypot(p.x-start.x,p.y-start.y)>8)clearTimeout(hold);move(e)};
cv.onpointerup=cv.onpointercancel=e=>{clearTimeout(hold);up(e);if(cross){cross=null;paint()}};
cv.oncontextmenu=e=>e.preventDefault();

var HUE={USD:145,EUR:222,GBP:265,JPY:350,CHF:8,AUD:35,CAD:15,NZD:190,XAU:43,XAG:215,BTC:33};
function coins(p){return`<span class="coins">${[p.slice(0,3),p.slice(3)].map(c=>`<i style="background:linear-gradient(135deg,hsl(${HUE[c]} 75% 55%),hsl(${HUE[c]} 70% ${c==='XAG'?48:34}%))">${{USD:'$',EUR:'€',GBP:'£',JPY:'¥',CHF:'₣',AUD:'A$',CAD:'C$',NZD:'N$',XAU:'Au',XAG:'Ag',BTC:'₿'}[c]}</i>`).join('')}</span>`}
const group=p=>p==='BTCUSD'?'crypto':p.startsWith('X')?'metal':p.includes('USD')?'major':'cross';
var sortBy='default',lastRows=[];
const baseList=list;
list=function(rows=[]){
  lastRows=rows;baseList(rows);
  [...$('list').children].forEach(t=>{
    const p=t.querySelector('b').textContent,m=summary(rows.filter(r=>r[1]===p));
    t.dataset.g=group(p);t.insertAdjacentHTML('afterbegin',coins(p));
    t.style.order=sortBy==='pips'?Math.round(-m.pips*10):sortBy==='rate'?Math.round(-m.win/(m.win+m.loss||1)*1000):0;
  });
  strength();
};
[['all','All'],['major','Majors']].forEach(([k,n],i)=>{const b=document.createElement('button');b.textContent=n;b.className=i?'':'on';b.onclick=()=>{$('list').dataset.c=k;$('cats').querySelectorAll('button').forEach(c=>c.className=c===b?'on':'')};$('cats').append(b)});
$('cats').insertAdjacentHTML('beforeend','<select aria-label="Sort"><option value="default">Sort</option><option value="pips">Net result</option><option value="rate">Win rate</option></select>');
$('cats').lastChild.onchange=e=>{sortBy=e.target.value;list(lastRows)};
function strength(){
  const sum={},n={};
  PAIRS.filter(p=>group(p)!=='metal').forEach(p=>{
    const v=mini[p];if(!v||v.length<2)return;
    const ch=(v.at(-1)/v[0]-1)*100;
    [[p.slice(0,3),ch],[p.slice(3),-ch]].forEach(([c,x])=>{sum[c]=(sum[c]||0)+x;n[c]=(n[c]||0)+1});
  });
  const a=Object.keys(sum).map(c=>[c,sum[c]/n[c]]).sort((x,y)=>y[1]-x[1]),max=Math.max(.01,...a.map(x=>Math.abs(x[1])));
  $('strength').innerHTML=`<h2>Currency strength</h2><p class="mut">Last 40 minutes, from the pairs in this app</p>`+(a.map(([c,v])=>`<div class="cstr">${c}<span><i style="width:${50+v/max*48}%;background:var(--${v>=0?'up':'dn'})"></i></span><em class="${v>=0?'up':'dn'}">${v>=0?'+':''}${v.toFixed(2)}%</em></div>`).join('')||'<p class="mut">Waiting for data.</p>');
}
function sessions(){
  const d=new Date(),h=d.getUTCHours(),w=d.getUTCDay(),closed=w===6||(w===0&&h<21)||(w===5&&h>=22);
  $('sessions').innerHTML=`<h2>Trading sessions</h2><div class="sess">${[['Sydney',21,6],['Tokyo',0,9],['London',8,17],['New York',13,22]].map(([n,a,b])=>{const on=!closed&&(a<b?h>=a&&h<b:h>=a||h<b);return`<div class="${on?'open':''}">${n}<br>${on?'Open':'Closed'}</div>`}).join('')}</div><p class="mut" style="margin-top:8px">${closed?'Forex market is closed for the weekend.':'Approximate UTC session hours.'}</p>`;
}
sessions();setInterval(sessions,30000);
$('calc').innerHTML='<h2>Risk per signal</h2><div class="calc"><label class="mut">Amount you risk ($)<input id="risk" type="number" inputmode="decimal" min="0.01" step="0.5"></label><p class="mut" id="rrtext"></p></div><div id="lot"></div>';
function lot(){
  const k=riskUsd();$('rrtext').textContent=`Stop loss ${cash(-k)}. The target depends on the market.`;
  analysis();
}
function liveBox(){
  const box=$('livebox'),x=current;
  if(!x){box.innerHTML='<span class="mut">'+(BIN?esc(binNotes[tf]||(BTF[tf]?'Waiting for the next '+tf+' setup.':'No binary signals on '+tf+'. Use M1, M2, M5, M10, M15 or H1.')):'No running M1 signal for this pair.')+'</span>';return}
  if(x&&x.bin){box.innerHTML=`<b class="${cls(x.side)}">${SD(x.side)}</b> <span class="mut">candle ${hm(x.time)}</span> <b>${label(x.result)}</b>`;return}
  const k=riskUsd(),gap=Math.abs(x.entry-x.sl),goal=Math.abs(x.tp[0]-x.entry)/gap*k,now=pl(x,pair,price).pips;
  const head=`<b class="${cls(x.side)}">${esc(x.side)}</b> <span class="mut">M1 signal ${hm(x.time)}, shown on ${tf}</span>`;
  box.innerHTML=x.result!=='Running'?`${head}<b class="pl ${now>=0?'up':'dn'}">${label(x.result)} ${cash(now)}</b>`:
  `${head}<b class="pl ${now>=0?'up':'dn'}">${cash(now)} now</b><div class="gauge"><i style="left:${Math.max(0,Math.min(100,(now+k)/(goal+k)*100))}%"></i></div><div class="ends mut"><span>${cash(Math.max(0,now+k)).slice(1)} to stop</span><span>${cash(Math.max(0,goal-now)).slice(1)} more to target</span></div>`;
}
$('risk').value=riskUsd();
$('risk').oninput=e=>{const v=+e.target.value;if(v>0){prefs.risk=v;try{localStorage.setItem('nexora',JSON.stringify(prefs))}catch(_){}load()}};
const paintRisk=paint;paint=function(){paintRisk();if(!tweening)liveBox()};
const baseGauge=gauge;gauge=function(x){baseGauge(x);lot();liveBox()};
var prefs={accent:'cobalt',sound:false};
try{Object.assign(prefs,JSON.parse(localStorage.getItem('nexora')||'{}'))}catch(e){}
document.body.dataset.accent=prefs.accent;
function setPref(k,v){prefs[k]=v;document.body.dataset.accent=prefs.accent;try{localStorage.setItem('nexora',JSON.stringify(prefs))}catch(e){}settings()}
function settings(){
  $('info').innerHTML=`<h2>Settings</h2><p class="mut">Accent colour</p><div class="ctl">${['cobalt','violet','emerald'].map(a=>`<button class="${prefs.accent===a?'on':''}" onclick="setPref('accent','${a}')">${a[0].toUpperCase()+a.slice(1)}</button>`).join('')}</div><p class="mut">Signal alert sound</p><div class="ctl">${[false,true].map(v=>`<button class="${prefs.sound===v?'on':''}" onclick="setPref('sound',${v})">${v?'On':'Off'}</button>`).join('')}</div>`;
  if(!$('sheet').open)$('sheet').showModal();
}
var audio;
const baseAlert=alertPulse;
alertPulse=function(t){
  baseAlert(t);if(!prefs.sound)return;
  try{audio=audio||new AudioContext();audio.resume();[880,1320].forEach((f,i)=>{const o=audio.createOscillator(),g=audio.createGain(),at=audio.currentTime+i*.16;o.frequency.value=f;g.gain.setValueAtTime(.15,at);g.gain.exponentialRampToValueAtTime(.001,at+.15);o.connect(g).connect(audio.destination);o.start(at);o.stop(at+.16)})}catch(e){}
};

prefs.fav=prefs.fav||[];prefs.name=prefs.name||'';
const store=()=>{try{localStorage.setItem('nexora',JSON.stringify(prefs))}catch(e){}};
function profile(){
  $('info').innerHTML=`<div class="who"><img src="${$('me').firstChild.src}" alt="Profile photo"><input id="uname" maxlength="30" placeholder="Your name" value="${esc(prefs.name)}"><p class="mut">${prefs.fav.length} favourite pairs. Saved on this device only.</p></div>`;
  $('uname').oninput=e=>{prefs.name=e.target.value;store()};
  if(!$('sheet').open)$('sheet').showModal();
}
PAGES.insights='Insights';ICONS.insights='<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>';
function insights(){
  const done=lastRows.filter(r=>r[0].result==='TP1'||r[0].result==='SL').sort((a,b)=>(a[0].exitTime||a[0].time)-(b[0].exitTime||b[0].time));
  let gain=0,lost=0,w=0,l=0,sum=0,peak=0,dd=0,streak=0,worst=0;const hr=Array(24).fill(0),by={};
  done.forEach(r=>{const p=pl(...r).pips;if(p>0){gain+=p;w++;streak=0}else{lost-=p;l++;worst=Math.max(worst,++streak)}
    sum+=p;peak=Math.max(peak,sum);dd=Math.max(dd,peak-sum);hr[new Date(r[0].time*1000).getHours()]+=p;by[r[1]]=(by[r[1]]||0)+p});
  const k=(n,v,c='')=>`<div class="card"><span class="mut">${n}</span><b class="${c}">${v}</b></div>`;
  const max=Math.max(1,...hr.map(Math.abs)),top=Math.max(1,...Object.values(by).map(Math.abs));
  $('insights').innerHTML=`<h2>Insights, last 24 hours</h2><p class="mut" style="margin-bottom:10px">${done.length} closed signals. Past results do not predict future results. Spread is not included.</p>
  <div class="kpi">${k('Profit factor',lost?(gain/lost).toFixed(2):'--',gain>lost?'up':'dn')}${k('Average per signal',done.length?cash(sum/done.length):'--',sum>0?'up':'dn')}${k('Largest drawdown',cash(-dd),'dn')}${k('Longest losing streak',worst)}${k('Average win',w?cash(gain/w):'--','up')}${k('Average loss',l?cash(-lost/l):'--','dn')}</div>
  <div class="card"><h2>Result by signal hour</h2><div class="hours">${hr.map((v,i)=>`<span title="${i}:00 ${cash(v)}"><i style="${v>=0?'bottom':'top'}:50%;height:${Math.abs(v)/max*50}%;background:var(--${v>=0?'up':'dn'})"></i></span>`).join('')}</div><div class="ends mut"><span>00:00</span><span>12:00</span><span>23:00</span></div></div>
  <div class="card"><h2>Pair ranking</h2>${Object.entries(by).sort((a,c)=>c[1]-a[1]).map(([p,v])=>`<div class="cstr" style="grid-template-columns:72px 1fr 62px">${p}<span><i style="width:${Math.abs(v)/top*100}%;background:var(--${v>=0?'up':'dn'})"></i></span><em class="${v>=0?'up':'dn'}">${cash(v)}</em></div>`).join('')}</div>
  <button class="on" style="width:100%" onclick="exportCsv()">Export signals (CSV)</button>`;
}
function exportCsv(){
  const rows=[['Pair','Time (UTC)','Side','Entry','Stop','Target','Result','USD'],...lastRows.map(r=>{const x=r[0];return[r[1],new Date(x.time*1000).toISOString(),side(x),x.entry,x.sl,x.goal??x.tp[0],label(x.result),pl(...r).pips.toFixed(2)]})];
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([rows.map(r=>r.join(',')).join('\n')],{type:'text/csv'}));a.download='nexora-signals.csv';a.click();
}
const fb=document.createElement('button');fb.textContent='★';fb.setAttribute('aria-label','Favourites');
fb.onclick=()=>{$('list').dataset.c='fav';$('cats').querySelectorAll('button').forEach(c=>c.className=c===fb?'on':'')};
$('cats').insertBefore(fb,$('cats').lastChild);
const star=document.createElement('button');star.id='star';$('quote').append(star);
const paintStar=()=>{const on=prefs.fav.includes(pair);star.textContent=on?'★':'☆';star.setAttribute('aria-label',on?'Remove favourite':'Add favourite')};
star.onclick=()=>{prefs.fav=prefs.fav.includes(pair)?prefs.fav.filter(p=>p!==pair):[...prefs.fav,pair];store();paintStar();list(lastRows)};
const listPro=list;
list=function(rows){listPro(rows);[...$('list').children].forEach(t=>t.dataset.fav=prefs.fav.includes(t.querySelector('b').textContent)?1:0);paintStar();insights()};

var vp=0;
function stats(p){
  const v=mini[p];if(!v||v.length<22)return null;
  const ema=n=>v.reduce((e,c)=>e+(c-e)*2/(n+1),v[0]);
  let up=0,dn=0;v.slice(-15).forEach((c,i,a)=>{if(i){const d=c-a[i-1];d>0?up+=d:dn-=d}});
  return{rsi:up+dn?Math.round(up/(up+dn)*100):50,trend:ema(9)>ema(21)?'Up':'Down',hi:Math.max(...v),lo:Math.min(...v),last:v.at(-1),move:(v.at(-1)-v.at(-11))/v.at(-11)*100};
}
function analysis(){
  const a=stats(pair);if(!a){$('lot').innerHTML='<p class="mut">Market analysis is waiting for price data.</p>';return}
  const k=(n,v,c='')=>`<div><span class="mut">${n}</span><b class="${c}" style="display:block;font-size:18px">${v}</b></div>`;
  $('lot').innerHTML=`<h2>Market analysis, 1 minute</h2><div class="calc">${k('Trend (EMA 9/21)',a.trend,a.trend==='Up'?'up':'dn')}${k('RSI 14 (simple)',a.rsi+(a.rsi>70?' overbought':a.rsi<30?' oversold':''))}${k('Resistance (40 min)',a.hi.toFixed(DP(a.hi)))}${k('Support (40 min)',a.lo.toFixed(DP(a.lo)))}${k('10-minute move',(a.move>=0?'+':'')+a.move.toFixed(3)+'%',a.move>=0?'up':'dn')}</div>`;
}
// Zoom around the touched point, in both directions
const chartEl=$('chart');
function zoomAt(f,x,y){
  const len=shown.c.length,w=chartEl.clientWidth-62-(shown.x?66:0),old=view.count,frac=Math.max(0,Math.min(1,x/w));
  const start=Math.max(0,len-Math.round(view.off)-old),idx=start+frac*old;
  view.count=Math.round(Math.max(10,Math.min(600,old*f)));
  view.off=len-(idx-frac*view.count+view.count);paint();
}
// Pinch zooms around the fingers, the price scale fits itself, a swipe keeps gliding
const pts=new Map();let mode=null,origin,fling=0,frame=0,speed=0,movedAt=0;
const plotW=()=>chartEl.clientWidth-62-(shown.x?66:0),perPx=()=>view.count/plotW();
const redraw=()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;tweening=true;paint();tweening=false})};
function zoomAt(f,x){
  const len=shown.c.length,w=plotW(),frac=x/w,idx=len-view.off-view.count*(1-frac);
  view.count=Math.max(10,Math.min(600,view.count*f));
  view.off=len-idx-view.count*(1-frac);redraw();
}
chartEl.onpointerdown=e=>{
  cancelAnimationFrame(fling);speed=0;
  const p=at(e);pts.set(e.pointerId,p);try{chartEl.setPointerCapture(e.pointerId)}catch(_){}
  clearTimeout(hold);origin=p;cross=null;mode=p.x>chartEl.clientWidth-64?'axis':'pan';
  if(pts.size===1&&mode==='pan')hold=setTimeout(()=>{mode='cross';cross=origin;paint()},350);
};
chartEl.onpointermove=e=>{
  const prev=pts.get(e.pointerId);if(!prev)return;
  const before=[...pts.values()],p=at(e);pts.set(e.pointerId,p);
  if(Math.hypot(p.x-origin.x,p.y-origin.y)>8)clearTimeout(hold);
  if(pts.size===2){
    clearTimeout(hold);mode='pinch';cross=null;const now=[...pts.values()];
    const gap=a=>Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y),mid=a=>(a[0].x+a[1].x)/2;
    view.off+=(mid(now)-mid(before))*perPx();
    if(gap(before)>20&&gap(now)>20){vz=1;vp=0;zoomAt(gap(before)/gap(now),mid(now))}
    return;
  }
  if(mode==='cross'){cross=p;redraw()}
  else if(mode==='axis'){vz=Math.max(.1,Math.min(10,vz*Math.exp((p.y-prev.y)*.008)));redraw()}
  else if(mode==='pan'){
    const moved=(p.x-prev.x)*perPx(),t=performance.now();
    speed=moved/Math.max(8,t-movedAt);movedAt=t;view.off+=moved;
    if(vz!==1)vp+=(p.y-prev.y)/(chartEl.clientHeight-70);redraw();
  }
};
chartEl.onpointerup=chartEl.onpointercancel=e=>{
  clearTimeout(hold);pts.delete(e.pointerId);
  if(pts.size){mode=null;return}
  if(cross){cross=null;paint()}
  else if(mode==='pan'&&performance.now()-movedAt<80&&!still){
    let v=speed,last=performance.now();
    const go_=t=>{const dt=Math.max(0,t-last);last=t;view.off+=v*dt;v*=Math.exp(-dt/260);redraw();if(Math.abs(v*260)>.3)fling=requestAnimationFrame(go_)};
    fling=requestAnimationFrame(go_);
  }else paint();
  mode=null;
};
chartEl.onwheel=e=>{e.preventDefault();zoomAt(e.deltaY>0?1.15:.87,at(e).x)};
const back_=document.createElement('button');back_.id='tolatest';back_.textContent='\u2192';back_.setAttribute('aria-label','Go to the latest candle');back_.hidden=true;
back_.onclick=()=>{cancelAnimationFrame(fling);view.off=0;vz=1;vp=0;paint()};$('wrap').append(back_);
const paintBack=paint;paint=function(){paintBack();back_.hidden=view.off<3;if(scale)back_.style.top=chartEl.offsetTop+scale.B-44+'px'};
[['Gemini','Google AI Studio'],['GPT-OSS','Groq (OpenAI open model)'],['DeepSeek','OpenRouter free model'],['Qwen','Groq'],['Claude','Anthropic API (paid)'],['Mistral','OpenRouter or NVIDIA NIM'],['Nemotron','NVIDIA NIM'],['Command','Cohere trial key'],['GLM','Cloudflare or OpenRouter'],['Gemma','Google AI Studio']].forEach(([n,v],i)=>{AI[i].name=n;AI[i].via=v});
const baseOpen=openAI;openAI=function(i){baseOpen(i);if(AI[i])$('info').insertAdjacentHTML('beforeend',`<p class="mut">${esc(AI[i].why||'')}</p>`)};
var ind={ema:1,bands:0,levels:1,rsi:0};
[['ema','EMA'],['bands','Bollinger'],['levels','S/R'],['rsi','RSI']].forEach(([k,n])=>{const b=document.createElement('button');b.textContent=n;b.className=ind[k]?'on':'';b.onclick=()=>{ind[k]^=1;b.className=ind[k]?'on':'';paint()};$('inds').append(b)});
const paintInd=paint;
paint=function(){
  paintInd();const el=$('chart'),small=$('rsi');small.hidden=!ind.rsi;if(!scale||!el.clientWidth)return;
  const {hi,lo,B,R,step,part,shift}=scale,c=shown.c,first=c.indexOf(part[0]),d=devicePixelRatio||1;if(first<0)return;
  const g=el.getContext('2d'),Y=v=>24+(hi-v)/(hi-lo||1)*(B-48);
  g.save();g.beginPath();g.rect(0,0,R,B);g.clip();
  if(ind.levels){[[Math.max(...part.map(k=>k.high)),'R','#d63b52'],[Math.min(...part.map(k=>k.low)),'S','#0a8f63']].forEach(([v,n,col])=>{g.strokeStyle=col;g.setLineDash([6,4]);g.beginPath();g.moveTo(0,Y(v));g.lineTo(R,Y(v));g.stroke();g.fillStyle=col;g.fillText(n,4,Y(v)-3)});g.setLineDash([])}
  if(ind.bands)[2,0,-2].forEach(m=>{g.strokeStyle='#7446e899';g.beginPath();part.forEach((_,i)=>{const a=c.slice(Math.max(0,first+i-19),first+i+1).map(k=>k.close),mean=a.reduce((x,y)=>x+y,0)/a.length,dev=Math.sqrt(a.reduce((x,y)=>x+(y-mean)**2,0)/a.length);g[i?'lineTo':'moveTo'](shift+i*step+step/2,Y(mean+m*dev))});g.stroke()});
  g.restore();
  if(!ind.rsi)return;
  const w=small.clientWidth,h=small.clientHeight;small.width=w*d;small.height=h*d;const q=small.getContext('2d');q.scale(d,d);
  const y=v=>h-4-v/100*(h-8);q.font='10px sans-serif';
  [30,70].forEach(v=>{q.fillStyle='#e6ebf4';q.fillRect(0,y(v),R,1);q.fillStyle='#5f6e8a';q.fillText(v,R+4,y(v)+3)});
  q.fillText('RSI 14',4,10);q.strokeStyle='#2456e6';q.lineWidth=1.5;q.beginPath();
  part.forEach((_,i)=>{let u=0,n=0;for(let j=Math.max(1,first+i-13);j<=first+i;j++){const x=c[j].close-c[j-1].close;x>0?u+=x:n-=x}q[i?'lineTo':'moveTo'](shift+i*step+step/2,y(u+n?u/(u+n)*100:50))});q.stroke();
};
function scanner(){
  $('scanner').innerHTML=`<h2>Market scanner</h2><p class="mut">1 minute trend and RSI. Tap a pair to analyze.</p>`+(PAIRS.map(p=>{const a=stats(p);return a?`<button class="scan" onclick="pair='${p}';focus=null;go('chart')"><span>${coins(p)} <b>${p}</b></span><span class="${a.trend==='Up'?'up':'dn'}"><b>${a.trend}</b></span><span class="mut">RSI ${a.rsi}</span></button>`:''}).join('')||'<p class="mut">Waiting for data.</p>');
}
const listScan=list;list=function(r){listScan(r);scanner()};

let aiJump=0,aiMemo={},aiN=70,aiOff=0,aiKey='',ai1=[],aiGot=0,aiTried='',aiBusy=false;
const emaS=(v,n)=>{let e=v[0];return v.map(x=>e+=(x-e)*2/(n+1))};
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const rsiS=cl=>cl.map((_,i)=>{let u=0,d=0;for(let j=Math.max(1,i-13);j<=i;j++){const x=cl[j]-cl[j-1];x>0?u+=x:d-=x}return u+d?u/(u+d)*100:50});
// Swing points: higher or lower than the 3 candles on each side
function swings(c){
  const hi=[],lo=[];
  for(let i=3;i<c.length-3;i++){
    const a=c.slice(i-3,i+4);
    if(c[i].high>=Math.max(...a.map(k=>k.high)))hi.push({v:c[i].high,time:c[i].time});
    if(c[i].low<=Math.min(...a.map(k=>k.low)))lo.push({v:c[i].low,time:c[i].time});
  }
  return{hi,lo};
}
const trendOf=c=>{if(c.length<22)return 0;const cl=c.map(k=>k.close),a=emaS(cl,9).at(-1),b=emaS(cl,21).at(-1),p=cl.at(-1);return a>b&&p>b?1:a<b&&p<b?-1:0};
// Nearest support and resistance zones from M1, M2, M5 and M10. Close levels merge.
function zonesOf(m1,price,atr){
  const found=[];
  [2].forEach(m=>{const s=swings(candlesFor(m1,m).slice(-200));[...s.hi,...s.lo].forEach(x=>found.push({...x,tf:'M'+m}))});
  found.sort((a,b)=>a.v-b.v);
  const zones=[];
  for(const x of found){
    const z=zones.at(-1);
    if(z&&x.v-z.bot<=atr*.8){z.top=x.v;z.n++;z.tfs.add(x.tf);z.time=Math.min(z.time,x.time)}
    else zones.push({bot:x.v,top:x.v,n:1,tfs:new Set([x.tf]),time:x.time});
  }
  zones.forEach(z=>{const mid=(z.top+z.bot)/2,pad=Math.max(0,atr*.3-(z.top-z.bot))/2;z.top+=pad;z.bot-=pad;z.sup=mid<price});
  const strong=zones.filter(z=>z.n>1);
  const near=sup=>strong.filter(z=>z.sup===sup).sort((a,b)=>Math.abs((a.top+a.bot)/2-price)-Math.abs((b.top+b.bot)/2-price)).slice(0,3);
  return{sup:near(true),res:near(false)};
}
// Liquidity sweep: a wick takes a swing point, then the candle closes back inside
function sweepsOf(c){
  const s=swings(c),out=[];
  for(const [list,buy] of [[s.lo,true],[s.hi,false]])for(const p of list){
    const start=c.findIndex(k=>k.time===p.time);
    for(let i=start+4;i<c.length;i++){
      const k=c[i];
      if(buy?k.low<p.v:k.high>p.v){if(buy?k.close>p.v:k.close<p.v)out.push({v:p.v,from:p.time,time:k.time,buy});break}
    }
  }
  return out.sort((a,b)=>a.time-b.time);
}
// Fair value gaps that price has not filled yet
function gapsOf(c){
  const out=[];
  for(let i=Math.max(2,c.length-120);i<c.length-1;i++){
    const a=c[i-2],b=c[i],up=b.low>a.high,dn=b.high<a.low;if(!up&&!dn)continue;
    const g={up,bot:up?a.high:b.high,top:up?b.low:a.low,time:c[i-1].time};
    if(!c.slice(i+1).some(k=>up?k.low<=g.bot:k.high>=g.top))out.push(g);
  }
  return out.slice(-3);
}
function patternOf(c){
  const k=c.at(-2),p=c.at(-3),body=Math.abs(k.close-k.open),range=k.high-k.low||1,low=Math.min(k.open,k.close)-k.low,high=k.high-Math.max(k.open,k.close);
  if(k.close>k.open&&p.close<p.open&&k.close>p.open&&k.open<=p.close)return['Bullish engulfing',1];
  if(k.close<k.open&&p.close>p.open&&k.close<p.open&&k.open>=p.close)return['Bearish engulfing',-1];
  if(low>range*.6&&body<range*.3)return['Hammer (lower wick rejection)',1];
  if(high>range*.6&&body<range*.3)return['Shooting star (upper wick rejection)',-1];
  if(body<range*.1)return['Doji (indecision)',0];
  return['No clear pattern',0];
}
async function aiData(){
  const key=pair,now=Date.now();
  // refetch on a new minute or every 15 s (2 s while a new pair is still loading)
  if(aiBusy||!live||(aiTried===key&&now-aiGot<(aiKey===key?15000:2000)&&(aiKey!==key||Math.floor(now/60000)===Math.floor(aiGot/60000))))return;
  aiBusy=true;aiTried=key;aiGot=now;
  try{const c=await get(`/candles?pair=${key}&tf=M1`);ai1=c;if(aiKey!==key){aiKey=key;aiN=70;aiOff=0}}catch(e){}
  aiBusy=false;if(key===pair&&aiKey===key)aiPaint();
}
function aiPaint(){
  const el=$('aic'),w=el.clientWidth,h=el.clientHeight;if(!w)return;
  if(aiKey!==pair){el.width=el.width;$('aiwhy').innerHTML='<p class="mut">Loading 1 minute candles.</p>';$('aitags').innerHTML='';aiData();return}
  aiData();
  let c=ai1;const liveBar=shown.c.at(-1);
  if(c.length<60){$('aiwhy').innerHTML='<p class="mut">Waiting for at least 60 1 minute candles.</p>';return}
  if(aiMemo.c!==c){
  const cl=c.map(k=>k.close),last=cl.at(-1),f=v=>Number(v).toFixed(DP(last));

  const e9=emaS(cl,9),e21=emaS(cl,21),e50=emaS(cl,50),e200=emaS(cl,200),rsi=rsiS(cl);
  const slow26=emaS(cl,26),macd=emaS(cl,12).map((v,i)=>v-slow26[i]),sg=emaS(macd,9);
  const bb=cl.map((_,i)=>{const a=cl.slice(Math.max(0,i-19),i+1),m=mean(a),d=Math.sqrt(mean(a.map(x=>(x-m)**2)));return[m+2*d,m,m-2*d]});
  const atr=mean(c.slice(-14).map(k=>k.high-k.low))||last*.0001;
  const z=zonesOf(c.slice(-2000),last,atr),sw=sweepsOf(c.slice(-200)),gaps=gapsOf(c),[pat,patV]=patternOf(c);
  const tfs=[2].map(m=>['M'+m,trendOf(candlesFor(c.slice(-2000),m))]);
  const s=swings(c.slice(-200)),H=s.hi.slice(-2),L=s.lo.slice(-2);
  const structure=H.length<2||L.length<2?0:H[1].v>H[0].v&&L[1].v>L[0].v?1:H[1].v<H[0].v&&L[1].v<L[0].v?-1:0;
  const recentSweep=sw.filter(x=>x.time>=c.at(-15).time).at(-1);
  const word=v=>v>0?'Up':v<0?'Down':'Neutral',col=v=>v>0?'up':v<0?'dn':'mut';
  const r=rsi.at(-1),b=bb.at(-1);
  const votes=[...tfs.map(t=>t[1]),structure,Math.sign(e50.at(-1)-e200.at(-1)),Math.sign(macd.at(-1)-sg.at(-1)),r>70?-1:r<30?1:0,last<b[2]?1:last>b[0]?-1:0,patV,recentSweep?(recentSweep.buy?1:-1):0];
  const score=votes.reduce((a,x)=>a+x,0),up=votes.filter(x=>x>0).length,dn=votes.filter(x=>x<0).length;
  const bias=score>=4?1:score<=-4?-1:0,share=Math.round(Math.max(up,dn)/votes.length*100);
  const closed=isClosed(pair);
  $('aimode').textContent=`${closed?'Market closed: analysis of the last candles. ':''}1 minute chart and levels. Rule-based analysis, not the AI models' vote.`;
  $('aitags').innerHTML=['Support','Resistance','Liquidity sweep','Fair value gap','Bollinger 20','EMA 21/50','RSI 14'].map(n=>`<span>${n}</span>`).join('');
  const kv=(n,v,cls_='')=>`<div class="kv"><span>${n}</span><b class="${cls_}">${v}</b></div>`;
  const box=(title,dir,body)=>`<div class="ab ${dir>0?'up':dir<0?'dn':''}"><h3>${title}</h3>${body}</div>`;
  const zrows=(list,cls_)=>list.map(x=>kv([...x.tfs].join(', ')+`, ${x.n} touches`,`${f(x.bot)} to ${f(x.top)}`,cls_)).join('')||kv('No confirmed zone','--');
  $('aiwhy').innerHTML=
    `<div class="ab ${bias>0?'up':bias<0?'dn':''} abhead"><div class="aring" style="--p:${share};--c:${bias>0?'#0a8f63':bias<0?'#d63b52':'#8ea0c4'}"><b>${share}%</b></div><div><h3 class="${col(bias)}">${bias>0?'BUY bias':bias<0?'SELL bias':'No clear bias'}</h3>${up} checks up, ${dn} down, ${votes.length-up-dn} neutral.<br><span class="mut">The percent is check agreement, not a win rate.</span></div></div>`
    +box('Market trend',tfs.reduce((a,t)=>a+t[1],0),tfs.map(([n,v])=>kv(n,word(v),col(v))).join(''))
    +box('Market structure',structure,kv('Swing highs and lows',structure>0?'Higher highs, higher lows':structure<0?'Lower highs, lower lows':'Mixed or range',col(structure)))
    +box('Liquidity sweep',recentSweep?(recentSweep.buy?1:-1):0,recentSweep?kv(recentSweep.buy?'Sell-side swept (bullish)':'Buy-side swept (bearish)',`${f(recentSweep.v)} at ${hm(recentSweep.time)}`,recentSweep.buy?'up':'dn'):kv('Last 15 candles','No sweep'))
    +box('Support',z.sup.length?1:0,zrows(z.sup,'up'))+box('Resistance',z.res.length?-1:0,zrows(z.res,'dn'))
    +box('RSI 14',r>70?-1:r<30?1:0,kv('Value',Math.round(r))+kv('State',r>70?'Overbought':r<30?'Oversold':'Normal'))
    +box('Bollinger bands',last<b[2]?1:last>b[0]?-1:0,kv('Upper',f(b[0]))+kv('Middle',f(b[1]))+kv('Lower',f(b[2])))
    +box('Momentum and averages',Math.sign(macd.at(-1)-sg.at(-1)),kv('MACD',word(Math.sign(macd.at(-1)-sg.at(-1))),col(macd.at(-1)-sg.at(-1)))+kv('EMA 9 / 21',word(Math.sign(e9.at(-1)-e21.at(-1))),col(e9.at(-1)-e21.at(-1)))+kv('EMA 50 / 200',word(Math.sign(e50.at(-1)-e200.at(-1))),col(e50.at(-1)-e200.at(-1))))
    +box('Candle pattern',patV,kv('Last closed candle',pat,col(patV)))
    +box('Volatility and gaps',0,kv('ATR 14',f(atr))+(gaps.map(g=>kv(g.up?'Bullish fair value gap':'Bearish fair value gap',`${f(g.bot)} to ${f(g.top)}`,g.up?'up':'dn')).join('')||kv('Fair value gap','None open')));
  aiMemo={c,f,last,rsi,bb,e21,e50,z,sw,gaps,atr};
  }
  const {f,last,rsi,bb,e21,e50,z,sw,gaps,atr}=aiMemo;
  // chart
  const d=devicePixelRatio||1;if(el.width!==Math.round(w*d)||el.height!==Math.round(h*d)){el.width=Math.round(w*d);el.height=Math.round(h*d)}
  const g=el.getContext('2d');g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
  aiOff=Math.max(-aiN*.6,Math.min(aiOff,c.length-10));
  const endF=c.length-aiOff,startF=endF-aiN,first=Math.max(0,Math.floor(startF)),end=Math.max(first+2,Math.min(c.length,Math.ceil(endF))),part=c.slice(first,end),R=w-58,Hh=h*.76,step=R/aiN,shift=(first-startF)*step;
  if(tf==='M1'&&liveBar&&part.at(-1).time===liveBar.time)part[part.length-1]=liveBar;
  let hi=Math.max(...part.map(k=>k.high)),lo=Math.min(...part.map(k=>k.low));
  // keep the nearest zone on each side in view
  if(!aiOff)for(const x of[z.sup[0],z.res[0]])if(x&&x.top-last<atr*12&&last-x.bot<atr*12){hi=Math.max(hi,x.top);lo=Math.min(lo,x.bot)}
  const Y=v=>14+(hi-v)/(hi-lo||1)*(Hh-24),X=i=>shift+i*step+step/2,at_=t=>{const i=part.findIndex(k=>k.time>=t);return i<0?R:shift+i*step};
  g.font='10px sans-serif';
  for(const v of levels(lo,hi,Hh/55)){g.fillStyle='#e6ebf4';g.fillRect(0,Y(v),R,1);g.fillStyle='#5f6e8a';g.fillText(f(v),R+4,Y(v)+3)}
  g.save();g.beginPath();g.rect(0,0,R,Hh);g.clip();
  const zone=(x,rgb,name)=>{const l=Math.min(at_(x.time),R*.6),y=Y(x.top),hh=Math.max(4,Y(x.bot)-y);g.fillStyle=`rgba(${rgb},.16)`;g.fillRect(l,y,R-l,hh);g.strokeStyle=`rgba(${rgb},.8)`;g.lineWidth=1;g.strokeRect(l,y,R-l,hh);g.fillStyle=`rgb(${rgb})`;g.font='bold 10px sans-serif';g.fillText(name+' '+[...x.tfs].join('/'),l+4,name==='S'?y+hh-2:y+10)};
  z.sup.forEach(x=>zone(x,'10,143,99','S'));z.res.forEach(x=>zone(x,'214,59,82','R'));
  gaps.forEach(x=>{g.fillStyle=x.up?'#2456e61f':'#d98a3d26';g.fillRect(at_(x.time),Y(x.top),R,Math.max(2,Y(x.bot)-Y(x.top)));g.fillStyle='#5f6e8a';g.fillText('FVG',at_(x.time)+2,Y(x.top)-2)});
  const line=(arr,color,fy)=>{g.strokeStyle=color;g.lineWidth=1.2;g.beginPath();arr.slice(first,end).forEach((v,i)=>g[i?'lineTo':'moveTo'](X(i),fy(v)));g.stroke()};
  [0,1,2].forEach(n=>line(bb.map(x=>x[n]),'#7446e877',Y));line(e21,'#d98a3d',Y);line(e50,'#2456e6',Y);
  part.forEach((k,i)=>candle(g,k.close>=k.open,X(i),Y(k.high),Y(k.low),Y(Math.max(k.open,k.close)),step*.7,Math.max(1,Math.abs(Y(k.open)-Y(k.close)))));
  sw.filter(x=>x.time>=part[0].time&&x.time<=part.at(-1).time).slice(-4).forEach(x=>{
    const a=at_(x.from),t=at_(x.time)+step/2,y=Y(x.v),color=x.buy?'#0a8f63':'#d63b52';
    g.strokeStyle=g.fillStyle=color;g.lineWidth=1.6;g.setLineDash([5,3]);g.beginPath();g.moveTo(a,y);g.lineTo(t,y);g.stroke();g.setLineDash([]);
    g.beginPath();g.arc(t,y,4,0,7);g.stroke();g.font='bold 10px sans-serif';g.fillText('Sweep',Math.max(0,t-18),y+(x.buy?15:-8))});
  if(zoned(current)&&!current.bin){const zone=(v,col)=>{g.fillStyle=col;g.fillRect(0,Math.min(Y(current.entry),Y(v)),R,Math.abs(Y(v)-Y(current.entry)))};zone(current.goal??current.tp[0],'#0a8f631c');zone(current.sl,'#d63b5220')}
  if(zoned(current)&&!current.bin)[[current.entry,'#2456e6'],[current.sl,'#d63b52'],[current.goal??current.tp[0],'#0a8f63']].forEach(([v,color])=>{g.fillStyle=color;for(let x=0;x<R;x+=9)g.fillRect(x,Y(v),5,1)});
  const last_=part.at(-1).time;
  if(focus&&focus!==aiJump){const i=c.findIndex(k=>k.time>=focus);if(i>=0){aiJump=focus;aiN=60;aiOff=c.length-i-30;requestAnimationFrame(aiPaint)}}
  binMarks(g,(shown.sig||[]).filter(s=>s.bin),part,t=>part.some(q=>q.time===t)?at_(t)+step/2:null,Y,Hh,R,TF[tf]*60);
  (shown.sig||[]).forEach(s=>{if(s.bin||s.time<part[0].time||s.time>last_+180)return;
    const x=at_(s.time)+step/2,i=part.findIndex(k=>k.time>=s.time),k=part[i],up=s.side==='BUY';
    const tag=(px,py,t,col)=>{g.font='bold 12px sans-serif';const tw=g.measureText(t).width+10,l=Math.max(0,Math.min(px-tw/2,R-tw));g.fillStyle=col;g.fillRect(l,py-10,tw,20);g.fillStyle='#fff';g.fillText(t,l+5,py+4)};
    const done=(s.result==='TP1'||s.result==='SL')&&focus===s.time,col=done?(s.result==='TP1'?'#0a8f63':'#d63b52'):'#2456e6';
    g.strokeStyle=col;g.lineWidth=1;g.setLineDash([3,3]);g.beginPath();g.moveTo(x,0);g.lineTo(x,Hh);g.stroke();g.setLineDash([]);
    const y=k?(up?Y(k.low)+14:Y(k.high)-14):Hh/2;
    tag(x,y,(up?'▲ ':'▼ ')+SD(s.side)+' · NEXT CANDLE ENTRY',col);
    if(done){const ex=s.bin?s.time:s.exitTime,j=part.findIndex(q=>q.time>=ex);
      if(j>=0)tag(at_(ex)+step/2,up?Y(part[j].high)-10:Y(part[j].low)+10,s.result==='TP1'?'✓ PROFIT':'✗ LOSS',col)}});
  g.restore();
  const Z=v=>h-16-v/100*(h-Hh-32);
  g.font='10px sans-serif';[30,70].forEach(v=>{g.fillStyle='#d5ddef';g.fillRect(0,Z(v),R,1);g.fillStyle='#5f6e8a';g.fillText(v,R+4,Z(v)+3)});
  line(rsi,'#2456e6',Z);g.fillStyle='#5f6e8a';g.fillText('RSI 14',4,Hh+10);g.fillText(hm(part[0].time),0,h-3);g.fillText(hm(part.at(-1).time),R-28,h-3);
}
const paintAi=paint;paint=function(){paintAi();if(!tweening)aiPaint()};
const ap=new Map(),ae=$('aic');
ae.onpointerdown=e=>{ap.set(e.pointerId,e.clientX);try{ae.setPointerCapture(e.pointerId)}catch(_){}};
ae.onpointerup=ae.onpointercancel=e=>ap.delete(e.pointerId);
function aiZoom(f,cx){const x=(cx-ae.getBoundingClientRect().left)/(ae.clientWidth-58),len=ai1.length,idx=len-aiOff-aiN*(1-x);aiN=Math.max(15,Math.min(300,aiN*f));aiOff=len-idx-aiN*(1-x);aiPaint()}
ae.onpointermove=e=>{if(!ap.has(e.pointerId))return;const old=[...ap.values()],prev=ap.get(e.pointerId);ap.set(e.pointerId,e.clientX);
  if(ap.size===2){const n=[...ap.values()],a=Math.abs(old[0]-old[1]),b=Math.abs(n[0]-n[1]);aiOff+=((n[0]+n[1])-(old[0]+old[1]))/2/((ae.clientWidth-58)/aiN);if(a>20&&b>20)aiZoom(a/b,(n[0]+n[1])/2);else aiPaint()}
  else{aiOff+=(e.clientX-prev)/((ae.clientWidth-58)/aiN);aiPaint()}};
ae.onwheel=e=>{e.preventDefault();aiZoom(e.deltaY>0?1.15:.87,e.clientX)};
ae.ondblclick=()=>{aiN=60;aiOff=0;aiPaint()};
$('aifull').onclick=()=>{const on=$('aiwrap').classList.toggle('max');$('aifull').textContent=on?'Close':'Full screen';aiPaint()};
addEventListener('hashchange',()=>{[['aiwrap','aifull'],['wrap','full']].forEach(([a,b])=>{$(a).classList.remove('max');$(b).textContent='Full screen'})});
;
const baseTrade=openTrade;
openTrade=function(n,t,f){baseTrade(n,t,f);setTimeout(()=>$('wrap').scrollIntoView({behavior:still?'auto':'smooth'}),300)};
;
function toggleSound(){
  setPref('sound',!prefs.sound);$('sheet').close();$('snd').textContent=prefs.sound?'Alert sound on':'Alert sound off';
}
const basePulse=alertPulse;
alertPulse=function(text){
  basePulse(text);
  const e=$('edge');e.classList.remove('go');void e.offsetWidth;e.classList.add('go');
  if(prefs.sound)navigator.vibrate?.([60,40,60]);
};
// A market that is losing opens on its latest loss
function openMarket(p){
  const l=losses().filter(r=>r.pair===p).at(-1),net=summary((window.lastBook?.[p]||[]).map(x=>[x,p,x.entry])).pips;
  if(l&&net<0)return openLoss(p,l.time);
  pair=p;focus=null;go('chart');
}
const baseHero=hero;
hero=function(rows){
  baseHero(rows);
  const open=rows.filter(r=>r[0].result==='Running').sort((a,b)=>b[0].time-a[0].time);
  window.runCount=open.length;
  $('board').innerHTML=`<div class="ph"><h2>Running trades (${open.length})</h2><button id="snd" onclick="toggleSound()">${prefs.sound?'Alert sound on':'Alert sound off'}</button></div>`+(open.slice(0,5).map(([x,p,px])=>{
    const k=Math.max(0,Math.min(100,(px-x.sl)/(x.tp[0]-x.sl)*100)),m=pl(x,p,px).pips,f=v=>Number(v).toFixed(DP(v));
    if(x.bin)return`<button class="trade" onclick="tradeInfo('${p}',${Number(x.time)},'${x.tf||'M1'}')"><span class="top"><b><span class="${cls(x.side)}">${SD(x.side)}</span> ${p}</b><b>${x.tf} running</b></span><span class="foot"><span>${level(x)}</span><span>Tap to see AI votes ›</span></span></button>`;
    return`<button class="trade" onclick="openTrade('${p}',${Number(x.time)},'${x.tf||'M1'}')"><small class="mut">${x.sl} → ${x.tp[0]}</small><span class="top"><b><span class="${cls(x.side)}">${side(x)}</span> ${p}</b><b class="${m>=0?'up':'dn'}">${cash(m)} open</b></span><span class="track"><i style="left:${k}%"></i></span><span class="foot"><span>SL ${f(x.sl)}</span><span>Entry ${f(x.entry)}</span><span>1:1 ${f(oneR(x))}</span><span>1:3 ${f(x.tp[0])}</span></span>${chips(x)}</button>`}).join('')||'<p class="mut">No running trades. New signals appear here.</p>')+(open.length>5?'<p class="mut">Latest 5 shown. See History for all.</p>':'');
  const net=PAIRS.map(p=>{const m=summary(rows.filter(r=>r[1]===p));return{p,v:m.pips,n:m.n}}).filter(a=>a.n).sort((a,b)=>b.v-a.v),max=Math.max(1,...net.map(a=>Math.abs(a.v)));
  $('rank').innerHTML=`<div class="ph"><h2>Market ranking, 24h</h2></div><p class="mut">Net result including running trades. Past results do not predict future results.</p>`+net.map(a=>`<button class="rk ${a.v>=0?'up':'dn'}" onclick="openMarket('${a.p}')"><b>${a.p}</b><span><i style="width:${Math.abs(a.v)/max*100}%"></i></span><em>${cash(a.v)}</em></button>`).join('');
};
load();
;
const THEMES={Cobalt:['#2456e6','#1d3fa8','#eef1f7'],Violet:['#6d3fe0','#4a249f','#f2eff9'],Emerald:['#07805f','#055a45','#ecf4f1'],Ocean:['#0877a8','#05506f','#eaf3f7'],Rose:['#c72c63','#8b1b44','#f8eef2'],Sunset:['#d9571b','#9c3b0d','#f8f0eb'],Gold:['#96700c','#685006','#f6f2e7'],Graphite:['#3b475c','#1f2838','#edeff2'],Indigo:['#4338ca','#2c2487','#eeeefa']};
const UP=[['Green','#0b9b6b'],['Teal','#26a69a'],['Blue','#2962ff'],['White','#ffffff'],['Purple','#7c4dff']],DOWN=[['Red','#e0455a'],['Black','#1f2430'],['Orange','#f57c00'],['Pink','#d81b60'],['Deep purple','#6a1b9a']];
function theme(){
  const t=THEMES[prefs.theme]||THEMES.Cobalt,a=prefs.custom||t[0],st=document.body.style;
  prefs.a1=a;prefs.a2=prefs.custom||t[1];
  st.setProperty('--blue',a);st.setProperty('--blue2',prefs.a2);st.setProperty('--card','color-mix(in srgb,'+a+' 2%,#fff)');st.background=t[2];
}
function pick(k,v){prefs[k]=v;if(k==='theme')prefs.custom='';theme();store();paint();settings()}
const OUT_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/></svg>';
function askLogout(){
  $('info').innerHTML=`<div class="ask"><i>${OUT_ICON}</i><h2>Log out of Nexora?</h2><p class="mut">Only this phone is signed out. You can sign in again with the password.</p><p class="dn" id="outmsg" role="alert"></p><div class="two"><button type="button" onclick="settings()">Stay</button><button type="button" id="yesout" onclick="logout()">Log out</button></div></div>`;
}
async function logout(){
  $('yesout').disabled=true;
  try{await fetch('/logout',{redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(8000)})}
  catch(e){$('yesout').disabled=false;$('outmsg').textContent='Connection problem. Try again.';return}
  try{sessionStorage.setItem('nexora-out','1')}catch(e){}
  $('sheet').close();
  document.body.insertAdjacentHTML('beforeend','<div id="bye" role="status"><i>✓</i><h2>Logged out</h2><p class="mut">See you soon.</p></div>');
  setTimeout(()=>location.replace('/'),1300);
}
settings=function(){
  const sw=(k,list,def)=>`<div class="sw">${list.map(([n,c])=>`<button aria-label="${n}" title="${n}" class="${(prefs[k]||def)===c?'sel':''}" style="background:${c}" onclick="pick('${k}','${c}')"></button>`).join('')}</div>`;
  $('info').innerHTML=`<h2>Settings</h2><p class="mut">Theme</p><div class="themes">${Object.entries(THEMES).map(([n,t])=>`<button class="${!prefs.custom&&(prefs.theme||'Cobalt')===n?'on':''}" onclick="pick('theme','${n}')"><i style="background:linear-gradient(135deg,${t[0]},${t[1]})"></i>${n}</button>`).join('')}</div><p class="mut">Your own accent colour <input type="color" value="${prefs.custom||'#2456e6'}" onchange="pick('custom',this.value)"></p><p class="mut">Rising candle</p>${sw('cu',UP,'#0b9b6b')}<p class="mut">Falling candle</p>${sw('cd',DOWN,'#e0455a')}<p class="mut">Signal alert sound</p><div class="ctl">${[false,true].map(v=>`<button class="${prefs.sound===v?'on':''}" onclick="prefs.sound=${v};store();settings()">${v?'On':'Off'}</button>`).join('')}</div>`;
  $('info').insertAdjacentHTML('beforeend',`<div class="acct"><h2>Account</h2><p class="mut">Signed in on this phone. Your theme, favourites and market ON/OFF stay on this phone.</p><button id="logout" type="button" onclick="askLogout()">${OUT_ICON}Log out</button></div>`);
  if(!$('sheet').open)$('sheet').showModal();
};
theme();
;
$('history').insertAdjacentHTML('afterbegin','<div class="card" id="perf"></div>');
$('hlist').insertAdjacentHTML('beforebegin','<button id="hpair" hidden onclick="histPair=\'\';load()"></button>');
$('pname').insertAdjacentHTML('beforebegin','<div class="pnav"><button onclick="step(-1)">Previous pair</button><button onclick="step(1)">Next pair</button></div>');
$('wrap').insertAdjacentHTML('afterend','<div class="card" id="alerts"></div>');
$('list').insertAdjacentHTML('beforebegin','<select id="sort" aria-label="Sort markets"><option value="">Default order</option><option value="pips">Best net result</option><option value="n">Most signals</option><option value="run">Running trades first</option></select>');
function step(d){pair=PAIRS[(PAIRS.indexOf(pair)+d+PAIRS.length)%PAIRS.length];focus=null;load();drawAlerts()}
const origList27=list;
list=function(rows=[]){
  origList27(rows);const k=$('sort').value;if(!k)return;
  [...$('list').children].map(e=>[e,summary(rows.filter(r=>r[1]===e.querySelector('b').textContent))[k]]).sort((a,b)=>b[1]-a[1]).forEach(([e])=>$('list').append(e));
};
$('sort').onchange=load;
const origHero27=hero;
hero=function(rows){
  origHero27(rows);
  const v=rows.filter(r=>r[0].result==='TP1'||r[0].result==='SL').sort((a,b)=>(a[0].exitTime||a[0].time)-(b[0].exitTime||b[0].time)).map(r=>pl(...r).pips);
  let sum=0,peak=0,dd=0,streak=0,worst=0,won=0,lost=0,wins=0;
  const eq=[0,...v.map(m=>{sum+=m;peak=Math.max(peak,sum);dd=Math.max(dd,peak-sum);if(m>0){won+=m;wins++;streak=0}else{lost-=m;worst=Math.max(worst,++streak)}return sum})];
  const lo=Math.min(...eq),hi=Math.max(...eq),pts=eq.map((y,i)=>(i/Math.max(1,eq.length-1)*300).toFixed(1)+','+(104-(y-lo)/(hi-lo||1)*96).toFixed(1)).join(' ');
  $('perf').onclick=()=>openHistory('all');$('perf').style.cursor='pointer';$('perf').innerHTML=`<h2>Performance, 24h</h2>`+(v.length?`<svg id="eq" class="${sum>=0?'up':'dn'}" viewBox="0 0 300 110" preserveAspectRatio="none"><polyline points="${pts}"/></svg><div class="kp"><div><b>${Math.round(wins/v.length*100)}%</b>Win rate of ${v.length} closed</div><div><b>${lost?(won/lost).toFixed(2):'--'}</b>Profit factor</div><div><b>${cash(-dd)}</b>Largest drawdown</div><div><b>${worst}</b>Longest losing run</div></div><p class="mut">${BIN?'Each win counts +0.8 stake, each loss -1.':'Forex includes a typical spread; slippage not included.'} Past results do not predict future results.</p>`:'<p class="mut">No closed signals yet.</p>');
};
prefs.alerts=prefs.alerts||[];
const lastPrice=p=>closes(p).at(-1);
function drawAlerts(){
  const mine=prefs.alerts.filter(a=>a.p===pair);
  $('alerts').innerHTML=`<h2>Price alerts for ${pair}</h2><div class="al"><input id="alv" inputmode="decimal" placeholder="Price, now ${quote(pair)}"><button class="on" onclick="addAlert()">Set alert</button></div>`+mine.map(a=>`<div class="row"><span>${a.up?'Rises to':'Falls to'} <b>${a.v.toFixed(DP(a.v))}</b></span><button onclick="dropAlert(${prefs.alerts.indexOf(a)})">Remove</button></div>`).join('')+'<p class="mut">Alerts work while the app is open.</p>';
}
function addAlert(){
  const v=Number($('alv').value),now=lastPrice(pair);
  if(!(v>0)||now===undefined)return alertPulse(now===undefined?'No price yet for this pair':'Enter a valid price');
  prefs.alerts.push({p:pair,v,up:v>now});store();drawAlerts();paint();
}
function dropAlert(i){prefs.alerts.splice(i,1);store();drawAlerts();paint()}
const origPaint27=paint;
paint=function(){
  origPaint27();if(!scale)return;
  const g=$('chart').getContext('2d'),{hi,lo,B,R}=scale;
  prefs.alerts.filter(a=>a.p===pair).forEach(a=>{const y=24+(hi-a.v)/(hi-lo||1)*(B-48);if(y<0||y>B)return;g.fillStyle='#d98a0b';for(let x=0;x<R;x+=9)g.fillRect(x,y,5,1.5);g.font='bold 10px sans-serif';g.fillText('Alert '+a.v.toFixed(DP(a.v)),4,y-4)});
};
setInterval(()=>{
  const hit=prefs.alerts.find(a=>{const n=lastPrice(a.p);return n!==undefined&&(a.up?n>=a.v:n<=a.v)});
  if(!hit)return;
  prefs.alerts.splice(prefs.alerts.indexOf(hit),1);store();drawAlerts();
  alertPulse(`Price alert: ${hit.p} reached ${hit.v}`);
},2000);
addEventListener('hashchange',drawAlerts);
drawAlerts();load();
;
(()=>{
// Your own profile photo, kept on this device only
const original=$('me').firstElementChild.src,baseProfile=profile;
const saved=()=>{try{return localStorage.getItem('nexora-photo')||''}catch(e){return''}};
const avatar=()=>{$('me').firstElementChild.src=saved()||original};
profile=function(){
  baseProfile();
  $('info').insertAdjacentHTML('beforeend','<label class="pick">Upload your photo<input id="ph" type="file" accept="image/*" hidden></label><p id="authmsg" role="alert"></p>');
  $('ph').onchange=upload;
};
async function upload(e){
  const f=e.target.files[0];if(!f)return;
  try{
    const img=new Image(),url=URL.createObjectURL(f);img.src=url;await img.decode();
    const c=document.createElement('canvas'),q=Math.min(img.width,img.height);c.width=c.height=320;
    c.getContext('2d').drawImage(img,(img.width-q)/2,(img.height-q)/2,q,q,0,0,320,320);URL.revokeObjectURL(url);
    localStorage.setItem('nexora-photo',c.toDataURL('image/jpeg',.85));avatar();profile();
  }catch(err){$('authmsg').textContent='Could not save this photo. Try another one.'}
}
avatar();
})();
;
// Launch animation: ten points spiral into the Nexora core, then a light burst
(()=>{const sp=document.getElementById('splash');if(!sp||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
const c=document.createElement('canvas');sp.prepend(c);const g=c.getContext('2d'),d=Math.min(2,devicePixelRatio||1),w=innerWidth,h=innerHeight;c.width=w*d;c.height=h*d;g.scale(d,d);
let t0;const frame=ms=>{t0??=ms;const t=(ms-t0)/1000,x=w/2,y=h/2,R=Math.min(w,h)*.46;g.clearRect(0,0,w,h);
const u=Math.min(1,t/1.3),e=1-(1-u)**3;
for(let i=0;i<10;i++){const a=i*Math.PI/5+e*2.6,r=R*(1.5-e*.7),px=x+r*Math.cos(a),py=y+r*Math.sin(a);
g.strokeStyle=`rgba(36,86,230,${.5*e})`;g.lineWidth=1.4;g.beginPath();g.moveTo(x,y);for(let n=1;n<8;n++){const k=n/8,j=Math.sin(t*30+n*3+i)*5;g.lineTo(x+(px-x)*k+j,y+(py-y)*k-j)}g.lineTo(px,py);g.stroke();
g.fillStyle='#2456e633';g.beginPath();g.arc(px,py,14,0,7);g.fill();g.fillStyle='#2456e6';g.beginPath();g.arc(px,py,6,0,7);g.fill()}
for(let n=0;n<3;n++){const v=(t-1.2-n*.18)/.9;if(v>0&&v<1){g.strokeStyle=`rgba(90,70,235,${1-v})`;g.lineWidth=6*(1-v)+1;g.beginPath();g.arc(x,y,60+v*Math.max(w,h)*.6,0,7);g.stroke()}}
if(t<3)requestAnimationFrame(frame);else sp.remove()};requestAnimationFrame(frame)})();

const K=[];for(let i=0,p=40;i<34;i++){const o=p;p+=Math.sin(i*1.7)*5+(i<20?-.9:2.1);K.push([o,p,Math.max(o,p)+3+i%3,Math.min(o,p)-3-i%4])}
function story(ms){
  if(!$('story'))return;
  if(!still)requestAnimationFrame(story);
  const el=$('story'),w=el.clientWidth,h=el.clientHeight;if(!w){if(still)setTimeout(()=>story(0),500);return}
  const d=devicePixelRatio||1;if(el.width!==Math.round(w*d)){el.width=w*d;el.height=h*d}
  const g=el.getContext('2d'),t=still?8:(ms/1000)%10,step=t<4?0:t<6?1:2;g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);
  [...document.querySelectorAll('.steps span')].forEach((e,i)=>e.classList.toggle('on',i===step));
  const R=w-70,bw=R/42,lo=Math.min(...K.map(k=>k[3]))-14,hi=Math.max(...K.map(k=>k[2]))+4,Y=v=>h-6-(v-lo)/(hi-lo)*(h-34);
  g.fillStyle='#eef2f9';for(let i=1;i<5;i++)g.fillRect(0,h*i/5,w,1);
  const shown=Math.min(K.length,t/3.6*K.length);
  K.slice(0,Math.ceil(shown)).forEach(([o,c,a,b],i)=>{g.fillStyle=c>=o?'#0a8f63':'#d63b52';const x=i*bw+4;g.fillRect(x+bw*.45,Y(a),1,Y(b)-Y(a));g.fillRect(x+1,Y(Math.max(o,c)),bw-2,Math.max(2,Math.abs(Y(o)-Y(c))))});
  const pill=(x,y,text,col)=>{g.font='800 11px Manrope,sans-serif';const tw=g.measureText(text).width+16;g.fillStyle=col;g.beginPath();g.rect(Math.min(x,w-tw),y-10,tw,20);g.fill();g.fillStyle='#fff';g.fillText(text,Math.min(x,w-tw)+8,y+4)};
  if(t<4){const x=shown*bw+4,f=g.createLinearGradient(x-40,0,x,0);f.addColorStop(0,'#2456e600');f.addColorStop(1,'#2456e644');g.fillStyle=f;g.fillRect(x-40,0,40,h);g.fillStyle='#2456e6';g.fillRect(x,0,2,h);pill(4,12,'Scanning 1 minute candles','#2456e6')}
  else if(t<6){for(let i=0;i<10;i++){const on=(t-4)/1.6*10>i;g.fillStyle=on?'#2456e6':'#cfd8ec';g.beginPath();g.arc(w/2-108+i*24,40,on?9:7,0,7);g.fill()}pill(4,12,'AI models checking','#7446e8')}
  else{const u=Math.min(1,(t-6)/1.2),last=K[K.length-1][1],e=Y(last),risk=(hi-lo)*.09,x=K.length*bw+4;
    const sl=Y(last-risk),tp=e+(Y(last+risk*3)-e)*u;
    g.fillStyle='#0a8f6326';g.fillRect(x-30,tp,w,e-tp);g.fillStyle='#d63b5226';g.fillRect(x-30,e,w,(sl-e)*u);
    g.fillStyle='#2456e6';g.fillRect(x-30,e,w,1.5);
    pill(R+2,e,'Entry','#2456e6');if(u>.9){pill(R+2,Math.max(32,tp),'Target','#0a8f63');pill(R+2,sl+4,'Stop','#d63b52')}
    pill(x-bw*8,e-2,'BUY signal','#0a8f63');pill(4,12,'Example signal','#0e1b33')}
}
requestAnimationFrame(story);

function backers(x){return votes(x).filter(v=>v.vote===x.side).map(v=>v.name).join(', ')}
function boxes(x){
  const head=x.bin?`<p><b>${SD(x.side)} for one ${x.tf} candle</b></p>`:`<p><b>Entry ${x.entry} · Stop ${x.sl} · 1:1 ${oneR(x)} · 1:3 ${x.goal??x.tp[0]}</b></p>`;
  return head+chips(x,true)+(votes(x).length?'<p class="mut">Confidence is the AI\'s own claim. Accuracy is how often its agreeing votes won in the last 24 hours.</p>':'');
}

// Fast price feed: the newest candle glides to each new price
let tickBusy=false,goal=null,gliding=0,glidedAt=0;
function glide(now){
  gliding=0;const c=shown.c,k=c.at(-1);if(!goal||!k||k.time!==goal.time)return;
  const u=1-Math.exp(-Math.max(0,now-glidedAt)/90);glidedAt=now;
  k.close+=(goal.close-k.close)*u;
  const done=Math.abs(goal.close-k.close)<=Math.abs(goal.close)*2e-7;
  if(done)k.close=goal.close;
  k.high=Math.max(goal.high,k.close);k.low=Math.min(goal.low,k.close);
  tweening=true;paint();tweening=false;
  if(done){liveBox();showQuote(pair)}else gliding=requestAnimationFrame(glide);
}
function aim(bar){
  goal={...bar};
  if(!gliding){glidedAt=performance.now();gliding=requestAnimationFrame(glide)}
}
// A full refresh must not make the live candle jump or move a scrolled chart
const drawNow=draw;
draw=function(candles,sig,x){
  const old=shown.c.at(-1),same=view.key===pair+tf&&old&&candles.length;
  let next=null;
  if(same){
    const i=candles.findIndex(k=>k.time===old.time);
    if(i>=0&&view.off>.5)view.off+=candles.length-1-i;
    const k=candles.at(-1);
    if(k.time===old.time){next={...k};candles[candles.length-1]={...k,close:old.close,high:Math.max(k.high,old.close),low:Math.min(k.low,old.close)}}
  }
  drawNow(candles,sig,x);
  if(next)aim(next);
};
async function fastTick(){
  if(tickBusy||!live||document.hidden||document.body.dataset.page!=='chart'||isClosed(pair))return;
  tickBusy=true;const p=pair,t=tf;
  try{
    const bars=await get(`/tick?pair=${p}&tf=${t}`),c=shown.c;
    if(p===pair&&t===tf&&view.key===p+t&&c.length&&bars.length){
      const b=bars.at(-1);
      if(b.time>c.at(-1).time){
        if(bars.length>1&&bars[0].time===c.at(-1).time)c[c.length-1]=bars[0];
        c.push({time:b.time,open:b.open,high:b.open,low:b.open,close:b.open});
        if(view.off>.5)view.off++;
      }
      if(b.time===c.at(-1).time){mini[p]?.splice(-1,1,b.close);seen[p]=Math.max(seen[p]||0,b.time);aim(b)}
    }
  }catch(e){}
  tickBusy=false;
}
setInterval(fastTick,200);
// Round price steps (1, 2, 2.5, 5) and round clock times
function levels(lo,hi,count){
  const raw=(hi-lo)/Math.max(2,count);if(!(raw>0))return[];
  const m=10**Math.floor(Math.log10(raw)),st=m*[1,2,2.5,5,10].find(x=>x*m>=raw),out=[];
  for(let n=Math.ceil(lo/st);n*st<=hi;n++)out.push(n*st);
  return out;
}
function timeMarks(part,minutes,step){
  const need=minutes*70/step,iv=([1,2,5,10,15,30,60,120,240,480,720,1440,2880,10080,43200].find(v=>v>=need)||43200)*60,tz=new Date().getTimezoneOffset()*60;
  return part.map((k,i)=>(k.time-tz)%iv===0?i:-1).filter(i=>i>=0);
}

['visibilitychange','online','pageshow'].forEach(n=>(n==='visibilitychange'?document:window).addEventListener(n,()=>{if(document.hidden)return;lastOk=Date.now();checkStatus().then(load)}));

// Every AI's vote, shown straight under the AI chart: running, profit and loss signals
let avTab='',avOpen='',avList=[],avFocus=null,avKey='';
function aiVotes(list){
  if(list)avList=list;
  const sets={run:avList.filter(x=>x.result==='Running'),win:avList.filter(x=>x.result==='TP1'),loss:avList.filter(x=>x.result==='SL')};
  const key=pair+BIN+(BIN?tf:'');if(key!==avKey){avKey=key;avTab='';avOpen=''}
  const picked=focus?avList.find(x=>x.time===focus):null;
  if(focus!==avFocus){avFocus=focus;avTab=''}
  const of=x=>x.result==='Running'?'run':x.result==='TP1'?'win':x.result==='SL'?'loss':'closed';
  sets.closed=avList.filter(x=>!['Running','TP1','SL'].includes(x.result));
  const tab=avTab||(picked?of(picked):sets.run.length?'run':(sets.win.at(-1)?.time||0)>(sets.loss.at(-1)?.time||0)?'win':sets.loss.length?'loss':'run');
  const x=picked&&of(picked)===tab?picked:sets[tab].at(-1);
  const tabs=`<div class="avt">${[['run','Running'],['win','Profit'],['loss','Loss'],...(sets.closed.length?[['closed','No result']]:[])].map(([k,n])=>`<button data-t="${k}" class="${k===tab?'on':''}">${n} (${sets[k].length})</button>`).join('')}</div>`;
  let body='<p class="mut">No signal here in the last 24 hours.</p>';
  if(x){
    const hold=v=>v.vote==='WAIT'||v.vote==='SKIP',rank=v=>!v.vote?3:v.vote===x.side?0:hold(v)?2:1;
    const names=[...new Set([...AI.map(a=>a.name),...votes(x).map(v=>v.name)])];
    const all=names.map(n=>votes(x).find(v=>v.name===n)||{name:n}).sort((a,b)=>rank(a)-rank(b)||conf(b)-conf(a));
    body=`<p><b>${esc(SD(x.side))} signal · ${new Date(x.time*1000).toLocaleTimeString('en-GB').slice(0,5)} · ${votes(x).length?tally(x):'No AI vote'}</b></p><p>${level(x)}</p><div class="avg">${all.map(v=>{
      const r=record(v.name),why=(v.reasons||[v.reason]).filter(Boolean).join(' · ');
      return`<button data-ai="${esc(v.name)}" class="av r${rank(v)}${avOpen===v.name?' open':''}"><b>${esc(v.name)}</b><strong>${v.vote?esc(hold(v)?'HOLD':SD(v.vote)):'No vote'}</strong>${v.vote&&!hold(v)?`<span>Confidence ${conf(v)}%</span>`:''}<span>Accuracy ${r.n?`${Math.round(r.won/r.n*100)}% (${r.won}/${r.n})`:'--'}${v.sec?` · ${Number(v.sec)}s`:''}</span><em>${esc(why||(v.vote?'No reason sent':'Did not answer'))}</em></button>`}).join('')}</div><p class="mut">Tap a box to read the full reason. Accuracy: last 24 hours.</p>`;
  }
  put('aivotes',tabs+body);
}
$('aivotes').onclick=e=>{const t=e.target.closest('[data-t]'),a=e.target.closest('[data-ai]');if(t)avTab=t.dataset.t;else if(a)avOpen=avOpen===a.dataset.ai?'':a.dataset.ai;else return;aiVotes()};

// Binary only: choose which timeframes give signals
addEventListener('DOMContentLoaded',()=>setTimeout(async()=>{
  const at=document.querySelector('#home .picker');if(!at)return;
  document.head.insertAdjacentHTML('beforeend','<style>#tfpick{display:none}body.bin #tfpick{display:block}#tfpick div{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0}#tfpick button{padding:11px;border-radius:12px;font:inherit;font-weight:800}#tfsave{width:100%}#done{position:fixed;inset:0;z-index:3000;background:#070b1fe6;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;text-align:center;padding:20px}#done i{width:120px;height:120px;border-radius:50%;background:linear-gradient(135deg,#19e6a0,#4b6bff);display:flex;align-items:center;justify-content:center;font:900 60px system-ui;animation:dpop .6s cubic-bezier(.2,1.7,.4,1);box-shadow:0 0 0 0 #19e6a088}#done i{animation:dpop .6s cubic-bezier(.2,1.7,.4,1),dring 1s .4s ease-out 2}@keyframes dpop{from{transform:scale(0) rotate(-90deg)}}@keyframes dring{from{box-shadow:0 0 0 0 #19e6a0aa}to{box-shadow:0 0 0 40px #19e6a000}}</style>');
  at.insertAdjacentHTML('afterend',`<div class="card" id="tfpick"><h2 id="tfhead"></h2><p class="mut">Tap one or more candle times, then press Save.</p><div>${Object.keys(BTF).map(t=>`<button type="button" data-t="${t}" aria-pressed="false"><b>${t.slice(1)}</b><small>${t[0]==='H'?'hour':'min'}</small></button>`).join('')}</div><button type="button" class="on" id="tfsave" disabled>Save time</button></div>`);
  const box=document.getElementById('tfpick'),save=document.getElementById('tfsave'),all=[...box.querySelectorAll('[data-t]')];
  const show=(b,v)=>{b.classList.toggle('on',v);b.setAttribute('aria-pressed',v)};
  all.forEach(b=>b.onclick=()=>{show(b,!b.classList.contains('on'));b.classList.remove('pop');void b.offsetWidth;b.classList.add('pop')});
  save.onclick=async()=>{
    const on=all.filter(b=>b.classList.contains('on')).map(b=>b.dataset.t);
    let ok=false;try{ok=(await fetch('/timeframes',{method:'POST',body:JSON.stringify({on,engine:ENG})})).ok}catch(e){}
    const el=document.createElement('div');el.id='done';el.setAttribute('role','status');
    el.innerHTML=ok?`<i>✓</i><h2>Saved</h2><p>${on.length?(ENG==='pro'?'Code only':'Code + AI')+' signals on: '+on.join(', '):'These Binary signals are off'}</p>`:'<h2>Not saved</h2><p>Check your connection and press Save again.</p>';
    el.onclick=()=>el.remove();document.body.append(el);setTimeout(()=>el.remove(),2500);
  };
  const load=async()=>{try{const d=await (await fetch('/binary')).json();document.getElementById('tfhead').textContent='Binary '+(ENG==='pro'?'Code only':'Code + AI')+' candle time';all.forEach(b=>show(b,d.on[ENG].includes(b.dataset.t)));save.disabled=false}catch(e){setTimeout(load,3000)}};
  load();addEventListener('nx-pick',()=>{save.disabled=true;load()});
},50));

// A tapped trade shows what every AI did; the chart is one more tap away
function tradeInfo(name,time,frame){
  const x=(window.lastBook?.[name]||[]).find(t=>Number(t.time)===time);
  if(!x)return openTrade(name,time,frame);
  if(x.result==='SL')return openLoss(name,time);
  $('info').innerHTML=`<h2>${esc(name)} · <span class="${cls(x.side)}">${esc(SD(x.side))}</span> · ${hm(x.time)}</h2><p><b>${esc(label(x.result))}</b></p>${chips(x,true)}<p class="mut">${esc((x.why||[]).join(' · '))}</p><button style="width:100%" onclick="$('sheet').close();openTrade('${name}',${time},'${frame}')">Open chart</button>`;
  if(!$('sheet').open)$('sheet').showModal();
}
// AI Zone: the middle button, and an in-app alert the moment a Super setup arrives
document.head.insertAdjacentHTML('beforeend','<style>#zonebtn{display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px;margin:0 0 14px;padding:20px;border:0;border-radius:20px;background:linear-gradient(120deg,#0f1640,#3b2bb0);color:#fff;font:inherit;text-align:left;box-shadow:0 12px 28px #2c248755}#zonebtn b{display:block;font-size:20px}#zonebtn small{opacity:.8}#zonebtn i{font-style:normal;font-size:26px}#zonebtn.hot{animation:zhot .9s ease-in-out infinite alternate}@keyframes zhot{to{box-shadow:0 0 0 5px #ffc857,0 12px 28px #2c248755}}#zalert{position:fixed;left:12px;right:12px;top:12px;z-index:3000;padding:14px 16px;border:2px solid #ffc857;border-radius:16px;background:#0f1640;color:#fff;font:inherit;text-align:left}#zalert b{display:block}</style>');
$('core').insertAdjacentHTML('afterend','<button id="zonebtn"><span><b>AI Zone</b><small id="zsub">Signals of the last 24 hours and live AI votes</small></span><i>›</i></button>');
$('zonebtn').onclick=openRoom;
let zoneSeen=null,zoneBusy=false;
async function watchZone(){
  if(zoneBusy)return;zoneBusy=true;
  try{
    const d=await get('/zone?recent=1');
    d.items=d.items.filter(z=>!hiddenHere(z.pair,z.made));
    const busy=d.items.filter(z=>z.status==='checking');
    $('zonebtn').classList.toggle('hot',busy.length>0);
    $('zsub').textContent=busy.length?'AI is checking '+busy.map(z=>z.pair).join(', ')+' now':'Signals of the last 24 hours and live AI votes';
    const fresh=zoneSeen?d.items.filter(z=>!zoneSeen.has(z.id)&&d.now-z.made<40):[];
    zoneSeen=new Set([...(zoneSeen||[]),...d.items.map(z=>z.id)]);
    if(fresh.length){
      const title='Signal found',body=fresh.map(z=>`${z.pair} ${z.side}, AI is voting`).join(' · ');
      if(!document.getElementById('roomframe')){
        document.getElementById('zalert')?.remove();
        const el=document.createElement('button');el.id='zalert';el.innerHTML=`<b>${esc(title)}</b>${esc(body)} · Tap to open`;
        el.onclick=()=>{el.remove();openRoom()};document.body.append(el);setTimeout(()=>el.remove(),12000);
      }
      if(prefs.sound){navigator.vibrate?.([80,50,80]);
        try{audio=audio||new AudioContext();audio.resume();const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime;o.frequency.value=988;g.gain.setValueAtTime(.15,t);g.gain.exponentialRampToValueAtTime(.001,t+.4);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+.4)}catch(e){}}
    }
  }catch(e){}
  zoneBusy=false;
}
setInterval(watchZone,1000);
if(location.hash==='#zone')setTimeout(openRoom,300);


;(()=>{ // per-pair ON/OFF switch on the chart, saved on this phone only
const b=document.createElement('button');b.id='pairsw';b.type='button';$('pname').after(b);
const draw=()=>{const o=!!offPairs[pair];b.className=o?'off':'';b.innerHTML='<i></i>'+(o?'OFF':'ON');b.setAttribute('aria-pressed',!o);document.body.classList.toggle('pairoff',o)};
const save=()=>{try{localStorage.setItem('nexora-off',JSON.stringify(offPairs))}catch(e){}};
b.onclick=()=>{if(offPairs[pair])delete offPairs[pair];else offPairs[pair]=Math.floor(Date.now()/1000+(window.skew||0));save();draw();newest=0;load()};
addEventListener('storage',e=>{if(e.key!=='nexora-off')return;try{offPairs=JSON.parse(e.newValue||'{}')||{}}catch(x){}draw();newest=0;load()});
setInterval(draw,500);draw();
})();

;(()=>{ // candle timer ray: shrinks towards the countdown box as the candle runs out
$('livebox').insertAdjacentHTML('beforebegin','<div id="ray" role="timer" aria-label="Time left in this candle"><div><i></i></div><b></b></div>');
const ray=$('ray'),beam=ray.querySelector('i'),box=ray.querySelector('b');
const frame=()=>{
  const span=TF[tf]*60,left=span-(Date.now()/1000+(window.skew||0))%span,s=Math.ceil(left),shut=isClosed(pair);
  beam.style.width=shut?'0%':left/span*100+'%';
  const text=shut?'Closed':String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
  if(box.textContent!==text)box.textContent=text;
  ray.classList.toggle('hot',!shut&&s<=10);
  requestAnimationFrame(frame);
};
frame();
})();
