import {Clock} from './time.mjs';
import {paintSurface} from './paint.mjs';
import {installAudio} from './audio.mjs';
const $=id=>document.getElementById(id);
const {paintings,station}=await (await fetch('room.json')).json();
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const surface=paintSurface($('canvas'));
const now=()=>Math.floor(performance.now());
const clock=new Clock(0,now(),!reduced.matches);
let current, loaded, branch, timer, visible=true, issue=0, synced=false;
const elapsed=()=>synced?Date.now():clock.at(now());
const pad=x=>String(x).padStart(2,'0');
function refresh(){
  clearTimeout(timer);
  $('motion').textContent=clock.running?'Pause motion':'Play motion';
  if(!loaded||!visible||document.hidden)return;
  const ms=elapsed();
  surface.draw(ms,branch);
  const t=Math.floor((ms%(loaded.durationMs||86400000))/1000);
  const label=(synced?'UTC phase  ':'Local  ')+(t>=3600?pad(Math.floor(t/3600))+':':'')+pad(Math.floor(t/60)%60)+':'+pad(t%60);
  if($('time').textContent!==label)$('time').textContent=label;
  if(clock.running)timer=setTimeout(refresh,Math.max(1,Math.ceil(1000/Math.min(24,loaded.hz))));
}
function hold(ms) {
  synced=false;clock.seek(ms,now());clock.play(false,now());refresh();
}
function updateAddress(){
  if(!current)return;
  const p=new URLSearchParams({scene:current.id});
  if(branch)p.set('branch',branch);
  if(synced)p.set('utc','1');else p.set('at',String(elapsed()));
  history.replaceState(null,'','#'+p);
}
async function choose(id,options=new URLSearchParams()){
  const entry=paintings.find(p=>p.id===id)||paintings[0];
  const ticket=++issue;
  $('scene').value=entry.id;$('notice').textContent='Opening '+entry.title+'…';
  try {
    const next=await surface.select(entry.id);
    if(!next||issue!==ticket)return;
    current=entry;loaded=next;
    const list=$('branch');
    list.replaceChildren(...loaded.branches.map(b=>new Option(b,b)));
    branch=loaded.branches.includes(options.get('branch'))?options.get('branch'):loaded.branches[0];
    $('history').hidden=!branch;
    if(branch)list.value=branch;
    $('markers').hidden=!branch;
    const labels=entry.id==='kipinakoski'?['02:18 · Stream','03:20 · Stream','11:30 · Fire']:['02:18 · Wake','03:20 · Water','11:30 · Lights'];
    [...$('markers').children].forEach((el,i)=>el.textContent=labels[i]);
    $('title').textContent=entry.title;
    $('description').textContent=entry.caption;
    $('canvas').setAttribute('aria-label',entry.caption);$('notice').textContent='';
    if(options.has('at') && /^\d{1,13}$/.test(options.get('at')))clock.seek(+options.get('at'),now());
    else if(!synced)clock.seek(entry.atMs,now());
    synced=options.get('utc')==='1'&&clock.running;
    updateAddress();refresh();
  } catch {
    if(issue!==ticket)return;
    $('notice').textContent='This edition is unavailable. Try another painting.';
    if(current)$('scene').value=current.id;
  }
}
$('motion').onclick=()=>{
  if(synced){clock.seek(elapsed(),now());synced=false;}
  clock.play(!clock.running,now());updateAddress();refresh();
};
$('sync').onclick=()=>{synced=true;clock.play(true,now());updateAddress();refresh();};
$('expand').onclick=async()=>{
  try{await $('screen').requestFullscreen();}catch{$('notice').textContent='Full screen is unavailable here.';}
};
$('branch').onchange=e=>{branch=e.target.value;refresh();updateAddress();};
$('scene').onchange=e=>choose(e.target.value,new URLSearchParams(synced?'utc=1':''));
for(const b of $('markers').children)b.onclick=()=>{hold(Number(b.dataset.time));updateAddress();};
for(const entry of paintings)$('scene').add(new Option(entry.title,entry.id));
installAudio({provider:$('provider'),visit:$('visit'),connect:$('connect'),sound:$('sound'),file:$('file'),status:$('audio-state')},station);
function init(){
  const params=new URLSearchParams(location.hash.slice(1));
  choose(params.get('scene'),params);
}
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh();}).observe($('screen'));
document.addEventListener('visibilitychange',refresh);
reduced.onchange=()=>{if(reduced.matches)hold(elapsed());};
window.addEventListener('hashchange',init);
init();
