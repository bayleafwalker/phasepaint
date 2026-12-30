import {publication} from './figure.mjs';
import {Clock} from './time.mjs';
import {paintSurface} from './paint.mjs';
const $=id=>document.getElementById(id);
const local=()=>Math.floor(performance.now());
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const clock=new Clock(2000,local(),!reduced.matches);
const surface=paintSurface($('art'));
let cue,position=0,sceneReady=false,visible=true,timer,route,selected='last-ferry';
const digit=n=>String(n).padStart(2,'0');

const {score,load}=await publication('runs/views.json').catch(error=>{
  $('status').textContent='The talk could not open. Check the recording files.';
  throw error;
});
const figure=document.createElement('phase-figure');
figure.addEventListener('ready',()=>{$('status').textContent='Simulation · 100 ms samples';});
figure.addEventListener('unavailable',()=>{$('status').textContent='Recording unavailable';});
function move(delta) {
  const next=score.cues[position+delta]; if(next)location.hash=next.id;
}
for(const [i,c] of score.cues.entries()){
  const a=document.createElement('a');
  a.href='#'+c.id;a.textContent=digit(i+1)+'   '+(c.label||c.heading);
  $('tabs').append(a);
}
function display() {
  const requested=location.hash.slice(1)||score.start;
  position=score.cues.findIndex(c=>c.id===requested);
  if(position<0) {location.replace('#'+score.start);return;}
  cue=score.cues[position];
  $('prev').disabled=position===0;
  $('next').disabled=position===score.cues.length-1;
  $('heading').textContent=cue.heading;
  $('caption').textContent=cue.caption;
  $('number').textContent=digit(position+1)+' of '+digit(score.cues.length);
  $('open').href='figure.html#'+cue.id;
  $('status').textContent='Opening recording…';
  for(const [i,a] of [...$('tabs').children].entries()) {
    if(i===position)a.setAttribute('aria-current','step');else a.removeAttribute('aria-current');
  }
  figure.setAttribute('view',cue.id);
  if(!figure.isConnected)$('table').append(figure);
  draw();
}
function draw(){
  clearTimeout(timer);
  $('motion').textContent=clock.running?'Pause painting':'Play painting';
  if(!cue||document.hidden||!visible)return;
  const ms=clock.at(local());
  if(sceneReady)surface.draw(ms);
  if(!$('drawing-panel').hidden&&route) route.drawScene($('sketch'),route.example,cue.drawing,ms);
  if(clock.running)timer=setTimeout(draw,42);
}
async function selectPainting(id){
  selected=id;
  $('notice').textContent='Opening…';
  try {
    const scene=await surface.select(id);
    if(!scene)return;
    $('notice').textContent='';
    $('art').setAttribute('aria-label',$('painting').selectedOptions[0].textContent);
    sceneReady=true;draw();
  }catch{if(selected===id)$('notice').textContent='This painting is unavailable. The recording still works.';}
}
async function panel(drawing){
  $('counts').setAttribute('aria-pressed',String(!drawing));
  $('drawing').setAttribute('aria-pressed',String(drawing));
  $('drawing-panel').hidden=!drawing;$('table').hidden=drawing;
  if(drawing&&!route){
    try{
      const [{drawScene},{example}]=await Promise.all([import('../studio/reader.mjs'),import('../studio/example.mjs')]);
      route={drawScene,example};
    }catch{ $('sketch').textContent='Drawing unavailable.'; }
  }
  draw();
}
$('drawing').onclick=()=>panel(true);$('counts').onclick=()=>panel(false);
$('prev').onclick=()=>move(-1);$('next').onclick=()=>move(1);
$('motion').onclick=()=>{clock.play(!clock.running,local());draw();};
$('painting').onchange=e=>selectPainting(e.target.value);
document.addEventListener('visibilitychange',draw);
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;draw();}).observe(document.querySelector('.spread'));
reduced.onchange=()=>{if(reduced.matches)clock.play(false,local());draw();};
window.addEventListener('hashchange',display);
document.addEventListener('keydown',e=>{
  if(e.target.matches('input,button,select,textarea,phase-figure,[contenteditable]')||e.ctrlKey||e.altKey||e.metaKey)return;
  if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();move(e.key==='ArrowRight'?1:-1);}
});
display();
selectPainting(selected);
try {
  const {paintings}=await (await fetch('room.json')).json();
  for(const {id,title} of paintings)if(id!=='last-ferry') $('painting').add(new Option(title,id));
}catch{ /* The included ferry works without room metadata. */ }

// A presenter opts into the whole talk. A one-figure embed only reads its run.
$('prepare').onclick=async()=>{
  const btn=$('prepare');
  btn.disabled=true;btn.textContent='Loading all views…';
  try {
    const [{drawScene},{example}]=await Promise.all([
      import('../studio/reader.mjs'),import('../studio/example.mjs'),
      Promise.all(score.cues.map(c=>load(c.id)))
    ]);
    route={drawScene,example};
    btn.textContent='All views ready in this tab';
  }catch{btn.textContent='A view is missing. Retry';btn.disabled=false;}
};
