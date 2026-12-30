import {publication,bytes} from './figure.mjs';
import {Clock} from './time.mjs';
import {paintSurface,picture} from './paint.mjs';
const $=id=>document.getElementById(id);
// The single-file edition takes its template before any drawing or navigation.
const payload=$('material-data');
const template=payload?'<!doctype html>\n'+document.documentElement.outerHTML:null;
const decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
const saved=payload?JSON.parse(decode(Uint8Array.from(atob(payload.textContent),c=>c.charCodeAt(0)))):null;
const loadDefault=async()=>saved??{drawing:JSON.parse(decode(await bytes(new URL('studio/drawing.json',document.baseURI),2000000)))};
const loadTemplate=async()=>template??decode(await bytes(new URL('Letters-after-dark.html',document.baseURI),4000000));
const portable=['last-ferry','north-mole','reed-light'];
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
let sample=null,opening;
function sync(detail){
  sample=detail;
  const slider=$('route-time'),play=$('route-play');
  slider.disabled=play.disabled=$('route-reset').disabled=!sample;
  const time=sample?(sample.ms/1000).toFixed(1)+' s':'—';
  $('route-clock').textContent=time;
  slider.setAttribute('aria-valuetext',time);
  play.textContent=sample?.running?'Pause':sample&&sample.ms===sample.durationMs?'Replay':'Play';
  if(sample){
    slider.max=sample.durationMs;
    slider.step=sample.step;
    slider.value=sample.ms;
  }else slider.value=0;
  route?.sample(figure,sample?.ms??null);
  if(!$('drawing-panel').hidden)route?.draw(clock.at(local()));
}
figure.addEventListener('sample',e=>{if(e.detail.id===cue.id)sync(e.detail);});
figure.addEventListener('unavailable',()=>{
  $('status').textContent='Recording unavailable';
  sync(null);
});
$('route-time').oninput=e=>figure.seek(Number(e.target.value));
$('route-play').onclick=()=>figure.toggle();
$('route-reset').onclick=()=>figure.seek(cue.atMs);
function move(delta) {
  const next=score.cues[position+delta]; if(next)location.hash=next.id;
}
for(const [i,c] of score.cues.entries()){
  const a=document.createElement('a');
  a.href='#'+c.id;a.textContent=digit(i+1)+'   '+(c.label||c.heading);
  $('tabs').append(a);
}
function display() {
  const requested=location.hash.slice(1)||saved?.start||score.start;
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
  sync(null);
  route?.show(cue);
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
  if(!$('drawing-panel').hidden&&route) route.draw(ms);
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
async function ensureDrawing(){
  opening??=import('./sheets.mjs').then(({sheets})=>sheets({$,score,redraw:draw,loadDefault,loadTemplate,portable}))
    .catch(e=>{opening=null;throw e;});
  route=await opening;
  await route.ready(cue);
  sync(sample);
  return route;
}
async function panel(drawing){
  $('counts').setAttribute('aria-pressed',String(!drawing));
  $('drawing').setAttribute('aria-pressed',String(drawing));
  $('drawing-panel').hidden=!drawing;$('table').hidden=drawing;
  figure.followVisibilityOf(drawing?$('drawing-panel'):figure);
  if(drawing){
    try{await ensureDrawing();}
    catch{if(!route)$('sketch').textContent='Drawing unavailable.';}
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
if(saved?.start&&cue)panel(true);
selectPainting(selected);
try {
  const {paintings}=await (await fetch('room.json')).json();
  for(const {id,title} of paintings)if(id!=='last-ferry') $('painting').add(new Option(title,id));
  if(saved?.painting&&portable.includes(saved.painting)&&saved.painting!==selected){
    $('painting').value=saved.painting;
    selectPainting(saved.painting);
  }
}catch{ /* The included ferry works without room metadata. */ }

// A presenter opts into the whole talk. A one-figure embed only reads its run.
$('prepare').onclick=async()=>{
  const btn=$('prepare');
  btn.disabled=true;btn.textContent='Loading all views…';
  try {
    await Promise.all([
      ensureDrawing().then(view=>view.blank()),
      Promise.all(portable.map(picture)),
      Promise.all(score.cues.map(c=>load(c.id)))
    ]);
    btn.textContent='All views ready in this tab';
  }catch{btn.textContent='A view is missing. Retry';btn.disabled=false;}
};
