'use strict';
/**
 * page.js - the phone remote's page: one self-contained HTML document (no outside requests; the token travels in
 * the query string and the X-Ogni-Token header). It polls /api/state and posts the buttons to /api/<action>.
 */
const HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>Ogni</title>
<style>
:root{--bg:#05070b;--card:#0e131b;--edge:#1f2834;--text:#eef3fa;--dim:#8794a6;--red:#ef2b2d;--blue:#81c4ff;--ok:#38d27a;--warn:#ffb020}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:radial-gradient(120% 60% at 50% -10%,#16233a 0%,var(--bg) 60%);color:var(--text);
 font:15px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:10px;padding:14px 16px;background:#05070bd9;backdrop-filter:blur(10px);border-bottom:1px solid var(--edge)}
h1{margin:0;font-size:20px;letter-spacing:.18em;font-weight:800}
.stripe{width:28px;height:4px;border-radius:2px;background:linear-gradient(90deg,var(--blue) 0 33%,#16588e 33% 66%,var(--red) 66%)}
.pill{margin-left:auto;font-size:12px;padding:4px 10px;border-radius:99px;border:1px solid var(--edge);color:var(--dim);max-width:55%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pill.ok{color:var(--ok);border-color:#1f5f3c}.pill.warn{color:var(--warn);border-color:#5f4a1f}
nav{display:flex;gap:6px;padding:10px 16px 0;overflow-x:auto}
nav button{flex:none;background:none;border:1px solid var(--edge);color:var(--dim);padding:8px 14px;border-radius:99px;font-weight:600}
nav button.on{color:var(--text);border-color:var(--red);box-shadow:inset 0 -2px 0 var(--red)}
main{padding:12px 16px 120px;max-width:640px;margin:0 auto}
section{display:none}section.on{display:block}
.card{background:linear-gradient(180deg,#121924,#0b1017);border:1px solid var(--edge);border-radius:14px;padding:14px;margin:12px 0}
.card h2{margin:0 0 10px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--dim)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.fx{text-align:left;background:#ffffff08;border:1px solid var(--edge);border-radius:12px;color:var(--text);padding:12px}
.fx b{display:block;font-size:15px}.fx span{font-size:12px;color:var(--dim)}
.fx.on{border-color:var(--red);background:linear-gradient(90deg,#ef2b2d33,#ef2b2d05)}
.fx[disabled]{opacity:.4}
.seg{display:flex;background:#00000066;border:1px solid var(--edge);border-radius:10px;padding:3px;margin:8px 0}
.seg button{flex:1;background:none;border:0;color:var(--dim);padding:9px 4px;border-radius:8px;font-weight:600}
.seg button.on{color:var(--text);background:#ffffff14;box-shadow:inset 0 -2px 0 var(--red)}
label.k{display:block;font-size:12px;color:var(--dim);margin-top:10px}
.go{position:fixed;left:0;right:0;bottom:0;display:flex;gap:10px;padding:12px 16px calc(12px + env(safe-area-inset-bottom));background:#05070bf0;border-top:1px solid var(--edge)}
.go button{flex:1;padding:16px;border-radius:14px;font-size:17px;font-weight:800;letter-spacing:.06em;border:1px solid var(--edge)}
#start{background:linear-gradient(180deg,#ef2b2d,#a8101c);color:#fff;border-color:#ff6b6d}
#start[disabled]{background:#1b212b;color:var(--dim);border-color:var(--edge)}
#stop{background:#1b212b;color:var(--text)}
.note{font-size:13px;color:var(--dim);margin:6px 0 0;min-height:18px}
.row{display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid #ffffff0d}
.row:last-child{border:0}.row .t{flex:1}.row .t small{display:block;color:var(--dim);font-size:12px}
.b{background:#ffffff10;border:1px solid var(--edge);color:var(--text);border-radius:9px;padding:8px 10px;font-weight:600}
.b.red{border-color:var(--red)}.b.ok{border-color:#1f5f3c;color:var(--ok)}.b.dim{color:var(--dim)}
.tag{font-size:11px;padding:2px 7px;border-radius:99px;border:1px solid var(--edge);color:var(--dim)}
.tag.seen{color:var(--ok);border-color:#1f5f3c}.tag.none,.tag.noise{color:var(--warn);border-color:#5f4a1f}
.check{display:flex;gap:8px;font-size:14px;padding:3px 0}.check i{font-style:normal;width:18px}
.ask{border:1px solid var(--red);border-radius:12px;padding:12px;margin:10px 0;background:#ef2b2d14}
.ask .grid{grid-template-columns:1fr 1fr 1fr}
canvas{width:100%;height:120px;display:block;border-radius:10px;background:#00000066}
a{color:var(--blue)}
.lit{box-shadow:0 0 0 2px var(--red) inset}
.trk{border:2px solid var(--red);border-radius:14px;padding:14px;margin:12px 0;background:linear-gradient(180deg,#2a0b0e,#12070a)}
.trk b{display:block;letter-spacing:.08em;margin-bottom:8px}.trk p{margin:6px 0;font-size:14px}.trk .ru{color:#ffd2d4}
.trk .grid{margin-top:12px}.band{background:#ef2b2d22;border:1px solid var(--red);border-radius:12px;padding:10px 12px;margin:12px 0;font-size:14px}
</style></head><body>
<header><div class="stripe"></div><h1>OGNI</h1><div id="pill" class="pill">connecting...</div></header>
<nav><button data-p="show" class="on">Show</button><button data-p="lights">Lights</button><button data-p="welcome">Welcome</button><button data-p="car">Car</button></nav>
<main>
<section id="show" class="on">
 <div id="track"></div>
 <div class="card"><h2>Effect</h2><div id="fx" class="grid"></div></div>
 <div class="card"><h2>How</h2>
  <label class="k">Speed</label><div class="seg" data-k="speed"><button data-v="slow">Slow</button><button data-v="normal">Normal</button><button data-v="fast">Fast</button></div>
  <label class="k">Length</label><div class="seg" data-k="seconds"><button data-v="15">15 s</button><button data-v="30">30 s</button><button data-v="60">60 s</button></div>
  <label class="k">Headlamp LED brightness</label><div class="seg" data-k="pwm"><button data-v="20">20%</button><button data-v="40">40%</button><button data-v="60">60%</button><button data-v="80">80%</button><button data-v="100">100%</button></div>
 </div>
 <p class="note" id="note"></p>
</section>
<section id="lights">
 <div id="ask"></div>
 <div class="card"><h2>Test each light once</h2><p class="note">A test lights one lamp for 2 seconds. Watch the car, then say what you saw. Headlamp LED channels and rear lights join the shows only once seen lit.</p><div id="lamps"></div></div>
</section>
<section id="welcome">
 <div class="card"><h2>Welcome light</h2><p class="note">Ogni reads the headlamps' welcome light from their coding, keeps every read as a backup and shows it. It never writes coding: export the data and write it with BimmerCode or E-Sys.</p>
 <button class="b red" id="wread">Read from the car</button>
 <div id="wl"></div></div>
</section>
<section id="car">
 <div class="card"><h2>May Ogni light the lamps?</h2><div id="checks"></div></div>
 <div class="card"><h2>Light units</h2><div id="units"></div><button class="b" id="scan">Scan again</button></div>
</section>
</main>
<div class="go"><button id="start">START</button><button id="stop">STOP</button></div>
<script>
const T=new URLSearchParams(location.search).get('t')||'';
let S=null,pick={},busy=false;
const $=(id)=>document.getElementById(id);
const esc=(s)=>String(s==null?'':s).replace(/[&<>"']/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(p,body){
 const r=await fetch('/api/'+p+'?t='+encodeURIComponent(T),{method:body?'POST':'GET',headers:{'X-Ogni-Token':T,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 if(!r.ok)throw new Error(await r.text());return r.json();
}
async function act(name,body){if(busy)return;busy=true;try{const r=await api(name,body||{});if(r&&r.ok===false)toast(r.error);}catch(e){toast(e.message)}busy=false;poll();}
function toast(m){if(m)$('note').textContent=m}
document.querySelectorAll('nav button').forEach((b)=>b.onclick=()=>{document.querySelectorAll('nav button,section').forEach((x)=>x.classList.remove('on'));b.classList.add('on');$(b.dataset.p).classList.add('on');});
document.querySelectorAll('.seg').forEach((s)=>s.querySelectorAll('button').forEach((b)=>b.onclick=()=>{const v=s.dataset.k==='speed'?b.dataset.v:Number(b.dataset.v);pick[s.dataset.k]=v;act('prefs',{[s.dataset.k]:v});}));
$('start').onclick=()=>act('start',Object.assign({},S&&S.prefs,pick));
$('stop').onclick=()=>act('stop');
$('scan').onclick=()=>act('scan');
$('wread').onclick=()=>act('welcomeread');
function render(){
 if(!S)return;
 const run=S.running,why=S.why;
 const p=$('pill');p.textContent=run?(run==='show'?'Show running':'Testing'):why||'Ready';p.className='pill '+(run?'ok':why?'warn':'ok');
 $('note').textContent=S.note||'';
 const tr=S.track||{};
 $('track').innerHTML=tr.on&&!tr.accepted&&!run?'<div class="trk"><b>TRACK MODE: CLOSED TRACKS ONLY</b>'+
  '<p>Shows run while the car drives, on the high beam, fog and cornering lights only: never the headlamp LEDs, brake lights or indicators. Using it on public roads is not acceptable: it confuses and dazzles other road users and breaks traffic rules. Whoever switches it on takes full responsibility for what follows.</p>'+
  '<p class="ru">Режим трека: только закрытые трассы. Шоу работает на ходу, только на дальнем, противотуманках и подсветке поворотов: без светодиодов фар, стоп-сигналов и поворотников. Использовать его на дорогах общего пользования недопустимо: он сбивает с толку и слепит других участников движения и нарушает правила. Кто его включает, сам несёт полную ответственность за последствия.</p>'+
  '<div class="grid"><button class="b red" id="tok">I accept / Принимаю</button><button class="b" id="toff">Track mode off</button></div></div>'
  :tr.active?'<div class="band"><b>TRACK MODE</b> · closed tracks only · '+esc((tr.lamps||[]).join(', '))+'</div>':'';
 if($('tok'))$('tok').onclick=()=>act('trackaccept',{from:'phone'});
 if($('toff'))$('toff').onclick=()=>act('trackoff');
 const prefs=Object.assign({},S.prefs,pick);
 $('fx').innerHTML=S.effects.map((e)=>'<button class="fx'+(prefs.effect===e.id?' on':'')+'" data-id="'+esc(e.id)+'"'+(e.why?' disabled':'')+'><b>'+esc(e.name)+'</b><span>'+esc(e.why||e.blurb)+'</span></button>').join('');
 $('fx').querySelectorAll('.fx').forEach((b)=>b.onclick=()=>{pick.effect=b.dataset.id;act('prefs',{effect:b.dataset.id});});
 document.querySelectorAll('.seg').forEach((s)=>s.querySelectorAll('button').forEach((b)=>b.classList.toggle('on',String(prefs[s.dataset.k])===b.dataset.v)));
 $('start').disabled=!!run||!!why;$('stop').disabled=!run;
 const lit=new Set(S.lit||[]);
 $('lamps').innerHTML=S.lamps.length?S.lamps.map((l)=>'<div class="row'+(lit.has(l.id)?' lit':'')+'"><div class="t">'+esc(l.label)+'<small>'+esc(l.unit)+(l.showable?'':' · test only')+'</small></div><span class="tag '+esc(l.result||'')+'">'+esc(l.result||'not tested')+'</span><button class="b" data-t="'+esc(l.id)+'"'+(run||S.testWhy?' disabled':'')+'>Test</button></div>').join(''):'<p class="note">No light unit found yet: open Car and scan.</p>';
 $('lamps').querySelectorAll('[data-t]').forEach((b)=>b.onclick=()=>act('test',{id:b.dataset.t}));
 const a=S.ask;
 $('ask').innerHTML=a?'<div class="ask"><b>What did you see? '+esc(a.label)+'</b><div class="grid" style="margin-top:10px"><button class="b ok" data-r="seen">Lit</button><button class="b" data-r="none">Nothing</button><button class="b dim" data-r="noise">Odd / noise</button></div></div>':'';
 $('ask').querySelectorAll('[data-r]').forEach((b)=>b.onclick=()=>act('mark',{id:a.id,r:b.dataset.r}));
 $('checks').innerHTML=S.checks.map((c)=>'<div class="check"><i>'+(c[1]?'✓':'✗')+'</i>'+esc(c[0])+'</div>').join('');
 const sc=S.scan;
 $('units').innerHTML=sc?(sc.units.map((u)=>'<div class="row"><div class="t">'+esc(u.name)+'<small>0x'+esc(u.addr)+' · '+(u.support==='car'?'driven on a car before':'from BMW data, not yet on a car')+'</small></div></div>').join('')+(sc.others||[]).map((u)=>'<div class="row"><div class="t">'+esc(u.name)+'<small>0x'+esc(u.addr)+' · '+esc(u.index)+' · not driven by Ogni</small></div></div>').join('')+(sc.fnRead?'<p class="note">Body controller light functions: '+esc(sc.fnRead)+'</p>':'')):'<p class="note">Not scanned yet.</p>';
 const w=S.welcome||{};
 $('wl').innerHTML=['L','R'].map((s)=>{const x=w[s];if(!x)return '';return '<div class="row"><div class="t">'+(s==='L'?'Left':'Right')+' headlamp'+(x.unit?' · '+esc(x.unit):'')+'<small>'+(x.error?esc(x.error):esc(x.seqs+' sequences, '+(x.lengthMs/1000).toFixed(1)+' s · read '+x.when))+'</small></div>'+(x.error?'':'<a class="b" href="/api/export?side='+s+'&t='+encodeURIComponent(T)+'">Export</a>')+'</div>';}).join('')||'<p class="note">Not read yet.</p>';
}
async function poll(){try{S=await api('state');render();}catch(e){$('pill').textContent='No connection';$('pill').className='pill warn';}}
poll();setInterval(poll,800);
</script></body></html>`;

module.exports = { html: () => HTML };
