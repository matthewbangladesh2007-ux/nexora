const $=id=>document.getElementById(id);
const AI=['Atlas','Orion','Vega','Nova','Titan','Lyra','Zeno','Iris','Kairo','Sol'].map(name=>({name,online:false}));
const PAIRS='XAUUSD EURUSD GBPUSD USDJPY USDCHF AUDUSD USDCAD NZDUSD EURJPY GBPJPY EURGBP XAGUSD'.split(' ');
let vz=1,RR=3,focus=null,view={key:'',count:60,off:0},shown={c:[],sig:[],x:null};
const TF={M1:1,M2:2,M3:3,M5:5,M15:15,H1:60,H4:240,D1:1440};
let pair='EURUSD',tf='M15',chart,series,lines=[],cache={},ticket=0;
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const fmt=v=>Number(v).toFixed(v>500?2:v>20?3:5);
const side=s=>s.side==='BUY'?'BUY':'SELL';

// Demo only. Signals come from closed 1-minute candles.
const DP=p=>p>500?2:p>20?3:5;
function demo(name){
  if(cache[name])return cache[name];
  let seed=[...name].reduce((s,c)=>s*31+c.charCodeAt(0)>>>0,7);
  const rnd=()=>(seed=(seed*1664525+1013904223)>>>0)/4294967296;
  let p=name.startsWith('XAU')?4000:name.endsWith('JPY')?150:1.1;
  const end=Math.floor(Date.now()/60000)*60,m1=[],signals=[];
  let fast=p,slow=p,up=true,last=0;
  for(let i=0,n=2880;i<n;i++){
    const o=p;p*=1+(rnd()-.5)*.0004;
    const c={time:end-(n-i)*60,open:o,close:p,high:Math.max(o,p)*1.00004,low:Math.min(o,p)*.99996};
    m1.push(c);
    fast+=(p-fast)*.2;slow+=(p-slow)*.08;
    const now=fast>slow;
    if(i>=1440&&now!==up&&i-last>75){
      const d=now?1:-1,r=p*.0008;last=i;
      signals.push({time:c.time+60,side:now?'BUY':'SELL',entry:p,sl:p-d*r,tp:[p+d*r*RR],lv:[p+d*r*RR]});
    }
    up=now;
  }
  signals.forEach(x=>x.result=result(x,m1));
  return cache[name]={m1,signals};
}
// Closes at whichever comes first: stop loss or target
function result(x,m1){
  const buy=x.side==='BUY';
  for(const c of m1){
    if(c.time<x.time)continue;
    const sl=buy?c.low<=x.sl:c.high>=x.sl,tp=buy?c.high>=x.tp[0]:c.low<=x.tp[0];
    if(sl||tp){x.exitTime=c.time;return sl?'SL':'TP1'}
  }
  return'Running';
}
function candlesFor(m1,min){
  const out=[];
  for(const c of m1){
    const time=c.time-c.time%(min*60),b=out[out.length-1];
    if(b&&b.time===time){b.high=Math.max(b.high,c.high);b.low=Math.min(b.low,c.low);b.close=c.close}
    else out.push({...c,time});
  }
  let k=0;
  while(out.length<60){ // sample older candles for large timeframes
    const f=out[0],close=f.open,open=close*(1+Math.sin(++k*2.3)*.0002*Math.sqrt(min));
    out.unshift({time:f.time-min*60,open,close,high:Math.max(open,close)*1.0003,low:Math.min(open,close)*.9997});
  }
  return out;
}

// Served from your own backend when available; otherwise demo
let live=false;
// Set to false for the final app: then nothing made-up is ever shown
const DEMO=true;
async function get(path){
  const r=await fetch(path,{signal:AbortSignal.timeout(8000)});
  if(r.status===401){location.reload();throw 0}
  if(!r.ok)throw 0;return r.json();
}
async function checkStatus(){
  let models=[];live=false;
  if(location.protocol.startsWith('http'))try{models=(await get('/status')).models;live=Array.isArray(models)}catch(e){}
  AI.forEach((a,i)=>{const m=live&&models[i]||{};a.online=!!m.online;if(m.name)a.name=m.name});
  $('status').classList.toggle('live',live);$('status').lastChild.textContent=live?'Online':'Offline';
  $('hb').classList.toggle('live',live);$('hb').lastChild.textContent=live?'Online':'Offline';
  net();
}
let nodes=[],pulseAt=-1e9;
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
function net(){$('count').textContent=`${AI.filter(a=>a.online).length} of 10 AI models connected${!live&&DEMO?' · red means not connected; its moving dots are decoration':''}`}
const faces=[];
function face(i,r,d){
  const c=document.createElement('canvas'),S=Math.ceil(r*2*d);c.width=c.height=S;
  const g=c.getContext('2d');g.scale(S/100,S/100);
  const h=[214,232,252,196,224,268,186,240,206,258][i],f=g.createLinearGradient(0,0,100,100);
  f.addColorStop(0,`hsl(${h} 85% 70%)`);f.addColorStop(1,`hsl(${h} 70% 40%)`);
  const box=(x,y,w,hh,q,col)=>{g.fillStyle=col;g.beginPath();g.roundRect?g.roundRect(x,y,w,hh,q):g.rect(x,y,w,hh);g.fill()};
  g.fillStyle=f;g.beginPath();g.arc(50,50,50,0,7);g.fill();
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
    for(let n=0;n<2;n++){
      const u=1-((t*(pulse?1.5:a.online?.5:.18)+i*.13+n*.5)%1);
      const c=pulse?'#2456e6':col;
      circ(m+ux*O*u,m+uy*O*u,pulse?6:4,c+'33');circ(m+ux*O*u,m+uy*O*u,pulse?3:1.9,c);
    }
    circ(x,y,r+7,col+'1f');if(pulse){const h=Math.max(0,Math.sin((age*2.4-i*.1)*Math.PI));circ(x,y,r+7+h*7,`rgba(36,86,230,${h*.28})`)}circ(x,y,r+3,'#fff');circ(x,y,r+3,col,2);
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
  const h=live||!DEMO?'':PAIRS.map(p=>`<span>${p} <b>${quote(p)}</b></span>`).join('');
  $('run').innerHTML=h+h;
}

const ROLE=['Trend direction','Momentum (RSI, MACD)','Support and resistance','Candlestick patterns','Volatility and risk','Moving averages','Multi-timeframe structure','News and events','Price action','Market session and liquidity'];
const WHY=['the higher-level trend','momentum','the nearby price level','the latest candle pattern','the risk to target balance','the moving average slope','market structure','the news calendar','recent swing points','session liquidity'];
let current=null,price=0;

// Demo votes: sample values only, not real AI analysis
function votes(x){
  if(live)return x.votes||[];
  const agree=6+x.time/900%4;
  return AI.map((a,i)=>{
    const k=(i+x.time/900)%10,v=k<agree?side(x):k===9?(side(x)==='BUY'?'SELL':'BUY'):'WAIT';
    return{name:a.name,vote:v,confidence:55+(x.time/900+i*7)%35,reason:`Sample: ${WHY[i]} ${v==='WAIT'?'is not clear enough':'supports '+v}.`};
  });
}
const cls=v=>v==='BUY'?'up':v==='SELL'?'dn':'mut';
function breakdown(x){
  const v=votes(x);if(!v.length)return'<p class="mut">The backend sent no vote details.</p>';
  const count=k=>v.filter(a=>a.vote===k).length,yes=v.filter(a=>a.vote===side(x));
  const avg=yes.length?Math.round(yes.reduce((t,a)=>t+Number(a.confidence),0)/yes.length):0;
  const top=[...yes].sort((a,b)=>b.confidence-a.confidence).slice(0,3);
  return`<h2>Why ${side(x)}?</h2><p><b>${yes.length} of ${v.length} AI agree (${Math.round(yes.length/v.length*100)}%)</b><br>Average confidence of those: ${avg}%</p>
  <div class="bar ${cls(side(x))}"><i style="width:${yes.length/v.length*100}%"></i></div>
  <p class="mut">BUY ${count('BUY')}, SELL ${count('SELL')}, WAIT ${count('WAIT')}</p>
  <p>${esc(x.summary||'Strongest reasons: '+top.map(a=>a.reason.replace('Sample: ','')).join(' '))}</p>
  ${live?'':'<p class="mut">Demo: votes and reasons are sample text. The demo signal itself comes from a moving average cross.</p>'}
  ${v.map(a=>`<div class="vote" onclick="openAI(${AI.findIndex(m=>m.name===a.name)})"><div class="row" style="border:0;padding:0"><b>${esc(a.name)}</b><b class="${cls(a.vote)}">${esc(a.vote)} ${Number(a.confidence)}%</b></div><div class="bar ${cls(a.vote)}"><i style="width:${Number(a.confidence)}%"></i></div><span class="mut">${esc(a.reason)}</span></div>`).join('')}`;
}
function accuracy(list){
  const done=list.filter(t=>t.result!=='Running');
  const rate=(ok,n)=>n?Math.round(ok/n*100)+'%':'--';
  const all=rate(done.filter(t=>t.result==='TP1').length,done.length);
  const each=AI.map(a=>{let ok=0,n=0;done.forEach(t=>{const v=votes(t).find(m=>m.name===a.name);if(!v||v.vote==='WAIT')return;n++;if((v.vote===side(t))===(t.result==='TP1'))ok++});return{name:a.name,p:rate(ok,n),n}});
  return`<div class="acc"><div class="ring" style="--p:${parseInt(all)||0}"><b>${all}</b></div><div><h2>${live?'':'Demo '}accuracy</h2><span class="mut">All AI signals on ${pair}: ${done.length} closed in 24h</span></div></div><div class="grid5">${each.map(e=>`<div><b>${e.p}</b>${esc(e.name)}<br><span class="mut">${e.n} calls</span></div>`).join('')}</div>`;
}
function openAI(i){
  const a=AI[i];if(!a)return;
  const v=current&&votes(current).find(m=>m.name===a.name);
  $('info').innerHTML=`<h2>${esc(a.name)}</h2><p class="${a.online?'up':'dn'}"><b>${a.online?'Connected':'Not connected'}</b></p><p class="mut">Planned role: ${ROLE[i]}</p>`+(v?`<p style="margin-top:10px">${pair}: <b class="${cls(v.vote)}">${esc(v.vote)} ${Number(v.confidence)}%</b><br>${esc(v.reason)}</p>`:'<p>No analysis yet.</p>');
  if(!$('sheet').open)$('sheet').showModal();
}

