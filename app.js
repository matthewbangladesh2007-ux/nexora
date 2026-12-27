const $=id=>document.getElementById(id);
const AI=[
  ['Gemini','Google AI Studio'],
  ['GPT-OSS','Groq (OpenAI open model)'],
  ['DeepSeek','OpenRouter free model'],
  ['Qwen','Groq'],
  ['Llama','Cloudflare Workers AI'],
  ['Mistral','OpenRouter or NVIDIA NIM'],
  ['Nemotron','NVIDIA NIM'],
  ['Command','Cohere trial key'],
  ['GLM','Cloudflare or OpenRouter'],
  ['Gemma','Google AI Studio']
].map(([name,via])=>({name,via,online:false}));

const PAIRS='XAUUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD EURJPY GBPJPY EURGBP XAGUSD'.split(' ');
let vz=1,RR=3,focus=null,view={key:'',count:60,off:0},shown={c:[],sig:[],x:null};
const TF={M1:1,M2:2,M3:3,M5:5,M15:15,H1:60,H4:240,D1:1440};
let pair='EURUSD',tf='M15',ticket=0;
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const side=s=>s.side==='BUY'?'BUY':'SELL';
const DP=p=>p>500?2:p>20?3:5;

let live=false,connected=false,marketOpen=true;
const mini={},day={};
let updated=0,current=null,price=0;
const closes=p=>mini[p]||[];

async function get(path){
  const r=await fetch(path,{signal:AbortSignal.timeout(8000)});
  if(r.status===401){location.reload();throw 0}
  if(!r.ok)throw 0;
  return r.json();
}

async function checkStatus(){
  let models=[];live=false;connected=false;
  if(location.protocol.startsWith('http')){
    try{
      const s=await get('/status');
      models=s.models;
      live=Array.isArray(models);
      connected=live&&!!s.connected;
      if(typeof s.marketOpen==='boolean')marketOpen=s.marketOpen;
      if(s.lastCandleTime)updated=Math.max(updated,s.lastCandleTime);
    }catch(e){}
  }
  AI.forEach((a,i)=>{const m=live&&models[i]||{};a.online=!!m.online;if(m.name)a.name=m.name});
  const anyAI=AI.some(a=>a.online);
  const allLive=connected&&anyAI;
  $('status').classList.toggle('live',allLive);
  $('status').lastChild.textContent=allLive?(marketOpen?'Online':'Market Off'):'Offline';
  $('hb').classList.toggle('live',allLive);
  $('hb').lastChild.textContent=allLive?(marketOpen?'Online':'Market Off'):'Offline';
  net();
}

let nodes=[],pulseAt=-1e9;
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
function net(){$('count').textContent=`${AI.filter(a=>a.online).length} of 10 AI models connected`}

const faces=[];
function face(i,r,d){
  const c=document.createElement('canvas'),S=Math.ceil(r*2*d);c.width=c.height=S;
  const g=c.getContext('2d');g.scale(S/100,S/100);
  const h=[214,232,252,196,224,268,186,240,206,258][i],f=g.createLinearGradient(0,0,100,100);
  f.addColorStop(0,`hsl(${h} 85% 70%)`);f.addColorStop(1,`hsl(${h} 70% 40%)`);
  g.fillStyle=f;g.beginPath();g.arc(50,50,50,0,7);g.fill();
  g.fillStyle='#fff';g.beginPath();g.arc(50,48,26,0,7);g.fill();
  g.fillStyle=`hsl(${h} 45% 18%)`;g.fillRect(32,40,36,16);
  g.fillStyle=`hsl(${h-30} 100% 72%)`;g.beginPath();g.arc(41,48,3.5,0,7);g.arc(59,48,3.5,0,7);g.fill();
  return c;
}

