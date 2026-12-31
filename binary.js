// Loaded before app.js. Binary mode reuses every Forex screen; only the signal data and wording differ.
const BIN=true,ENG='ultra'; // Binary with AI only
const SD=s=>BIN?({BUY:'UP',SELL:'DOWN'}[s]||s):s;
let binNotes={};
const BTF={M1:1,M2:2,M3:3,M5:5,M10:10,M15:15,H1:60};
const toSide=v=>({UP:'BUY',DOWN:'SELL',SKIP:'WAIT'}[v]||v);
async function binBook(){
  const d=await (await fetch('/binary',{signal:AbortSignal.timeout(8000)})).json(),book={};
  binNotes=d.notes||{};window.skew=d.now-Date.now()/1000;
  for(const s of d.signals.filter(s=>(s.engine||'ultra')===ENG))(book[s.pair]=book[s.pair]||[]).push({bin:true,tf:s.tf,time:s.time,side:toSide(s.side),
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
    document.getElementById('htitle').textContent='Super signals, last 24 hours';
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
    el.innerHTML=`<div><i>${win?'✓':'✗'}</i><h1>${win?'PROFIT':'LOSS'}</h1><p>${pair} · ${SD(x.side)}${x.tf?' · '+x.tf:''}</p><small>Last 24h: ${w} won · ${same.length-w} lost</small><em>Past results do not guarantee future results</em></div>`;
    el.onclick=()=>el.remove();document.body.append(el);setTimeout(()=>el.remove(),6000);
  }
}