// Money result: the stop loss equals the chosen risk, so 1:3 means -$1 or +$3. Spread not included.
// The field "pips" holds dollars.
const riskUsd=()=>(window.prefs&&prefs.risk)||1;
function pl(x,pair,price){
  const r=String(x.result),exit=r.startsWith('TP')?x.tp[0]:r==='SL'?x.sl:price;
  const gap=Math.abs(x.entry-x.sl);
  return{pips:gap?(exit-x.entry)*(side(x)==='BUY'?1:-1)/gap*riskUsd():0,usd:null};
}
const sign=n=>(n>=0?'+':'-')+Math.abs(n).toFixed(2);
function cash(n){const a=Math.abs(n),t=n<0&&a>=.005?'-':'+';return t+'$'+a.toFixed(2)}
function plText(p){return cash(p.pips)}
function pipSum(rows,name){return rows.filter(r=>r[1]===name).reduce((t,[x,p,px])=>{const exit=String(x.result).startsWith('TP')?x.tp[0]:x.result==='SL'?x.sl:px,size=p.endsWith('JPY')||p==='XAGUSD'?.01:p==='XAUUSD'?.1:.0001;return t+(exit-x.entry)*(side(x)==='BUY'?1:-1)/size},0)}
function summary(rows){ // rows: [signal, pair, price]
  const v=rows.map(r=>({x:r[0],p:pl(...r)})),win=v.filter(a=>a.x.result!=='Running'&&a.p.pips>0).length,loss=v.filter(a=>a.x.result!=='Running'&&a.p.pips<=0).length;
  return{n:v.length,win,loss,run:v.length-win-loss,pips:v.reduce((t,a)=>t+a.p.pips,0),usd:v.every(a=>a.p.usd!==null)?v.reduce((t,a)=>t+a.p.usd,0):null};
}
const tiles=m=>`<div class="stats"><div><b>${m.n}</b>Signals</div><div><b class="up">${m.win}</b>Profit</div><div><b class="dn">${m.loss}</b>Loss</div><div><b>${m.run}</b>Running</div></div><p class="${m.pips>=0?'up':'dn'}"><b>Net ${cash(m.pips)}</b>${m.usd===null?'':' ('+(m.usd<0?'-':'+')+'$'+Math.abs(m.usd).toFixed(2)+')'}</p>`;
const label=r=>r==='TP1'?'Profit':r==='SL'?'Loss':r;
const line=(x,name,px)=>{const p=pl(x,name,px);return`<div class="row" data-s="${x.result==='Running'?'run':p.pips>0?'win':'loss'}" style="cursor:pointer" onclick="openTrade('${name}',${Number(x.time)})"><span><b class="${cls(x.side)}">${esc(x.side)}</b> ${coins(name)} ${name}<br><span class="mut">${new Date(x.time*1000).toLocaleTimeString('en-GB').slice(0,5)}</span></span><b class="${p.pips>=0?'up':'dn'}" style="text-align:right">${esc(label(x.result))} ›<br>${plText(p)}</b></div>`};