function orbit(ms){
  requestAnimationFrame(orbit);
  const el=$('net'),w=el.clientWidth;if(!w)return;
  const d=Math.min(2,devicePixelRatio||1),px=Math.round(w*d);
  if(el.width!==px){el.width=el.height=px;faces.length=0}
  const g=el.getContext('2d'),t=still?0:ms/1000,m=w/2,O=w*.375,r=w*.068;
  g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,w);g.textAlign='center';g.textBaseline='middle';
  const circ=(x,y,q,col,line)=>{g.beginPath();g.arc(x,y,q,0,7);if(line){g.strokeStyle=col;g.lineWidth=line;g.stroke()}else{g.fillStyle=col;g.fill()}};
  circ(m,m,O,'#dce3ef',1);
  nodes=AI.map((a,i)=>{const k=i*Math.PI/5+t*.07-Math.PI/2;return[m+O*Math.cos(k),m+O*Math.sin(k)]});
  AI.forEach((a,i)=>{
    const [x,y]=nodes[i],col=a.online?'#0a9b6c':'#d94359';
    g.strokeStyle=a.online?'#0a9b6c88':'#d9435955';g.lineWidth=a.online?2:1.2;g.setLineDash(a.online?[]:[3,6]);
    g.beginPath();g.moveTo(m,m);g.lineTo(x,y);g.stroke();g.setLineDash([]);
    circ(x,y,r+3,'#fff');circ(x,y,r+3,col,2);
    g.drawImage(faces[i]||(faces[i]=face(i,r,d)),x-r,y-r,r*2,r*2);
    circ(x+r*.75,y+r*.75,4.5,col);circ(x+r*.75,y+r*.75,4.5,'#fff',1.5);
    g.fillStyle='#14213d';g.font='700 10.5px "Manrope",sans-serif';g.fillText(a.name,x,y+r+13);
  });
  const c=w*.125,f=g.createLinearGradient(m-c,m-c,m+c,m+c);f.addColorStop(0,'#4a7dff');f.addColorStop(1,'#152c7a');
  circ(m,m,c,f);g.fillStyle='#fff';g.font=`800 ${c*.38}px "Manrope",sans-serif`;g.fillText('Nexora',m,m-4);
  g.font=`700 ${c*.21}px "Manrope",sans-serif`;g.fillText((window.runCount||0)+' running',m,m+c*.34);
}
$('net').onclick=e=>{const b=$('net').getBoundingClientRect(),i=nodes.findIndex(n=>Math.hypot(n[0]-(e.clientX-b.left),n[1]-(e.clientY-b.top))<30);if(i>=0)openAI(i)};

function world(){
  $('world').innerHTML=[['New York','America/New_York'],['London','Europe/London'],['Dubai','Asia/Dubai'],['Dhaka','Asia/Dhaka'],['Tokyo','Asia/Tokyo']].map(([n,z])=>`<div><b>${new Date().toLocaleTimeString('en-GB',{timeZone:z}).slice(0,5)}</b>${n}</div>`).join('');
}
function ticker(){
  const h=PAIRS.filter(p=>mini[p]).map(p=>`<span>${p} <b>${quote(p)}</b></span>`).join('');
  $('run').innerHTML=h+h;
}
function openAI(i){
  const a=AI[i];if(!a)return;
  $('info').innerHTML=`<h2>${esc(a.name)}</h2><p class="${a.online?'up':'dn'}"><b>${a.online?'Connected':'Not connected'}</b></p><p class="mut">Provider: ${esc(a.via)}</p>`;
  if(!$('sheet').open)$('sheet').showModal();
}

const riskUsd=()=>1;
function pl(x,p,px){
  const r=String(x.result),exit=r.startsWith('TP')?x.tp[0]:r==='SL'?x.sl:px;
  const gap=Math.abs(x.entry-x.sl);
  return{pips:gap?(exit-x.entry)*(side(x)==='BUY'?1:-1)/gap*riskUsd():0};
}
const cash=n=>{const a=Math.abs(n);return(n<0&&a>=.005?'-':'+')+'$'+a.toFixed(2)};
const cls=v=>v==='BUY'?'up':v==='SELL'?'dn':'mut';
const label=r=>r==='TP1'?'Profit':r==='SL'?'Loss':r;
const hm=t=>new Date(t*1000).toLocaleTimeString('en-GB').slice(0,5);

function summary(rows){
  const v=rows.map(r=>({x:r[0],p:pl(...r)})),win=v.filter(a=>a.x.result!=='Running'&&a.p.pips>0).length,loss=v.filter(a=>a.x.result!=='Running'&&a.p.pips<=0).length;
  return{n:v.length,win,loss,run:v.length-win-loss,pips:v.reduce((t,a)=>t+a.p.pips,0)};
}
const tiles=m=>`<div class="stats"><div><b>${m.n}</b>Signals</div><div><b class="up">${m.win}</b>Profit</div><div><b class="dn">${m.loss}</b>Loss</div><div><b>${m.run}</b>Running</div></div><p class="${m.pips>=0?'up':'dn'}"><b>Net ${cash(m.pips)}</b></p>`;
const line=(x,name,px)=>{const p=pl(x,name,px);return`<div class="row" style="cursor:pointer" onclick="pair='${name}';go('chart')"><span><b class="${cls(x.side)}">${esc(x.side)}</b> ${name}<br><span class="mut">${hm(x.time)}</span></span><b class="${p.pips>=0?'up':'dn'}" style="text-align:right">${esc(label(x.result))} ›<br>${cash(p.pips)}</b></div>`};

