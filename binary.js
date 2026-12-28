// Loaded before app.js. Binary mode reuses every Forex screen; only the signal data and wording differ.
const BIN=(()=>{try{return localStorage.getItem('nx-mode')==='bin'}catch(e){return false}})();
const SD=s=>BIN?({BUY:'UP',SELL:'DOWN'}[s]||s):s;
let binNotes={};
const BTF={M1:1,M3:3,M5:5,M15:15,H1:60};
const toSide=v=>({UP:'BUY',DOWN:'SELL',SKIP:'WAIT'}[v]||v);
async function binBook(){
  const d=await (await fetch('/binary',{signal:AbortSignal.timeout(8000)})).json(),book={};
  binNotes=d.notes||{};
  for(const s of d.signals)(book[s.pair]=book[s.pair]||[]).push({bin:true,tf:s.tf,time:s.time,side:toSide(s.side),
    entry:s.entry||0,sl:s.entry||0,tp:[s.exit||s.entry||0],why:s.why,source:'Binary, 1 candle',
    result:{WIN:'TP1',LOSS:'SL',DRAW:'Draw'}[s.result]||s.result,exitTime:s.result==='Running'?null:s.time+BTF[s.tf]*60,
    votes:s.votes.map(v=>({...v,vote:toSide(v.vote)}))});
  return book;
}
addEventListener('DOMContentLoaded',()=>{
  document.head.insertAdjacentHTML('beforeend','<style>#modes{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px}#modes button{padding:14px;border-radius:16px;font:inherit;font-weight:800}#modes small{display:block;font-weight:400}'+(BIN?'#rr,#calc{display:none}':'')+'</style>');
  document.querySelector('#home').insertAdjacentHTML('afterbegin',`<div id="modes"><button data-m="fx" class="${BIN?'':'on'}">Forex<small>Entry, stop, target</small></button><button data-m="bin" class="${BIN?'on':''}">Binary<small>UP / DOWN, 1 candle</small></button></div>`);
  document.querySelector('#modes').onclick=e=>{const b=e.target.closest('button');if(!b)return;try{localStorage.setItem('nx-mode',b.dataset.m)}catch(_){}location.reload()};
  if(BIN){document.querySelector('#intro h2').textContent='AI Binary Analyzer';
    document.querySelectorAll('header small').forEach(n=>n.textContent='AI Binary Analyzer')}
});
