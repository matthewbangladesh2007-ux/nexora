const $=i=>document.getElementById(i);
const esc=v=>String(v??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const col=v=>v>0?'up':v<0?'dn':'';
const table=(h,rows)=>'<tr>'+h.map(x=>`<th>${x}</th>`).join('')+'</tr>'+(rows.join('')||`<tr><td colspan="${h.length}">এখনো কিছু নেই</td></tr>`);
const row=a=>'<tr>'+a.map(x=>`<td>${x}</td>`).join('')+'</tr>';
function chart(c,t){
  const g=$('cv').getContext('2d');g.clearRect(0,0,720,420);g.font='15px system-ui';
  if(!c.length){g.fillStyle='#93a7c4';g.fillText('ডেটার অপেক্ষায়',300,210);return}
  const lines=t?[['Entry',t.entry,'#e3b650'],['SL',t.sl,'#ef6a6f'],['TP1',t.tp1,'#35c28f'],['TP2',t.tp2,'#35c28f']]:[];
  const all=c.flatMap(k=>[k.h,k.l]).concat(lines.map(l=>l[1])),lo=Math.min(...all),hi=Math.max(...all);
  const y=p=>400-(p-lo)/(hi-lo||1)*380,w=620/c.length;
  c.forEach((k,i)=>{const x=i*w+w/2;g.fillStyle=g.strokeStyle=k.c>=k.o?'#35c28f':'#ef6a6f';
    g.beginPath();g.moveTo(x,y(k.h));g.lineTo(x,y(k.l));g.stroke();
    g.fillRect(x-w*.35,Math.min(y(k.o),y(k.c)),w*.7,Math.max(1,Math.abs(y(k.o)-y(k.c))))});
  lines.concat([['Now',c.at(-1).c,'#eaf0f8']]).forEach(([n,p,color])=>{g.strokeStyle=g.fillStyle=color;g.setLineDash([6,4]);
    g.beginPath();g.moveTo(0,y(p));g.lineTo(625,y(p));g.stroke();g.setLineDash([]);g.fillText(n,630,y(p)+5)});
}
async function load(){
  try{
    const s=await (await fetch('/api/state')).json();
    if(!$('sym').options.length)$('sym').innerHTML=s.symbols.map(x=>`<option>${esc(x)}</option>`).join('');
    const sym=$('sym').value,open=s.trades.filter(t=>t.result==='OPEN');
    $('note').textContent=s.note;
    $('age').textContent=sym in s.age?`M15, ডেটা ${Math.round(s.age[sym]/60)} মিনিট আগের`:'';
    chart(await (await fetch('/api/candles?s='+encodeURIComponent(sym))).json(),open.find(t=>t.symbol===sym));
    const f=(t,v)=>v==null?'-':v.toFixed(t.digits);
    $('open').innerHTML=open.map(t=>`<div class="t ${t.side}"><div class="r"><b>${t.symbol} ${t.side}</b><b class="${col(t.usd)}">${t.pips??'-'} pips | $${t.usd??'-'}</b></div>
      <div class="r"><span>Entry ${f(t,t.entry)}</span><span>Now ${f(t,t.price)}</span></div>
      <div class="r"><span class="dn">SL ${f(t,t.tp1_t?t.entry:t.sl)}</span><span class="up">TP1 ${f(t,t.tp1)}${t.tp1_t?' ✓':''}</span><span class="up">TP2 ${f(t,t.tp2)}</span></div>
      <small>${esc(t.votes)}</small></div>`).join('')||'<small>কোনো running trade নেই। সেটআপ পেলে নিজে থেকেই আসবে।</small>';
    $('daily').innerHTML=table(['Date','Pair','Signals','Win','Loss','BE','Net pips','Net $'],
      s.daily.map(d=>row([d.day,d.symbol,d.signals,d.wins,d.losses,d.be,d.pips,`<span class="${col(d.usd)}">${d.usd}</span>`])));
    $('hist').innerHTML=table(['Time','Pair','Side','Entry','Exit','Result','$'],
      s.trades.map(t=>row([new Date(t.t*1000).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}),t.symbol,t.side,f(t,t.entry),f(t,t.exit),t.result,t.usd??'-'])));
    $('ai').innerHTML=table(['Model','Status','Vote','Reason'],s.ai.map(a=>row([a.name,esc(a.status),a.vote,esc(a.reason)])));
  }catch(e){$('note').textContent='Server সাড়া দিচ্ছে না। একটু অপেক্ষা করুন বা Render Logs দেখুন।'}
}
$('sym').onchange=load;load();setInterval(load,10000);