function candle(g,up,px,top,bot,by,bw,bh){
  const c=up?'#0b9b6b':'#e0455a';
  g.fillStyle=c;g.fillRect(px-.5,top,1,bot-top);g.fillRect(px-bw/2,by,bw,bh);
}
function draw(candles){
  shown.c=candles;
  const el=$('chart'),w=el.clientWidth,h=el.clientHeight,d=devicePixelRatio||1;
  if(!w||!candles.length)return;
  el.width=w*d;el.height=h*d;const g=el.getContext('2d');g.scale(d,d);
  const part=candles.slice(-view.count),R=w-62,B=h-22,step=R/Math.max(1,part.length);
  const hi=Math.max(...part.map(k=>k.high)),lo=Math.min(...part.map(k=>k.low)),Y=v=>24+(hi-v)/(hi-lo||1)*(B-48);
  g.font='10px sans-serif';
  for(let i=0;i<5;i++){const v=lo+(hi-lo)*i/4;g.fillStyle='#e6ecf6';g.fillRect(0,Y(v),R,1);g.fillStyle='#667794';g.fillText(v.toFixed(DP(v)),R+3,Y(v)+3)}
  part.forEach((k,i)=>candle(g,k.close>=k.open,i*step+step/2,Y(k.high),Y(k.low),Y(Math.max(k.open,k.close)),step*.7,Math.max(1,Math.abs(Y(k.open)-Y(k.close)))));
}

async function loadQuotes(){
  let q={};
  if(live)try{q=await get('/quotes')}catch(e){}
  PAIRS.forEach(p=>{if(q[p]){mini[p]=q[p].closes;day[p]=q[p].day}else{delete mini[p];delete day[p]}});
  updated=Math.max(0,...Object.values(q).map(x=>x.time));
}
function showDataState(failed){
  const when=()=>new Date(updated*1000).toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  const anyAI=AI.some(a=>a.online);
  $('mode').textContent=!live?'No live data. Check that the server is running and TWELVEDATA_API_KEY is set.'
    :!connected?'Not connected to Twelve Data. Check the API key and plan limits.'+(updated?` Last price: ${when()}.`:'')
    :!anyAI?'Market feed connected, but no AI API keys are connected yet.'
    :!updated?'Waiting for market data.'
    :!marketOpen||Date.now()/1000-updated>300?`Market Off · Last candle: ${when()}.`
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
  return`<svg viewBox="0 0 ${v.length-1} 24" preserveAspectRatio="none" class="${v.at(-1)>=v[0]?'up':'dn'}"><polyline points="${v.map((y,i)=>i+','+(22-(y-a)/(b-a||1)*20).toFixed(1)).join(' ')}"/></svg>`;
}
function list(rows=[]){
  const q=$('search').value.toUpperCase();
  $('list').innerHTML=PAIRS.filter(p=>p.includes(q)).map(p=>{
    const m=summary(rows.filter(r=>r[1]===p));
    return`<button class="tile" onclick="pair='${p}';focus=null;go('chart')"><b>${p}</b><em>${quote(p)}</em>${spark(p)}<small class="mut">${m.n} signals</small></button>`;
  }).join('');
}

async function load(){
  const id=++ticket,name=pair;let book={},candles=[],failed=false;
  const fail=empty=>()=>{failed=true;return empty};
  if(live)[,book,candles]=await Promise.all([loadQuotes(),get('/signals').catch(fail({})),get(`/candles?pair=${name}&tf=${tf}`).catch(fail([]))]);
  else await loadQuotes();
  if(id!==ticket)return;
  for(const p in book)book[p]=book[p].map(x=>({...x,...x.alt?.[RR]}));
  const px=p=>mini[p]?.at(-1);
  showDataState(failed);showQuote(name);
  const rows=Object.keys(book).flatMap(p=>book[p].map(x=>[x,p,px(p)??x.entry])).filter(r=>r[0].result==='Running'||r[0].time>=Date.now()/1000-86400);
  window.runCount=rows.filter(r=>r[0].result==='Running').length;
  $('total').innerHTML=tiles(summary(rows));
  $('hlist').innerHTML=[...rows].sort((a,b)=>b[0].time-a[0].time).map(r=>line(...r)).join('')||'No signals.';
  list(rows);ticker();
  const mine=rows.filter(r=>r[1]===name),run=mine.map(r=>r[0]).filter(x=>x.result==='Running').at(-1);
  current=run||null;price=px(name)??candles.at(-1)?.close??0;
  $('pname').textContent=name+' · signals based on M1';
  $('pstats').innerHTML=tiles(summary(mine));
  $('plist').innerHTML=[...mine].reverse().map(r=>line(...r)).join('')||'No signals.';
  $('signal').innerHTML=current?`<h2 class="${cls(current.side)}">${esc(label(current.result))}: ${esc(current.side)} at ${hm(current.time)}</h2>`:'<h2>No running signal</h2><p class="mut">A signal appears when the M1 moving averages cross.</p>';
  draw(candles);
}