const hm=t=>new Date(t*1000).toLocaleTimeString('en-GB').slice(0,5);
function openTrade(name,time){pair=name;tf='M1';focus=time;view.key='';[...$('tfs').children].forEach(b=>b.className=b.textContent===tf?'on':'');if(location.hash==='#chart')load();else go('chart');scrollTo(0,0)}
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
    if(focus&&x){const i=candles.findIndex(c=>c.time+TF[tf]*60>x.time);if(i>=0){const e=x.exitTime?candles.findIndex(c=>c.time+TF[tf]*60>x.exitTime):i,len=Math.max(0,e-i);view.count=Math.min(300,Math.max(60,len+40));view.off=Math.max(0,candles.length-i-view.count+20)}}
  }
  paint();
}
function paint(){
  const el=$('chart'),w=el.clientWidth,h=el.clientHeight,d=devicePixelRatio||1,{c,sig,x}=shown;
  if(!w||!c.length)return;
  el.width=w*d;el.height=h*d;const g=el.getContext('2d');g.scale(d,d);
  view.off=Math.max(-view.count*.6,Math.min(view.off,c.length-10));
  const end=c.length-Math.round(view.off),part=c.slice(Math.max(0,end-view.count),end);
  const R=w-62,B=h-22,step=(x?R-66:R)/view.count,span=TF[tf]*60;
  const all=part.flatMap(k=>[k.high,k.low]).concat(x&&view.count>=50&&vz===1?[x.sl,x.tp[0]]:[]);
  const top=Math.max(...all),bot=Math.min(...all),half0=(top-bot)/2,mid=(top+bot)/2+vp*half0*2,half=(top-bot)/2*vz,hi=mid+half,lo=mid-half,Y=v=>24+(hi-v)/(hi-lo||1)*(B-48);scale={hi,lo,B,R,step,part};
  const X=t=>{const i=part.findIndex(k=>t>=k.time&&t<k.time+span);return i<0?null:i*step+step/2};
  g.font='10px sans-serif';
  if(x){const from=Math.max(0,X(x.time)??(x.time<part[0].time?0:R)),far=(x.lv||x.tp).at(-1);
    const zone=(v,col)=>{g.fillStyle=col;g.fillRect(from,Math.min(Y(x.entry),Y(v)),R-from,Math.abs(Y(v)-Y(x.entry)))};
    zone(far,'#0b9b6b24');zone(x.sl,'#e0455a30')}
  for(let i=0;i<5;i++){const v=lo+(hi-lo)*i/4;g.fillStyle='#e6ecf6';g.fillRect(0,Y(v),R,1);g.fillStyle='#667794';g.fillText(v.toFixed(DP(v)),R+3,Y(v)+3)}
  g.save();g.beginPath();g.rect(0,0,R,B);g.clip();
  const before=c.indexOf(part[0]);
  (ind.ema?[[8,'#0b9b6b'],[13,'#7aa35a'],[21,'#d98a3d'],[34,'#e0455a']]:[]).forEach(([n,col])=>{let e=c[Math.max(0,before-n*3)].close;g.strokeStyle=col+'99';g.lineWidth=1.2;g.beginPath();c.slice(Math.max(0,before-n*3),before+part.length).forEach((k,i,a)=>{e+=(k.close-e)*2/(n+1);const j=i-(a.length-part.length);if(j>=0)g[j?'lineTo':'moveTo'](j*step+step/2,Y(e))});g.stroke()});
  part.forEach((k,i)=>candle(g,k.close>=k.open,i*step+step/2,Y(k.high),Y(k.low),Y(Math.max(k.open,k.close)),step*.7,Math.max(1,Math.abs(Y(k.open)-Y(k.close)))));
  g.restore();
  const every=Math.ceil(60/step);g.fillStyle='#667794';
  part.forEach((k,i)=>{if(i%every===0&&i*step<R-26)g.fillText(TF[tf]>=1440?new Date(k.time*1000).toLocaleDateString('en-GB').slice(0,5):hm(k.time),i*step,h-7)});
  const tag=(px,py,text,color)=>{g.font='bold 10px sans-serif';const tw=g.measureText(text).width+10,l=Math.max(0,Math.min(px-tw/2,R-tw));g.fillStyle=color;g.fillRect(l,py-9,tw,18);g.fillStyle='#fff';g.fillText(text,l+5,py+4)};
  sig.forEach(s=>{const px=X(s.time);if(px===null)return;const buy=s.side==='BUY',ey=Y(s.entry),ly=Math.max(10,Math.min(B-10,ey+(buy?34:-34)));g.strokeStyle=g.fillStyle=buy?'#0b9b6b':'#e0455a';g.lineWidth=1.5;g.beginPath();g.moveTo(px,ly);g.lineTo(px,ey);g.stroke();g.beginPath();g.arc(px,ey,3.5,0,7);g.fill();tag(px,Math.max(10,Math.min(B-10,Y(s.entry)+(buy?34:-34))),(buy?'▲ BUY':'▼ SELL'),buy?'#0b9b6b':'#e0455a')});
  if(x){
    const from=Math.max(0,X(x.time)??0),lv=x.lv||x.tp;
    const flag=(v,name,col)=>{const y=Y(v),l=R-62;g.fillStyle=col;g.fillRect(from,y,l-from,1.2);g.beginPath();g.moveTo(l-7,y);g.lineTo(l,y-13);g.lineTo(R-2,y-13);g.lineTo(R-2,y+13);g.lineTo(l,y+13);g.fill();g.fillStyle='#fff';g.textAlign='center';g.font='bold 9px sans-serif';g.fillText(name,l+30,y-2);g.fillText(v.toFixed(DP(v)),l+30,y+9);g.textAlign='left'};
    lv.forEach((v,i)=>flag(v,cash(Math.abs(v-x.entry)/Math.abs(x.entry-x.sl)*riskUsd()),'#0b9b6b'));flag(x.sl,cash(-riskUsd()),'#e0455a');flag(x.entry,'ENTRY','#2f5bea');
    const px=x.exitTime&&X(x.exitTime);
    const x0=X(x.time),x1=x.exitTime?px:(part.length-.5)*step;
    if(x.result!=='Running'&&(x0!=null||x1!=null)){
      const l=Math.max(1,(x0??0)-step),r=Math.min(R-1,(x1??R)+step),t=Math.min(Y(x.sl),Y(x.tp[0]))-6,b=Math.max(Y(x.sl),Y(x.tp[0]))+6;
      const col=x.result==='TP1'?'#0b9b6b':x.result==='SL'?'#e0455a':'#2f5bea';
      g.strokeStyle=col;g.lineWidth=3;g.shadowColor=col;g.shadowBlur=12;g.strokeRect(l,t,r-l,b-t);g.shadowBlur=0;
      tag((l+r)/2,Math.max(10,t),x.result==='TP1'?'PROFIT TRADE':x.result==='SL'?'LOSS TRADE':'RUNNING TRADE',col);
    }
    if(px!=null){const win=x.result==='TP1',py=Y(win?x.tp[0]:x.sl),col=win?'#0b9b6b':'#e0455a';g.beginPath();g.arc(px,py,7,0,7);g.fillStyle=col;g.fill();tag(px,py+(win===(x.side==='BUY')?-18:18),cash(win?Math.abs(x.tp[0]-x.entry)/Math.abs(x.entry-x.sl)*riskUsd():-riskUsd())+' '+hm(x.exitTime),col)}
  }
  if(view.off<1){const k=part[part.length-1],py=Y(k.close),col=k.close>=k.open?(window.prefs?.cu==='#ffffff'?'#334155':window.prefs?.cu||'#0b9b6b'):window.prefs?.cd||'#e0455a';if(py>0&&py<B){g.strokeStyle=col;g.lineWidth=1;g.setLineDash([2,3]);g.beginPath();g.moveTo(0,py);g.lineTo(R,py);g.stroke();g.setLineDash([]);tag(R+31,py,k.close.toFixed(DP(k.close)),col)}}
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
[1.5,2,3].forEach(v=>{const b=document.createElement('button');b.textContent='Target 1:'+v;b.className=v===RR?'on':'';b.onclick=()=>{RR=v;cache={};focus=null;[...$('rr').children].forEach(n=>n.className=n===b?'on':'');load()};$('rr').append(b)});
function opinions(){
  if(live||!DEMO)return'<p class="mut">Waiting for the backend.</p>';
  return AI.map((a,i)=>{const v=['BUY','WAIT','SELL','WAIT'][(i+Math.floor(Date.now()/60000))%4];return`<div class="vote" onclick="openAI(${i})"><div class="row" style="border:0;padding:0"><b>${esc(a.name)}</b><b class="${cls(v)}">${v}</b></div><span class="mut">Sample: ${WHY[i]} ${v==='WAIT'?'is not clear yet':'leans '+v}.</span></div>`}).join('');
}
async function load(){
  const id=++ticket,name=pair;let book={},candles=[];
  try{
    if(live){[book,candles]=await Promise.all([get('/signals'),get(`/candles?pair=${name}&tf=${tf}`)]);for(const p in book)book[p]=book[p].map(x=>({...x,...x.alt?.[RR]}))}
    else if(DEMO){PAIRS.forEach(p=>book[p]=demo(p).signals);candles=candlesFor(demo(name).m1,TF[tf])}
    $('mode').textContent=live?'':!DEMO?'Waiting for live data.':'Demo data. Not real prices or results. Do not trade on it.';
  }catch(e){$('mode').textContent='Could not load data. Check your backend.'}
  if(id!==ticket)return;
  const px=p=>live||!DEMO?(book[p]?.at(-1)?.price):demo(p).m1.at(-1).close;
  const rows=Object.keys(book).flatMap(p=>book[p].map(x=>[x,p,px(p)??x.entry])).filter(r=>r[0].result==='Running'||r[0].time>=Date.now()/1000-86400);
  $('total').innerHTML=tiles(summary(rows));
  const latest=Math.max(0,...rows.map(r=>r[0].time));
  if(live&&newest&&latest>newest){const r=rows.find(a=>a[0].time===latest);alertPulse('New signal: '+r[1]+' '+r[0].side)}
  if(live)newest=latest;
  $('hlist').innerHTML=[...rows].sort((a,b)=>b[0].time-a[0].time).map(r=>line(...r)).join('')||'No signals.';
  list(rows);loadMini();hero(rows);
  const mine=rows.filter(r=>r[1]===name),run=mine.map(r=>r[0]).filter(x=>x.result==='Running').at(-1);
  const chosen=focus?mine.map(r=>r[0]).find(x=>x.time===focus):run;
  current=chosen||null;if(candles.length)price=candles.at(-1).close;
  $('pname').textContent=name+' · signals based on M1';
  $('pstats').innerHTML=tiles(summary(mine));
  $('plist').innerHTML=[...mine].reverse().map(r=>line(...r)).join('')||'No signals.';
  $('signal').innerHTML=chosen?`<h2 class="${cls(chosen.side)}">${esc(label(chosen.result))}: ${esc(chosen.side)} at ${hm(chosen.time)}</h2>`+[['Entry',chosen.entry],['Stop loss',chosen.sl],...chosen.tp.map((t,i)=>['Target (1:'+RR+')',t])].map(r=>`<div class="row"><span>${r[0]}</span><b>${Number(r[1]).toFixed(DP(r[1]))}</b></div>`).join('')+breakdown(chosen):'<h2>No running signal</h2><p class="mut">What each AI says now</p>'+opinions();
  $('acc').innerHTML=accuracy(mine.map(r=>r[0]));
  draw(candles,mine.map(r=>r[0]),chosen);gauge(chosen);
}
const mini={};let miniAt=0;
async function loadMini(){
  if(!live||Date.now()-miniAt<60000)return;miniAt=Date.now();
  await Promise.all(PAIRS.map(async p=>{try{mini[p]=(await get(`/candles?pair=${p}&tf=M1`)).slice(-60).map(c=>Number(c.close))}catch(e){delete mini[p]}}));
  if(location.hash==='#markets')load();
}
const closes=p=>live?mini[p]||[]:DEMO?demo(p).m1.slice(-60).map(c=>c.close):[];
function quote(p){const v=closes(p).at(-1);return v===undefined?'--':v.toFixed(DP(v))}
function spark(p){
  const v=closes(p);if(v.length<2)return'<small class="mut">No chart data</small>';
  const a=Math.min(...v),b=Math.max(...v);
  return`<svg viewBox="0 0 ${v.length-1} 24" preserveAspectRatio="none" class="${v.at(-1)>=v[0]?'up':'dn'}"><polygon points="0,24 ${v.map((y,i)=>i+','+(22-(y-a)/(b-a||1)*20).toFixed(1)).join(' ')} ${v.length-1},24"/><polyline points="${v.map((y,i)=>i+','+(22-(y-a)/(b-a||1)*20).toFixed(1)).join(' ')}"/></svg>`;
}
function list(rows=[]){
  const q=$('search').value.toUpperCase();
  $('list').innerHTML=PAIRS.filter(p=>p.includes(q)).map(p=>{const m=summary(rows.filter(r=>r[1]===p));return`<button data-s="${m.n?(m.pips>0?'win':'loss'):''}${m.run?' run':''}" class="tile" onclick="pair='${p}';focus=null;go('chart')"><b>${p}</b><em data-p="${p}">${quote(p)}</em>${spark(p)}<small class="mut">${m.n} signals</small><span class="wr${m.win+m.loss?'':' none'}" aria-label="Win share of closed trades"><i style="width:${m.win+m.loss?100*m.win/(m.win+m.loss):0}%"></i></span><small><span class="up">${m.win} win</span> / <span class="dn">${m.loss} loss</span></small><small class="pips ${m.pips>=0?'up':'dn'}">${cash(m.pips)}</small><small class="mut">${sign(pipSum(rows,p))} pips</small></button>`}).join('');
}
// Clock, candle countdown and a moving demo candle
function tick(){
  const d=new Date(),now=d.getTime()/1000;
  $('time').textContent=d.toLocaleTimeString('en-GB');
  $('date').textContent=d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const span=TF[tf]*60,left=Math.ceil(span-now%span),two=n=>String(n).padStart(2,'0');
  $('left').textContent=tf==='M1'?left+'s':(left>=3600?Math.floor(left/3600)+':':'')+two(Math.floor(left%3600/60))+':'+two(left%60);
  $('prog').style.width=(100-left/span*100)+'%';
  world();if(Math.floor(now)%5===0||!$('run').innerHTML)ticker();
  if(live||!DEMO)return;
  const minute=Math.floor(now/60)*60;
  Object.values(cache).forEach(data=>{
    const m1=data.m1;let k=m1[m1.length-1];
    while(k.time<minute){const o=k.close;k={time:k.time+60,open:o,high:o,low:o,close:o};m1.push(k)}
    k.close*=1+(Math.random()-.5)*.00012;k.high=Math.max(k.high,k.close);k.low=Math.min(k.low,k.close);
    data.signals.forEach(x=>{if(x.result==='Running')x.result=result(x,[k])});
  });
  document.querySelectorAll('[data-p]').forEach(e=>e.textContent=quote(e.dataset.p));
  const data=cache[pair];if(!data)return;
  const k=data.m1.at(-1),first=data.m1.at(-1441)?.close??k.open,ch=(k.close/first-1)*100;
  const up=k.close>=price;$('bid').textContent=k.close.toFixed(DP(k.close));$('bid').className=up?'up':'dn';
  $('chg').textContent=(ch>=0?'+':'')+ch.toFixed(2)+'% (24h)';$('chg').className=ch>=0?'up':'dn';
  price=k.close;
  if(location.hash==='#chart'&&shown.c.length){shown.c=candlesFor(data.m1,TF[tf]);paint()}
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
  document.body.dataset.page=p;scrollTo(0,0);
  document.querySelectorAll('.page').forEach(x=>x.classList.toggle('show',x.id===el));
  $('back').hidden=p==='home';
  $('nav').innerHTML=Object.entries(PAGES).map(([k,v])=>`<button class="${k===p?'on':''}" onclick="go('${k}')"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${v}</button>`).join('');
  load();
}
Object.keys(TF).forEach(t=>{
  const b=document.createElement('button');b.textContent=t;b.className=t===tf?'on':'';
  b.onclick=()=>{tf=t;focus=null;[...$('tfs').children].forEach(x=>x.className=x===b?'on':'');load()};
  $('tfs').append(b);
});
$('search').oninput=load;
onhashchange=route;
net();requestAnimationFrame(orbit);checkStatus().then(route);
setInterval(()=>checkStatus().then(()=>{load()}),5000);
$('preview').hidden=!DEMO;

function hero(rows){
  const done=rows.filter(r=>r[0].result!=='Running').sort((a,b)=>(a[0].exitTime||a[0].time)-(b[0].exitTime||b[0].time));
  let sum=0,wins=0;const v=[0,...done.map(r=>{const p=pl(...r).pips;if(p>0)wins++;return sum+=p})];
  const lo=Math.min(...v),hi=Math.max(...v),n=Math.max(1,v.length-1),pts=v.map((y,i)=>(i/n*300).toFixed(1)+','+(84-(y-lo)/(hi-lo||1)*76).toFixed(1)).join(' ');
  $('hero').innerHTML=`<p class="mut">${live?'':'Demo '}net result, closed signals, last 24 hours</p><div class="big"><b class="${sum>=0?'up':'dn'}">${done.length?cash(sum):'--'}</b><span><strong>${done.length?Math.round(wins/done.length*100)+'%':'--'}</strong><span class="mut">win rate of ${done.length}</span></span></div><svg class="${sum>=0?'up':'dn'}" viewBox="0 0 300 92" preserveAspectRatio="none"><polygon points="0,92 ${pts} 300,92"/><polyline points="${pts}" vector-effect="non-scaling-stroke"/></svg>`;
}
function gauge(x){
  if(!x||x.result!=='Running'||!price)return;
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
  const i=Math.max(0,Math.min(part.length-1,Math.floor(cross.x/step))),k=part[i],x=i*step+step/2,y=Math.max(0,Math.min(B,cross.y)),v=hi-(y-24)/(B-48)*(hi-lo);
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

var HUE={USD:145,EUR:222,GBP:265,JPY:350,CHF:8,AUD:35,CAD:15,NZD:190,XAU:43,XAG:215};
function coins(p){return`<span class="coins">${[p.slice(0,3),p.slice(3)].map(c=>`<i style="background:linear-gradient(135deg,hsl(${HUE[c]} 75% 55%),hsl(${HUE[c]} 70% ${c==='XAG'?48:34}%))">${{USD:'$',EUR:'€',GBP:'£',JPY:'¥',CHF:'₣',AUD:'A$',CAD:'C$',NZD:'N$',XAU:'Au',XAG:'Ag'}[c]}</i>`).join('')}</span>`}
const group=p=>p.startsWith('X')?'metal':p.includes('USD')?'major':'cross';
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
[['all','All'],['major','Majors'],['cross','Crosses'],['metal','Metals']].forEach(([k,n],i)=>{const b=document.createElement('button');b.textContent=n;b.className=i?'':'on';b.onclick=()=>{$('list').dataset.c=k;$('cats').querySelectorAll('button').forEach(c=>c.className=c===b?'on':'')};$('cats').append(b)});
$('cats').insertAdjacentHTML('beforeend','<select aria-label="Sort"><option value="default">Sort</option><option value="pips">Net result</option><option value="rate">Win rate</option></select>');
$('cats').lastChild.onchange=e=>{sortBy=e.target.value;list(lastRows)};
function strength(){
  const sum={},n={};
  PAIRS.filter(p=>group(p)!=='metal').forEach(p=>{
    const v=live?mini[p]:DEMO?demo(p).m1.slice(-1440).map(c=>c.close):null;if(!v||v.length<2)return;
    const ch=(v.at(-1)/v[0]-1)*100;
    [[p.slice(0,3),ch],[p.slice(3),-ch]].forEach(([c,x])=>{sum[c]=(sum[c]||0)+x;n[c]=(n[c]||0)+1});
  });
  const a=Object.keys(sum).map(c=>[c,sum[c]/n[c]]).sort((x,y)=>y[1]-x[1]),max=Math.max(.01,...a.map(x=>Math.abs(x[1])));
  $('strength').innerHTML=`<h2>Currency strength</h2><p class="mut">${live?'Last 60 minutes':'Demo, last 24 hours'}, from the pairs in this app</p>`+(a.map(([c,v])=>`<div class="meter">${c}<span><i style="width:${50+v/max*48}%;background:var(--${v>=0?'up':'dn'})"></i></span><em class="${v>=0?'up':'dn'}">${v>=0?'+':''}${v.toFixed(2)}%</em></div>`).join('')||'<p class="mut">Waiting for data.</p>');
}
function sessions(){
  const d=new Date(),h=d.getUTCHours(),w=d.getUTCDay(),closed=w===6||(w===0&&h<21)||(w===5&&h>=22);
  $('sessions').innerHTML=`<h2>Trading sessions</h2><div class="sess">${[['Sydney',21,6],['Tokyo',0,9],['London',8,17],['New York',13,22]].map(([n,a,b])=>{const on=!closed&&(a<b?h>=a&&h<b:h>=a||h<b);return`<div class="${on?'open':''}">${n}<br>${on?'Open':'Closed'}</div>`}).join('')}</div><p class="mut" style="margin-top:8px">${closed?'Forex market is closed for the weekend.':'Approximate UTC session hours.'}</p>`;
}
sessions();setInterval(sessions,30000);
$('calc').innerHTML='<h2>Risk per signal</h2><div class="calc"><label class="mut">Amount you risk ($)<input id="risk" type="number" inputmode="decimal" min="0.01" step="0.5"></label><p class="mut" id="rrtext"></p></div><div id="lot"></div>';
function lot(){
  const k=riskUsd();$('rrtext').textContent=`Risk : Reward 1:${RR}. Stop loss ${cash(-k)}, target ${cash(k*RR)}.`;
  analysis();
}
function liveBox(){
  const box=$('livebox'),x=current;
  if(!x){box.innerHTML='<span class="mut">No running M1 signal for this pair.</span>';return}
  const k=riskUsd(),gap=Math.abs(x.entry-x.sl),goal=Math.abs(x.tp[0]-x.entry)/gap*k,now=pl(x,pair,price).pips;
  const head=`<b class="${cls(x.side)}">${esc(x.side)}</b> <span class="mut">M1 signal ${hm(x.time)}, shown on ${tf}</span>`;
  box.innerHTML=x.result!=='Running'?`${head}<b class="pl ${now>=0?'up':'dn'}">${label(x.result)} ${cash(now)}</b>`:
  `${head}<b class="pl ${now>=0?'up':'dn'}">${cash(now)} now</b><div class="gauge"><i style="left:${Math.max(0,Math.min(100,(now+k)/(goal+k)*100))}%"></i></div><div class="ends mut"><span>${cash(Math.max(0,now+k)).slice(1)} to stop</span><span>${cash(Math.max(0,goal-now)).slice(1)} more to target</span></div>`;
}
$('risk').value=riskUsd();
$('risk').oninput=e=>{const v=+e.target.value;if(v>0){prefs.risk=v;try{localStorage.setItem('nexora',JSON.stringify(prefs))}catch(_){}load()}};
const paintRisk=paint;paint=function(){paintRisk();liveBox()};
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
  const done=lastRows.filter(r=>r[0].result!=='Running').sort((a,b)=>(a[0].exitTime||a[0].time)-(b[0].exitTime||b[0].time));
  let gain=0,lost=0,w=0,l=0,sum=0,peak=0,dd=0,streak=0,worst=0;const hr=Array(24).fill(0),by={};
  done.forEach(r=>{const p=pl(...r).pips;if(p>0){gain+=p;w++;streak=0}else{lost-=p;l++;worst=Math.max(worst,++streak)}
    sum+=p;peak=Math.max(peak,sum);dd=Math.max(dd,peak-sum);hr[new Date(r[0].time*1000).getHours()]+=p;by[r[1]]=(by[r[1]]||0)+p});
  const k=(n,v,c='')=>`<div class="card"><span class="mut">${n}</span><b class="${c}">${v}</b></div>`;
  const max=Math.max(1,...hr.map(Math.abs)),top=Math.max(1,...Object.values(by).map(Math.abs));
  $('insights').innerHTML=`<h2>${live?'':'Demo '}insights, last 24 hours</h2><p class="mut" style="margin-bottom:10px">${done.length} closed signals. Past results do not predict future results. Spread is not included.</p>
  <div class="kpi">${k('Profit factor',lost?(gain/lost).toFixed(2):'--',gain>lost?'up':'dn')}${k('Average per signal',done.length?cash(sum/done.length):'--',sum>0?'up':'dn')}${k('Largest drawdown',cash(-dd),'dn')}${k('Longest losing streak',worst)}${k('Average win',w?cash(gain/w):'--','up')}${k('Average loss',l?cash(-lost/l):'--','dn')}</div>
  <div class="card"><h2>Result by signal hour</h2><div class="hours">${hr.map((v,i)=>`<span title="${i}:00 ${cash(v)}"><i style="${v>=0?'bottom':'top'}:50%;height:${Math.abs(v)/max*50}%;background:var(--${v>=0?'up':'dn'})"></i></span>`).join('')}</div><div class="ends mut"><span>00:00</span><span>12:00</span><span>23:00</span></div></div>
  <div class="card"><h2>Pair ranking</h2>${Object.entries(by).sort((a,c)=>c[1]-a[1]).map(([p,v])=>`<div class="meter" style="grid-template-columns:72px 1fr 62px">${p}<span><i style="width:${Math.abs(v)/top*100}%;background:var(--${v>=0?'up':'dn'})"></i></span><em class="${v>=0?'up':'dn'}">${cash(v)}</em></div>`).join('')}</div>
  <button class="on" style="width:100%" onclick="exportCsv()">Export signals (CSV)</button>`;
}
function exportCsv(){
  const rows=[['Data','Pair','Time (UTC)','Side','Entry','Stop','Target','Result','USD'],...lastRows.map(r=>{const x=r[0];return[live?'Live':'DEMO',r[1],new Date(x.time*1000).toISOString(),side(x),x.entry,x.sl,x.tp[0],label(x.result),pl(...r).pips.toFixed(2)]})];
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([rows.map(r=>r.join(',')).join('\n')],{type:'text/csv'}));a.download=`nexora-${live?'signals':'demo-signals'}.csv`;a.click();
}
const fb=document.createElement('button');fb.textContent='★';fb.setAttribute('aria-label','Favourites');
fb.onclick=()=>{$('list').dataset.c='fav';$('cats').querySelectorAll('button').forEach(c=>c.className=c===fb?'on':'')};
$('cats').insertBefore(fb,$('cats').lastChild);
const star=document.createElement('button');star.id='star';$('quote').append(star);
const paintStar=()=>{const on=prefs.fav.includes(pair);star.textContent=on?'★':'☆';star.setAttribute('aria-label',on?'Remove favourite':'Add favourite')};
star.onclick=()=>{prefs.fav=prefs.fav.includes(pair)?prefs.fav.filter(p=>p!==pair):[...prefs.fav,pair];store();paintStar();list(lastRows)};
const listPro=list;
list=function(rows){listPro(rows);[...$('list').children].forEach(t=>t.dataset.fav=prefs.fav.includes(t.querySelector('b').textContent)?1:0);paintStar();insights()};

const K=[];for(let i=0,p=40;i<34;i++){const o=p;p+=Math.sin(i*1.7)*5+(i<20?-.9:2.1);K.push([o,p,Math.max(o,p)+3+i%3,Math.min(o,p)-3-i%4])}
function story(ms){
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
  if(t<4){const x=shown*bw+4,f=g.createLinearGradient(x-40,0,x,0);f.addColorStop(0,'#2456e600');f.addColorStop(1,'#2456e644');g.fillStyle=f;g.fillRect(x-40,0,40,h);g.fillStyle='#2456e6';g.fillRect(x,0,2,h);pill(4,12,'Scanning M1 candles','#2456e6')}
  else if(t<6){for(let i=0;i<10;i++){const on=(t-4)/1.6*10>i;g.fillStyle=on?'#2456e6':'#cfd8ec';g.beginPath();g.arc(w/2-108+i*24,40,on?9:7,0,7);g.fill()}pill(4,12,'AI models checking','#7446e8')}
  else{const u=Math.min(1,(t-6)/1.2),last=K[K.length-1][1],e=Y(last),risk=(hi-lo)*.09,x=K.length*bw+4;
    const sl=Y(last-risk),tp=e+(Y(last+risk*3)-e)*u;
    g.fillStyle='#0a8f6326';g.fillRect(x-30,tp,w,e-tp);g.fillStyle='#d63b5226';g.fillRect(x-30,e,w,(sl-e)*u);
    g.fillStyle='#2456e6';g.fillRect(x-30,e,w,1.5);
    pill(R+2,e,'Entry','#2456e6');if(u>.9){pill(R+2,Math.max(32,tp),'Target +$3','#0a8f63');pill(R+2,sl+4,'Stop -$1','#d63b52')}
    pill(x-bw*8,e-2,'BUY signal','#0a8f63');pill(4,12,'Example signal','#0e1b33')}
}
requestAnimationFrame(story);