function tick(){
  const d=new Date(),now=d.getTime()/1000;
  $('time').textContent=d.toLocaleTimeString('en-GB');
  $('date').textContent=d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const closed=!marketOpen||(updated>0&&now-updated>300);
  if(closed){
    const lastT=shown.c?.at(-1)?.time||updated;
    $('left').textContent=lastT?'Off · '+hm(lastT):'Market Off';
    $('prog').style.width='100%';
  }else{
    const span=TF[tf]*60,left=Math.ceil(span-now%span),two=n=>String(n).padStart(2,'0');
    $('left').textContent=tf==='M1'?left+'s':(left>=3600?Math.floor(left/3600)+':':'')+two(Math.floor(left%3600/60))+':'+two(left%60);
    $('prog').style.width=(100-left/span*100)+'%';
  }
  world();if(Math.floor(now)%5===0||!$('run').innerHTML)ticker();
}
setInterval(tick,1000);tick();

const ICONS={
  home:'<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
  markets:'<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
  chart:'<path d="M7 3v18M4 7h6v9H4zM17 3v18M14 9h6v7h-6z"/>',
  history:'<path d="M3 12a9 9 0 1 0 3-6.7M3 3v4h4M12 7v5l3 2"/>',
  chat:'<path d="M4 5h16v11H9l-5 4z"/>'
};
const PAGES={home:'Home',markets:'Markets',chart:'Chart',history:'History',chat:'Chat'};
function go(p){location.hash=p}
function route(){
  let p=location.hash.slice(1);if(!PAGES[p])p='home';
  document.body.dataset.page=p;scrollTo(0,0);
  document.querySelectorAll('.page').forEach(x=>x.classList.toggle('show',x.id===(p==='chart'?'chart-page':p)));
  $('back').hidden=p==='home';
  $('nav').innerHTML=Object.entries(PAGES).map(([k,v])=>`<button class="${k===p?'on':''}" onclick="go('${k}')"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${v}</button>`).join('');
  load();
}
Object.keys(TF).forEach(t=>{const b=document.createElement('button');b.textContent=t;b.className=t===tf?'on':'';b.onclick=()=>{tf=t;focus=null;[...$('tfs').children].forEach(x=>x.className=x===b?'on':'');load()};$('tfs').append(b)});
$('search').oninput=load;onhashchange=route;net();requestAnimationFrame(orbit);checkStatus().then(route);
setInterval(()=>checkStatus().then(()=>{load()}),5000);

function settings(){$('info').innerHTML='<h2>Settings</h2><p class="mut">Configured from Render Environment Variables.</p>';if(!$('sheet').open)$('sheet').showModal()}
function profile(){$('info').innerHTML='<h2>Nexora Profile</h2><p class="mut">Live Market & Unified AI Analyzer.</p>';if(!$('sheet').open)$('sheet').showModal()}
function full(){const on=$('wrap').classList.toggle('max');$('full').textContent=on?'Close':'Full screen';draw(shown.c)}

const talk=[];
function say(text,who){const d=document.createElement('div');d.className='msg '+who;d.textContent=text;$('msgs').append(d);$('msgs').scrollTop=1e9;return d}
async function send(text){
  const q=(text||$('ask').value).trim();if(!q||$('go').disabled)return;$('ask').value='';say(q,'me');$('go').disabled=true;const wait=say('…','ai');
  let a;
  if(AI.some(m=>m.online)){
    try{
      const r=await fetch('/chat',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({message:q,pair:$('cpair').value,tf,history:talk.slice(-8)}),
        signal:AbortSignal.timeout(45000)
      });
      if(!r.ok)throw 0;
      a=String((await r.json()).reply);
      talk.push({role:'user',content:q},{role:'assistant',content:a});
    }catch(e){a='AI chat is unavailable right now. Please check your /chat backend and API quota.'}
  }else a='No AI keys connected yet. Add AI API keys in Render Environment Variables.';
  wait.textContent=a;$('go').disabled=false;
}
$('cpair').innerHTML=PAIRS.map(p=>`<option>${p}</option>`).join('');
$('cpair').value=pair;
$('go').onclick=()=>send();
$('ask').addEventListener('keydown',e=>{if(e.key==='Enter')send()});
$('quick').innerHTML=[
  ['আজকের মার্কেট কেমন?','আজকের মার্কেট কেমন?'],
  ['Setups & risk','Give me the current setup and risk levels'],
  ['Market status','Is the market open or closed right now?']
].map(([lbl,msg])=>`<button type="button" onclick="send('${esc(msg)}')">${lbl}</button>`).join('');
const note=()=>{
  const n=AI.filter(a=>a.online).length;
  $('chatnote').textContent=n
    ?`Unified advisor active (${n} connected engines merged into one reply).`
    :'Add AI API keys in Render Environment to activate chat.';
};
note();setInterval(note,5000);