var vp=0;
function stats(p){
  const v=live?mini[p]:DEMO?demo(p).m1.slice(-60).map(c=>c.close):null;if(!v||v.length<22)return null;
  const ema=n=>v.reduce((e,c)=>e+(c-e)*2/(n+1),v[0]);
  let up=0,dn=0;v.slice(-15).forEach((c,i,a)=>{if(i){const d=c-a[i-1];d>0?up+=d:dn-=d}});
  return{rsi:up+dn?Math.round(up/(up+dn)*100):50,trend:ema(9)>ema(21)?'Up':'Down',hi:Math.max(...v),lo:Math.min(...v),last:v.at(-1),move:(v.at(-1)-v.at(-11))/v.at(-11)*100};
}
function analysis(){
  const a=stats(pair);if(!a){$('lot').innerHTML='<p class="mut">Market analysis is waiting for M1 data.</p>';return}
  const k=(n,v,c='')=>`<div><span class="mut">${n}</span><b class="${c}" style="display:block;font-size:18px">${v}</b></div>`;
  $('lot').innerHTML=`<h2>${live?'':'Demo '}market analysis, M1</h2><div class="calc">${k('Trend (EMA 9/21)',a.trend,a.trend==='Up'?'up':'dn')}${k('RSI 14 (simple)',a.rsi+(a.rsi>70?' overbought':a.rsi<30?' oversold':''))}${k('Resistance (60 min)',a.hi.toFixed(DP(a.hi)))}${k('Support (60 min)',a.lo.toFixed(DP(a.lo)))}${k('10-minute move',(a.move>=0?'+':'')+a.move.toFixed(3)+'%',a.move>=0?'up':'dn')}</div>`;
}
// Zoom around the touched point, in both directions
const chartEl=$('chart');
function zoomAt(f,x,y){
  const len=shown.c.length,w=chartEl.clientWidth-62-(shown.x?66:0),old=view.count,frac=Math.max(0,Math.min(1,x/w));
  const start=Math.max(0,len-Math.round(view.off)-old),idx=start+frac*old;
  view.count=Math.round(Math.max(10,Math.min(600,old*f)));
  view.off=len-(idx-frac*view.count+view.count);paint();
}
const pts=new Map();let mode=null,origin,carry=0;
chartEl.onpointerdown=e=>{
  const p=at(e);pts.set(e.pointerId,p);try{chartEl.setPointerCapture(e.pointerId)}catch(_){}
  clearTimeout(hold);origin=p;cross=null;mode=p.x>chartEl.clientWidth-64?'axis':'pan';
  if(pts.size===1&&mode==='pan')hold=setTimeout(()=>{mode='cross';cross=origin;paint()},350);
};
chartEl.onpointermove=e=>{
  const prev=pts.get(e.pointerId);if(!prev)return;
  const before=[...pts.values()],p=at(e);pts.set(e.pointerId,p);
  if(Math.hypot(p.x-origin.x,p.y-origin.y)>8)clearTimeout(hold);
  if(pts.size===2){
    clearTimeout(hold);mode='pinch';cross=null;const now=[...pts.values()],gap=(a,k)=>Math.abs(a[0][k]-a[1][k]);
    const mx=(now[0].x+now[1].x)/2,my=(now[0].y+now[1].y)/2;
    if(gap(before,'y')>40&&gap(now,'y')>40)vz=Math.max(.1,Math.min(10,vz*gap(before,'y')/gap(now,'y')));
    if(gap(before,'x')>20&&gap(now,'x')>20){carry=(carry||1)*gap(before,'x')/gap(now,'x');if(Math.abs(Math.round(view.count*carry)-view.count)>=1){zoomAt(carry,mx,my);carry=1;return}}
    paint();return;
  }
  if(mode==='cross'){cross=p;paint()}
  else if(mode==='axis'){vz=Math.max(.1,Math.min(10,vz*Math.exp((p.y-prev.y)*.008)));paint()}
  else if(mode==='pan'){view.off+=(p.x-prev.x)/((chartEl.clientWidth-62)/view.count);if(vz!==1||view.count<50)vp+=(p.y-prev.y)/(chartEl.clientHeight-70);paint()}
};
chartEl.onpointerup=chartEl.onpointercancel=e=>{clearTimeout(hold);pts.delete(e.pointerId);if(!pts.size){mode=null;if(cross){cross=null;paint()}}else mode=null};
chartEl.onwheel=e=>{e.preventDefault();const p=at(e);zoomAt(e.deltaY>0?1.15:.87,p.x,p.y)};
// Chat: the backend combines all AI models; no model names are shown
PAGES.chat='Chat';ICONS.chat='<path d="M4 5h16v11H9l-5 4z"/>';
const talk=[];
function say(text,who){const d=document.createElement('div');d.className='msg '+who;d.textContent=text;$('msgs').append(d);$('msgs').scrollTop=1e9;return d}
function localReply(q){
  const bn=/[\u0980-\u09FF]/.test(q),t=q.toLowerCase(),T=(b,e)=>bn?b:e;
  const p=PAIRS.find(x=>t.includes(x.toLowerCase()))||(/gold|সোনা|গোল্ড/.test(t)?'XAUUSD':$('cpair').value);
  if(/full|report|পূর্ণ|রিপোর্ট/.test(t))return report(p,bn);
  if(/scan|all pairs|সব পেয়ার|স্ক্যান/.test(t))return T('সব পেয়ার (M1): ','All pairs (M1):')+'\n'+PAIRS.map(x=>{const a=stats(x);return a?`${x}: ${a.trend}, RSI ${a.rsi}`:''}).join('\n');
  if(/running|চলমান|চলছে/.test(t)){const r=lastRows.filter(r=>r[0].result==='Running');return r.length?r.map(r=>`${r[1]} ${r[0].side} ${cash(pl(...r).pips)}`).join('\n'):T('এখন কোনো সিগন্যাল চলছে না।','No signals are running.')}
  if(/result|today|profit|loss|আজ|লাভ|লস|ফলাফল/.test(t)){const m=summary(lastRows);return T(`গত ২৪ ঘণ্টায় ${m.n}টি সিগন্যাল: লাভ ${m.win}, লস ${m.loss}, চলছে ${m.run}। মোট ${cash(m.pips)}।`,`Last 24 hours: ${m.n} signals, ${m.win} profit, ${m.loss} loss, ${m.run} running. Net ${cash(m.pips)}.`)}
  if(/risk|stop|target|1:3|রিস্ক|ঝুঁকি|টার্গেট|স্টপ/.test(t))return T(`1:3 মানে ${cash(riskUsd())} ঝুঁকিতে লক্ষ্য ${cash(3*riskUsd())}। না হারতে অন্তত ২৫% সিগন্যাল জিততে হয়, spread ধরলে আরও বেশি। যে টাকা হারানোর সামর্থ্য নেই তা ঝুঁকিতে রাখবেন না।`,`1:3 means risking $1 to aim for $3. You need more than 25% wins to break even, more with spread. Only risk money you can afford to lose.`);
  const a=stats(p);
  if(a&&(PAIRS.some(x=>t.includes(x.toLowerCase()))||/trend|rsi|signal|analy|market|buy|sell|gold|support|সিগন্যাল|ট্রেন্ড|বাজার|মার্কেট|সোনা|গোল্ড|বিশ্লেষণ|কিনব|বেচব/.test(t)))return T(`${p} (M1): ট্রেন্ড ${a.trend==='Up'?'ঊর্ধ্বমুখী':'নিম্নমুখী'}, RSI ${a.rsi}, support ${a.lo.toFixed(DP(a.lo))}, resistance ${a.hi.toFixed(DP(a.hi))}। এটা বিশ্লেষণ, ট্রেড করার নিশ্চয়তা নয়।`,`${p} (M1): trend ${a.trend}, RSI ${a.rsi}, support ${a.lo.toFixed(DP(a.lo))}, resistance ${a.hi.toFixed(DP(a.hi))}. This is analysis, not a guarantee.`);
  if(/candle|ক্যান্ডেল/.test(t))return T('ক্যান্ডেল একটি সময়ের শুরুর, শেষের, সর্বোচ্চ ও সর্বনিম্ন দাম দেখায়। সবুজ মানে দাম বেড়েছে, লাল মানে কমেছে।','A candle shows open, close, high and low. Green closed higher, red closed lower.');
  return T('আমি শুধু ট্রেডিং নিয়ে সাহায্য করি। যেমন: EURUSD ট্রেন্ড, আজকের ফলাফল, রিস্ক বা ক্যান্ডেল।','I only help with trading. Try: EURUSD trend, today’s results, risk, or candles.');
}
async function send(text){
  const q=(text||$('ask').value).trim();if(!q||$('go').disabled)return;$('ask').value='';say(q,'me');$('go').disabled=true;const wait=say('','ai typing');
  let a;
  if(live){try{const r=await fetch('/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:q,pair:$('cpair').value,tf,history:talk.slice(-10)}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw 0;a=String((await r.json()).reply);talk.push({role:'user',content:q},{role:'assistant',content:a})}catch(e){a='AI chat is unavailable. Check the /chat backend.'}}
  else a=DEMO?localReply(q):'AI chat is offline.';
  wait.classList.remove('typing');wait.textContent=a;$('go').disabled=false;$('msgs').scrollTop=1e9;
}
$('cpair').innerHTML=PAIRS.map(p=>`<option>${p}</option>`).join('');$('cpair').value=pair;
$('go').onclick=()=>send();$('ask').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)send()};
['Full report','Scan all pairs','Running signals','Today’s results','Explain risk 1:3','Gold analysis'].forEach(q=>{const b=document.createElement('button');b.textContent=q;b.onclick=()=>send(q);$('quick').append(b)});
const note=()=>$('chatnote').textContent=live?'One combined answer from the connected AI models. Trading topics only. Not financial advice.':'Demo helper with built-in answers. AI models are not connected. Trading topics only.';
note();setInterval(note,5000);

[['Gemini','Google AI Studio'],['GPT-OSS','Groq (OpenAI open model)'],['DeepSeek','OpenRouter free model'],['Qwen','Groq'],['Llama','Cloudflare Workers AI'],['Mistral','OpenRouter or NVIDIA NIM'],['Nemotron','NVIDIA NIM'],['Command','Cohere trial key'],['GLM','Cloudflare or OpenRouter'],['Gemma','Google AI Studio']].forEach(([n,v],i)=>{AI[i].name=n;AI[i].via=v});
const baseOpen=openAI;openAI=function(i){baseOpen(i);if(AI[i])$('info').insertAdjacentHTML('beforeend',`<p class="mut">Planned provider: ${AI[i].via}. Free limits and models change, so check before use.</p>`)};
var ind={ema:1,bands:0,levels:1,rsi:0};
[['ema','EMA'],['bands','Bollinger'],['levels','S/R'],['rsi','RSI']].forEach(([k,n])=>{const b=document.createElement('button');b.textContent=n;b.className=ind[k]?'on':'';b.onclick=()=>{ind[k]^=1;b.className=ind[k]?'on':'';paint()};$('inds').append(b)});
const paintInd=paint;
paint=function(){
  paintInd();const el=$('chart'),small=$('rsi');small.hidden=!ind.rsi;if(!scale||!el.clientWidth)return;
  const {hi,lo,B,R,step,part}=scale,c=shown.c,first=c.indexOf(part[0]),d=devicePixelRatio||1;if(first<0)return;
  const g=el.getContext('2d'),Y=v=>24+(hi-v)/(hi-lo||1)*(B-48);
  g.save();g.beginPath();g.rect(0,0,R,B);g.clip();
  if(ind.levels){[[Math.max(...part.map(k=>k.high)),'R','#d63b52'],[Math.min(...part.map(k=>k.low)),'S','#0a8f63']].forEach(([v,n,col])=>{g.strokeStyle=col;g.setLineDash([6,4]);g.beginPath();g.moveTo(0,Y(v));g.lineTo(R,Y(v));g.stroke();g.fillStyle=col;g.fillText(n,4,Y(v)-3)});g.setLineDash([])}
  if(ind.bands)[2,0,-2].forEach(m=>{g.strokeStyle='#7446e899';g.beginPath();part.forEach((_,i)=>{const a=c.slice(Math.max(0,first+i-19),first+i+1).map(k=>k.close),mean=a.reduce((x,y)=>x+y,0)/a.length,dev=Math.sqrt(a.reduce((x,y)=>x+(y-mean)**2,0)/a.length);g[i?'lineTo':'moveTo'](i*step+step/2,Y(mean+m*dev))});g.stroke()});
  g.restore();
  if(!ind.rsi)return;
  const w=small.clientWidth,h=small.clientHeight;small.width=w*d;small.height=h*d;const q=small.getContext('2d');q.scale(d,d);
  const y=v=>h-4-v/100*(h-8);q.font='10px sans-serif';
  [30,70].forEach(v=>{q.fillStyle='#e6ebf4';q.fillRect(0,y(v),R,1);q.fillStyle='#5f6e8a';q.fillText(v,R+4,y(v)+3)});
  q.fillText('RSI 14',4,10);q.strokeStyle='#2456e6';q.lineWidth=1.5;q.beginPath();
  part.forEach((_,i)=>{let u=0,n=0;for(let j=Math.max(1,first+i-13);j<=first+i;j++){const x=c[j].close-c[j-1].close;x>0?u+=x:n-=x}q[i?'lineTo':'moveTo'](i*step+step/2,y(u+n?u/(u+n)*100:50))});q.stroke();
};
function report(p,bn){
  const m1=demo(p).m1,lines=[1,5,15].map(n=>{const v=candlesFor(m1.slice(-1440),n).slice(-30).map(k=>k.close),avg=v.slice(-9).reduce((a,b)=>a+b,0)/9,long=v.slice(-21).reduce((a,b)=>a+b,0)/21;return`M${n}: ${avg>long?(bn?'ঊর্ধ্বমুখী':'Up'):(bn?'নিম্নমুখী':'Down')}`});
  const a=stats(p),x=demo(p).signals.filter(x=>x.result==='Running').at(-1),f=v=>v.toFixed(DP(v));
  return`${p} ${bn?'ডেমো রিপোর্ট':'demo report'}\n${lines.join('\n')}\nRSI ${a.rsi}\nSupport ${f(a.lo)}\nResistance ${f(a.hi)}\n${x?`${x.side}: Entry ${f(x.entry)}, Stop ${f(x.sl)}, Target ${f(x.tp[0])}`:(bn?'চলমান সিগন্যাল নেই।':'No running signal.')}\n${bn?'শুধু বিশ্লেষণ, নিশ্চয়তা নয়।':'Analysis only, not a guarantee.'}`;
}
function scanner(){
  $('scanner').innerHTML=`<h2>Forex market scanner</h2><p class="mut">${live?'':'Demo, '}1-minute trend and RSI. Tap a pair to analyze.</p>`+PAIRS.map(p=>{const a=stats(p);return a?`<button class="scan" onclick="pair='${p}';focus=null;go('chart')"><span>${coins(p)} <b>${p}</b></span><span class="${a.trend==='Up'?'up':'dn'}"><b>${a.trend}</b></span><span class="mut">RSI ${a.rsi}</span></button>`:''}).join('');
}
const listScan=list;list=function(r){listScan(r);scanner()};

function pickBar(){const p=$('cpair').value;$('pickbtn').innerHTML=`${coins(p)}<span><b>${p}</b><br><span class="mut">Market being analyzed</span></span><span>Change ▾</span>`}
function showPicker(open){
  $('picker').hidden=!open;$('pickbtn').setAttribute('aria-expanded',open);if(!open)return;
  $('picker').innerHTML=PAIRS.map(p=>{const a=stats(p);return`<button data-v="${p}" class="${p===$('cpair').value?'sel':''}">${coins(p)}<b>${p}</b><small class="${a?a.trend==='Up'?'up':'dn':'mut'}">${a?`${a.trend} · RSI ${a.rsi}`:'No data'}</small></button>`}).join('');
}
$('pickbtn').onclick=()=>showPicker($('picker').hidden);
$('picker').onclick=e=>{const b=e.target.closest('button');if(!b)return;$('cpair').value=b.dataset.v;pickBar();showPicker(false)};
pickBar();
function card(p){
  const a=stats(p);if(!a)return;
  const v=live?mini[p]:demo(p).m1.slice(-60).map(c=>c.close),pts=v.map((y,i)=>`${i},${(52-(y-a.lo)/(a.hi-a.lo||1)*48).toFixed(1)}`).join(' ');
  const k=(n,val,c='')=>`<div><b class="${c}">${val}</b>${n}</div>`,d=document.createElement('div');d.className='msg ai rich';
  d.innerHTML=`<div class="rep">${coins(p)} <b>${p}</b> <span class="mut">${live?'':'demo, '}last 60 minutes</span><svg class="${a.move>=0?'up':'dn'}" viewBox="0 0 ${v.length-1} 56" preserveAspectRatio="none"><polygon points="0,56 ${pts} ${v.length-1},56"/><polyline points="${pts}" vector-effect="non-scaling-stroke"/></svg><div class="stats">${k('Trend',a.trend,a.trend==='Up'?'up':'dn')}${k('RSI',a.rsi)}${k('10 min',a.move.toFixed(3)+'%',a.move>=0?'up':'dn')}${k('Support',a.lo.toFixed(DP(a.lo)))}${k('Price',a.last.toFixed(DP(a.last)))}${k('Resistance',a.hi.toFixed(DP(a.hi)))}</div><button>Open ${p} chart</button></div>`;
  d.querySelector('button').onclick=()=>{pair=p;focus=null;go('chart')};$('msgs').append(d);d.scrollIntoView({block:'nearest'});
}
const plainSend=send;
send=async function(text){
  const q=(text||$('ask').value).trim();if(!q||$('go').disabled)return;
  showPicker(false);document.querySelector('.chatbox').classList.add('talking');
  await plainSend(q);
  const named=PAIRS.find(p=>q.toUpperCase().includes(p))||(/gold|সোনা/i.test(q)?'XAUUSD':null);
  if((live||DEMO)&&!/scan|স্ক্যান/i.test(q)&&(named||/report|analysis|trend|বিশ্লেষণ|রিপোর্ট|ট্রেন্ড/i.test(q))){card(named||$('cpair').value);pickBar()}
};
say('Hello. Choose a market above, then ask or tap a box below.','ai');

let aiN=60,aiOff=0,aiKey='',aiSet='',aiAt=0;
const emaS=(v,n)=>{let e=v[0];return v.map(x=>e+=(x-e)*2/(n+1))};
const roll=(a,n,f)=>a.map((_,i)=>f(a.slice(Math.max(0,i-n+1),i+1)));
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
function aiPaint(){
  const el=$('aic'),c=shown.c,w=el.clientWidth,h=el.clientHeight;if(!w||c.length<30)return;
  if(aiKey!==pair+tf){aiKey=pair+tf;aiN=60;aiOff=0}
  const cl=c.map(k=>k.close),tail=cl.slice(-31);
  const er=Math.abs(tail[30]-tail[0])/(tail.slice(1).reduce((t,v,i)=>t+Math.abs(v-tail[i]),0)||1);
  const rg=c.map(k=>k.high-k.low),vr=mean(rg.slice(-10))/(mean(rg.slice(-60))||1);
  const set=vr>1.25?'break':er>.3?'trend':er<.12?'flat':'range';
  if(set!==aiSet){aiSet=set;aiAt=performance.now()}
  const over=[],osc=[],checks=[],last=cl.at(-1);
  const rsi=c.map((_,i)=>{let u=0,d=0;for(let j=Math.max(1,i-13);j<=i;j++){const x=cl[j]-cl[j-1];x>0?u+=x:d-=x}return u+d?u/(u+d)*100:50});
  const mid=roll(cl,20,mean),dev=roll(cl,20,a=>{const m=mean(a);return Math.sqrt(mean(a.map(x=>(x-m)**2)))});
  const check=(name,v)=>checks.push([name,v]);
  let title,why,names;
  if(set==='trend'){
    const a=emaS(cl,9),b=emaS(cl,21),z=emaS(cl,50),m=emaS(cl,12).map((v,i)=>v-emaS(cl,26)[i]),sg=emaS(m,9);
    over.push([a,'#2456e6'],[b,'#d98a3d'],[z,'#7446e8']);osc.push([m,'#2456e6'],[sg,'#d98a3d']);
    title='Trending market';why='Price is moving in one direction, so averages and MACD are used.';names=['EMA 9','EMA 21','EMA 50','MACD'];
    check('EMA 9 against EMA 21',Math.sign(a.at(-1)-b.at(-1)));check('Price against EMA 50',Math.sign(last-z.at(-1)));check('MACD against signal line',Math.sign(m.at(-1)-sg.at(-1)));
  }else if(set==='break'){
    const hi=roll(c,20,a=>Math.max(...a.map(k=>k.high))),lo=roll(c,20,a=>Math.min(...a.map(k=>k.low))),atr=roll(rg,14,mean),e=emaS(cl,21);
    over.push([hi,'#d63b52'],[lo,'#0a8f63'],[e,'#2456e6']);osc.push([atr,'#7446e8']);
    title='Volatility expanding';why='Candles are larger than usual, so the price channel and ATR are used.';names=['Donchian 20','EMA 21','ATR 14'];
    check('Price against channel middle',Math.sign(last-(hi.at(-1)+lo.at(-1))/2));check('Price against EMA 21',Math.sign(last-e.at(-1)));check('10-candle momentum',Math.sign(last-cl.at(-11)));
  }else{
    over.push([mid.map((v,i)=>v+2*dev[i]),'#7446e8'],[mid,'#8ea0c4'],[mid.map((v,i)=>v-2*dev[i]),'#7446e8']);
    const flat=set==='flat',st=c.map((k,i)=>{const a=c.slice(Math.max(0,i-13),i+1),l=Math.min(...a.map(x=>x.low)),u=Math.max(...a.map(x=>x.high));return u>l?(k.close-l)/(u-l)*100:50}),o=flat?st:rsi;
    osc.push([o,'#2456e6']);title=flat?'Sideways market':'Ranging market';why='No clear trend, so bands and an oscillator look for stretched prices.';names=['Bollinger 20',flat?'Stochastic 14':'RSI 14'];
    check('Price within bands (low favours BUY)',last<mid.at(-1)-dev.at(-1)?1:last>mid.at(-1)+dev.at(-1)?-1:0);check(flat?'Stochastic extreme':'RSI extreme',o.at(-1)<(flat?20:35)?1:o.at(-1)>(flat?80:65)?-1:0);check('Last 3 candles',Math.sign(last-cl.at(-4)));
  }
  const score=checks.reduce((t,x)=>t+x[1],0),view_=score>=2?'BUY bias':score<=-2?'SELL bias':'No clear bias';
  $('aimode').textContent=(live?'Rule-based auto analysis. AI models do not choose these tools yet.':'Demo: tools are chosen by built-in rules. AI models are not connected.');
  const tags=names.map(n=>`<span>${n}</span>`).join('');if($('aitags').dataset.v!==tags){$('aitags').dataset.v=tags;$('aitags').innerHTML=tags}
  $('aiwhy').innerHTML=`<b class="pl ${score>=2?'up':score<=-2?'dn':'mut'}" style="font-size:22px">${view_}</b><p class="mut">${title}. ${why}</p>`+checks.map(([n,v])=>`<div class="chk"><span>${n}</span><b class="${v>0?'up':v<0?'dn':'mut'}">${v>0?'Up':v<0?'Down':'Neutral'}</b></div>`).join('')+(current?`<p class="mut">M1 signal is ${side(current)}: ${score*(side(current)==='BUY'?1:-1)>=2?'this check agrees.':'not confirmed by this check.'}</p>`:'');
  const d=devicePixelRatio||1;el.width=w*d;el.height=h*d;const g=el.getContext('2d');g.scale(d,d);g.font='10px sans-serif';
  aiOff=Math.max(0,Math.min(aiOff,c.length-10));
  const end=c.length-Math.round(aiOff),first=Math.max(0,end-aiN),part=c.slice(first,end),R=w-58,H=h*.72,step=R/aiN;
  const hi=Math.max(...part.map(k=>k.high)),lo=Math.min(...part.map(k=>k.low)),Y=v=>10+(hi-v)/(hi-lo||1)*(H-20),X=i=>i*step+step/2;
  for(let i=0;i<5;i++){const v=lo+(hi-lo)*i/4;g.fillStyle='#e6ebf4';g.fillRect(0,Y(v),R,1);g.fillStyle='#5f6e8a';g.fillText(v.toFixed(DP(v)),R+4,Y(v)+3)}
  const line=(arr,col,f)=>{g.strokeStyle=col;g.lineWidth=1.4;g.beginPath();arr.slice(first,end).forEach((v,i)=>g[i?'lineTo':'moveTo'](X(i),f(v)));g.stroke()};
  g.save();g.beginPath();g.rect(0,0,R,H);g.clip();
  part.forEach((k,i)=>candle(g,k.close>=k.open,X(i),Y(k.high),Y(k.low),Y(Math.max(k.open,k.close)),step*.7,Math.max(1,Math.abs(Y(k.open)-Y(k.close)))));
  over.forEach(([a,col])=>line(a,col,Y));
  if(current)[[current.entry,'#2456e6'],[current.sl,'#d63b52'],[current.tp[0],'#0a8f63']].forEach(([v,col])=>{g.fillStyle=col;for(let x=0;x<R;x+=9)g.fillRect(x,Y(v),5,1)});
  g.restore();
  const vals=osc.flatMap(o=>o[0].slice(first,end)),fixed=set==='range'||set==='flat',a=fixed?0:Math.min(...vals),b=fixed?100:Math.max(...vals),Z=v=>h-18-(v-a)/(b-a||1)*(h-H-30);
  g.fillStyle='#d5ddef';g.fillRect(0,H+4,w,1);osc.forEach(([arr,col])=>line(arr,col,Z));
  g.fillStyle='#5f6e8a';g.fillText(names.at(-1),4,H+16);g.fillText(hm(part[0].time),0,h-4);g.fillText(hm(part.at(-1).time),R-28,h-4);
  const u=(performance.now()-aiAt)/1400;if(u<1){g.fillStyle='#2456e622';g.fillRect(u*R-40,0,40,h);g.fillStyle='#2456e6';g.fillRect(u*R,0,2,h);requestAnimationFrame(aiPaint)}
}
const paintAi=paint;paint=function(){paintAi();aiPaint()};
const ap=new Map(),ae=$('aic');
ae.onpointerdown=e=>{ap.set(e.pointerId,e.clientX);try{ae.setPointerCapture(e.pointerId)}catch(_){}};
ae.onpointerup=ae.onpointercancel=e=>ap.delete(e.pointerId);
function aiZoom(f,cx){const x=Math.max(0,Math.min(1,(cx-ae.getBoundingClientRect().left)/(ae.clientWidth-58))),len=shown.c.length,idx=len-aiOff-aiN+x*aiN;aiN=Math.round(Math.max(15,Math.min(300,aiN*f)));aiOff=len-idx-(1-x)*aiN;aiPaint()}
ae.onpointermove=e=>{if(!ap.has(e.pointerId))return;const old=[...ap.values()],prev=ap.get(e.pointerId);ap.set(e.pointerId,e.clientX);
  if(ap.size===2){const n=[...ap.values()],a=Math.abs(old[0]-old[1]),b=Math.abs(n[0]-n[1]),f=a/b;if(a>20&&b>20&&Math.abs(f-1)*aiN>.5)aiZoom(f,(n[0]+n[1])/2);else ap.set(e.pointerId,prev)}
  else{aiOff+=(e.clientX-prev)/((ae.clientWidth-58)/aiN);aiPaint()}};
ae.onwheel=e=>{e.preventDefault();aiZoom(e.deltaY>0?1.15:.87,e.clientX)};
ae.ondblclick=()=>{aiN=60;aiOff=0;aiPaint()};
$('aifull').onclick=()=>{const on=$('aiwrap').classList.toggle('max');$('aifull').textContent=on?'Close':'Full screen';aiPaint()};
addEventListener('hashchange',()=>{[['aiwrap','aifull'],['wrap','full']].forEach(([a,b])=>{$(a).classList.remove('max');$(b).textContent='Full screen'})});
;
const sample=i=>{const n=Math.floor(Date.now()/60000),v=['BUY','WAIT','SELL','WAIT'][(i+n)%4];return{vote:v,confidence:55+(i*7+n)%35,reason:`Sample: ${WHY[i]} ${v==='WAIT'?'is not clear yet':'leans '+v}.`}};
opinions=function(){
  if(live||!DEMO)return'<p class="mut">Waiting for the backend.</p>';
  const all=AI.map((a,i)=>sample(i)),n=k=>all.filter(x=>x.vote===k).length,top=['BUY','SELL','WAIT'].find(k=>n(k)>=6);
  return`<p><b>Consensus: ${top||'No clear majority'}</b><br><span class="mut">BUY ${n('BUY')}, SELL ${n('SELL')}, WAIT ${n('WAIT')}. Demo sample, not real AI analysis.</span></p>`+AI.map((a,i)=>{const x=all[i];return`<div class="vote" onclick="openAI(${i})"><div class="row" style="border:0;padding:0"><b>${esc(a.name)}</b><b class="${cls(x.vote)}">${x.vote} ${x.confidence}%</b></div><div class="bar ${cls(x.vote)}"><i style="width:${x.confidence}%"></i></div><span class="mut">${esc(x.reason)}</span></div>`}).join('');
};
const baseAI=openAI;
openAI=function(i){
  baseAI(i);
  if(current||live||!DEMO||!AI[i])return;
  const x=sample(i),p=$('info').lastElementChild;
  p.innerHTML=`${pair} (demo sample): <b class="${cls(x.vote)}">${x.vote} ${x.confidence}%</b><br>${esc(x.reason)}`;
};
const baseTrade=openTrade;
openTrade=function(n,t){baseTrade(n,t);setTimeout(()=>$('wrap').scrollIntoView({behavior:still?'auto':'smooth'}),300)};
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
const baseHero=hero;
hero=function(rows){
  baseHero(rows);
  const tag=live?'':'Demo: ';
  const open=rows.filter(r=>r[0].result==='Running').sort((a,b)=>b[0].time-a[0].time);
  window.runCount=open.length;
  $('board').innerHTML=`<div class="ph"><h2>${tag}running trades (${open.length})</h2><button id="snd" onclick="toggleSound()">${prefs.sound?'Alert sound on':'Alert sound off'}</button></div>`+(open.slice(0,5).map(([x,p,px])=>{
    const k=Math.max(0,Math.min(100,(px-x.sl)/(x.tp[0]-x.sl)*100)),m=pl(x,p,px).pips,f=v=>Number(v).toFixed(DP(v));
    return`<button class="trade" onclick="openTrade('${p}',${Number(x.time)})"><span class="top"><b><span class="${cls(x.side)}">${side(x)}</span> ${p}</b><b class="${m>=0?'up':'dn'}">${cash(m)} open</b></span><span class="track"><i style="left:${k}%"></i></span><span class="foot"><span>SL ${f(x.sl)}</span><span>Entry ${f(x.entry)}</span><span>TP ${f(x.tp[0])}</span></span></button>`}).join('')||'<p class="mut">No running trades. New signals appear here.</p>')+(open.length>5?'<p class="mut">Latest 5 shown. See History for all.</p>':'');
  const net=PAIRS.map(p=>{const m=summary(rows.filter(r=>r[1]===p));return{p,v:m.pips,n:m.n}}).filter(a=>a.n).sort((a,b)=>b.v-a.v),max=Math.max(1,...net.map(a=>Math.abs(a.v)));
  $('rank').innerHTML=`<div class="ph"><h2>${tag}market ranking, 24h</h2></div><p class="mut">Net result including running trades. Past results do not predict future results.</p>`+net.map(a=>`<button class="rk ${a.v>=0?'up':'dn'}" onclick="pair='${a.p}';focus=null;go('chart')"><b>${a.p}</b><span><i style="width:${Math.abs(a.v)/max*100}%"></i></span><em>${cash(a.v)}</em></button>`).join('');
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
settings=function(){
  const sw=(k,list,def)=>`<div class="sw">${list.map(([n,c])=>`<button aria-label="${n}" title="${n}" class="${(prefs[k]||def)===c?'sel':''}" style="background:${c}" onclick="pick('${k}','${c}')"></button>`).join('')}</div>`;
  $('info').innerHTML=`<h2>Settings</h2><p class="mut">Theme</p><div class="themes">${Object.entries(THEMES).map(([n,t])=>`<button class="${!prefs.custom&&(prefs.theme||'Cobalt')===n?'on':''}" onclick="pick('theme','${n}')"><i style="background:linear-gradient(135deg,${t[0]},${t[1]})"></i>${n}</button>`).join('')}</div><p class="mut">Your own accent colour <input type="color" value="${prefs.custom||'#2456e6'}" onchange="pick('custom',this.value)"></p><p class="mut">Rising candle</p>${sw('cu',UP,'#0b9b6b')}<p class="mut">Falling candle</p>${sw('cd',DOWN,'#e0455a')}<p class="mut">Signal alert sound</p><div class="ctl">${[false,true].map(v=>`<button class="${prefs.sound===v?'on':''}" onclick="prefs.sound=${v};store();settings()">${v?'On':'Off'}</button>`).join('')}</div>`;
  if(!$('sheet').open)$('sheet').showModal();
};
theme();
;
$('history').insertAdjacentHTML('afterbegin','<div class="card" id="perf"></div>');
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
  const v=rows.filter(r=>r[0].result!=='Running').sort((a,b)=>(a[0].exitTime||a[0].time)-(b[0].exitTime||b[0].time)).map(r=>pl(...r).pips);
  let sum=0,peak=0,dd=0,streak=0,worst=0,won=0,lost=0,wins=0;
  const eq=[0,...v.map(m=>{sum+=m;peak=Math.max(peak,sum);dd=Math.max(dd,peak-sum);if(m>0){won+=m;wins++;streak=0}else{lost-=m;worst=Math.max(worst,++streak)}return sum})];
  const lo=Math.min(...eq),hi=Math.max(...eq),pts=eq.map((y,i)=>(i/Math.max(1,eq.length-1)*300).toFixed(1)+','+(104-(y-lo)/(hi-lo||1)*96).toFixed(1)).join(' ');
  $('perf').innerHTML=`<h2>${live?'':'Demo '}performance, 24h</h2>`+(v.length?`<svg id="eq" class="${sum>=0?'up':'dn'}" viewBox="0 0 300 110" preserveAspectRatio="none"><polyline points="${pts}"/></svg><div class="kp"><div><b>${Math.round(wins/v.length*100)}%</b>Win rate of ${v.length} closed</div><div><b>${lost?(won/lost).toFixed(2):'--'}</b>Profit factor</div><div><b>${cash(-dd)}</b>Largest drawdown</div><div><b>${worst}</b>Longest losing run</div></div><p class="mut">Spread and slippage not included. Past results do not predict future results.</p>`:'<p class="mut">No closed signals yet.</p>');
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
  alertPulse(`${live?'':'Demo '}price alert: ${hit.p} reached ${hit.v}`);
},2000);
addEventListener('hashchange',drawAlerts);
drawAlerts();load();
;
story=function(ms){
  if(!still)requestAnimationFrame(story);
  const el=$('story'),w=el.clientWidth,h=el.clientHeight;if(!w){if(still)setTimeout(()=>story(0),500);return}
  const d=Math.min(2,devicePixelRatio||1);if(el.width!==Math.round(w*d)||el.height!==Math.round(h*d)){el.width=w*d;el.height=h*d}
  const g=el.getContext('2d'),t=still?5:ms/1000,u=(t%7)/7,step=u<.5?0:u<.75?1:2,A=prefs.a1||'#2456e6';
  g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);g.textAlign='left';
  const R=w*.66,n=22,sw=(R-16)/n,mid=h*.55;
  g.fillStyle='#e6ebf5';for(let y=50;y<h-24;y+=34)g.fillRect(8,y,w-16,1);
  const price=i=>mid-Math.sin(i*.42)*32-Math.sin(i*1.13)*13-(i-n/2)*1.8;
  const scan=8+Math.min(1,u/.5)*(R-16);
  for(let i=0;i<n;i++){const x=8+i*sw+sw/2,o=price(i),c=price(i+1),up=c<o;g.globalAlpha=x<=scan?1:.28;candle(g,up,x,Math.min(o,c)-9,Math.max(o,c)+9,Math.min(o,c),sw*.62,Math.max(3,Math.abs(o-c)))}
  g.globalAlpha=1;
  if(!step){const f=g.createLinearGradient(scan-36,0,scan,0);f.addColorStop(0,A+'00');f.addColorStop(1,A+'40');g.fillStyle=f;g.fillRect(scan-36,42,36,h-68);g.fillStyle=A;g.fillRect(scan,42,2,h-68)}
  const cx=w*.83,cy=mid,r=Math.min(30,w*.085);
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5+t*.25,x=cx+Math.cos(a)*r*1.7,y=cy+Math.sin(a)*r*2.4;
    g.strokeStyle=A+'45';g.lineWidth=1;g.beginPath();g.moveTo(cx,cy);g.lineTo(x,y);g.stroke();
    const k=(t*.8+i*.1)%1;g.fillStyle=A;g.beginPath();g.arc(x+(cx-x)*k,y+(cy-y)*k,1.8,0,7);g.fill();
    g.fillStyle=step&&u>.5+i*.022?'#0b9b6b':'#fff';g.strokeStyle=A;g.beginPath();g.arc(x,y,4.5,0,7);g.fill();g.stroke();
  }
  for(let i=0;i<3;i++){const k=(t*.6+i/3)%1;g.fillStyle=A;g.beginPath();g.arc(scan+(cx-scan)*k,mid+Math.sin(k*9)*9*(1-k),2.4,0,7);g.fill()}
  g.fillStyle=A;g.shadowColor=A;g.shadowBlur=18+Math.sin(t*4)*6;g.beginPath();for(let i=0;i<6;i++){const a=i*Math.PI/3-Math.PI/2;g.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r)}g.fill();g.shadowBlur=0;
  g.fillStyle='#fff';g.textAlign='center';g.font='800 17px sans-serif';g.fillText('AI',cx,cy+6);g.textAlign='left';
  g.fillStyle='#14213d';g.font='800 12px sans-serif';g.fillText([`Scanning ${PAIRS[Math.floor(t/7)%PAIRS.length]} on M1`,'10 AI slots checking','Signal setup found'][step],12,24);
  g.fillStyle='#5d6b87';g.font='10px sans-serif';g.fillText('Illustration, not a live signal',12,h-9);
  if(step===2){const x=8+(n-1)*sw,y=price(n-1);g.fillStyle='#0b9b6b';g.beginPath();g.arc(x,y,5+Math.sin(t*8)*1.5,0,7);g.fill();g.fillRect(x-48,y-34,48,20);g.fillStyle='#fff';g.font='800 11px sans-serif';g.fillText('BUY',x-35,y-20)}
  document.querySelectorAll('.steps span').forEach((e,i)=>e.classList.toggle('on',i===step));
};
(()=>{
// Account on this device only. Swap these storage calls for your server API later.
const read=()=>{try{return JSON.parse(localStorage.getItem('nexora-users'))||{}}catch(e){return{}}};
const write=u=>localStorage.setItem('nexora-users',JSON.stringify(u));
const session=()=>{try{const m=localStorage.getItem('nexora-session');return read()[m]?m:''}catch(e){return''}};
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function hash(pass,salt){
  const e=new TextEncoder(),key=await crypto.subtle.importKey('raw',e.encode(pass),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:e.encode(salt),iterations:150000,hash:'SHA-256'},key,256));
}
const original=$('me').firstElementChild.src,baseProfile=profile;
const avatar=()=>{const m=session();$('me').firstElementChild.src=m&&read()[m].photo||original};
let signup=false;
profile=function(){
  baseProfile();
  const m=session(),info=$('info');
  if(!m){
    info.insertAdjacentHTML('afterbegin',`<form class="auth" id="auth" novalidate><h2>${signup?'Create your Nexora account':'Log in to Nexora'}</h2><div class="tabs"><button type="button" class="${signup?'':'on'}" data-s="0">Log in</button><button type="button" class="${signup?'on':''}" data-s="1">Sign up</button></div><input id="em" type="email" autocomplete="username" placeholder="Gmail address"><input id="pw" type="password" autocomplete="${signup?'new':'current'}-password" placeholder="Nexora password, 8+ characters">${signup?'<input id="pw2" type="password" autocomplete="new-password" placeholder="Repeat password">':''}<p class="mut">Choose a new password. Do not use your Gmail password. The account is saved on this device only.</p><p id="authmsg" role="alert"></p><button class="on">${signup?'Sign up':'Log in'}</button></form>`);
    info.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{signup=b.dataset.s==='1';profile()});
    $('auth').onsubmit=submit;
    return;
  }
  const img=info.querySelector('.who img');if(img)img.src=read()[m].photo||original;
  info.insertAdjacentHTML('afterbegin',`<p style="text-align:center">Signed in as <b>${esc(m)}</b></p><label class="pick">Upload your photo<input id="ph" type="file" accept="image/*" hidden></label><p id="authmsg" role="alert"></p>`);
  info.insertAdjacentHTML('beforeend','<button id="out" style="width:100%;margin-top:12px">Log out</button>');
  $('out').onclick=()=>{localStorage.removeItem('nexora-session');avatar();profile()};
  $('ph').onchange=upload;
};
async function submit(e){
  e.preventDefault();
  const m=$('em').value.trim().toLowerCase(),p=$('pw').value,say=t=>$('authmsg').textContent=t;
  if(!/^[a-z0-9._+-]+@gmail\.com$/.test(m))return say('Enter a valid @gmail.com address.');
  if(p.length<8)return say('Password needs at least 8 characters.');
  if(!window.crypto?.subtle)return say('Open the app over https to use accounts.');
  try{
    const users=read();
    if(signup){
      if(users[m])return say('This account already exists. Log in instead.');
      if(p!==$('pw2').value)return say('Passwords do not match.');
      const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
      users[m]={salt,hash:await hash(p,salt),photo:''};write(users);
    }else if(!users[m]||await hash(p,users[m].salt)!==users[m].hash)return say('Wrong Gmail or password.');
    localStorage.setItem('nexora-session',m);avatar();profile();
  }catch(err){say('This browser could not save the account.')}
}
async function upload(e){
  const f=e.target.files[0];if(!f)return;
  try{
    const img=new Image(),url=URL.createObjectURL(f);img.src=url;await img.decode();
    const c=document.createElement('canvas'),q=Math.min(img.width,img.height);c.width=c.height=320;
    c.getContext('2d').drawImage(img,(img.width-q)/2,(img.height-q)/2,q,q,0,0,320,320);URL.revokeObjectURL(url);
    const users=read();users[session()].photo=c.toDataURL('image/jpeg',.85);write(users);avatar();profile();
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
