// Standalone recorder and reader. Only the public show and its visible changes
// are written into a saved copy. Neither the workshop nor a media encoder runs.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createShow} from './show.mjs';
import {inspect} from './inspect.mjs';
import {walkTrace} from './walk-trace.mjs';

function walk(){
  const el=q=>document.querySelector(q);
  const plate=el('.plate'),words=el('.words'),spot=el('#spot'),time=el('#time');
  const play=el('#play'),save=el('#save'),ambient=el('#ambient'),labels=el('#labels');
  const initial=el('#performance').textContent;
  const page='<!doctype html>\n'+document.documentElement.outerHTML;
  const format=t=>(t/1000).toFixed(3)+' s';
  const notice=text=>{el('#notice').textContent=text;el('#notice').hidden=!text};
  let data,show,view,mark,trace,route,tour,recording,started,alarm;
  let live,dirty=false,playing=false,flow=false,visible=true,active=-1;
  let ms=0,air=0,pointer=0,marked=1,position=0,handle=0,last,origin,slot,finger,drawn;
  const hidden=()=>document.hidden||!visible;
  const elapsed=()=>Math.min(trace.maxMs,Math.max(0,Math.floor(performance.now()-started)));
  function fit(){
    words.style.removeProperty('scale');
    if(words.offsetHeight && getComputedStyle(words).position==='absolute')
      words.style.scale=Math.min(1,plate.clientHeight*.188/words.offsetHeight);
  }
  function controls(){
    plate.classList.toggle('recording',!!recording);
    const end=live?data.duration:tour.end;
    time.max=end;
    time.setAttribute('aria-label',live?'Diagram time':'Walkthrough time');
    el('#try').hidden=live;
    el('#back').hidden=!live||!tour||!!recording;
    ambient.hidden=!live||!show.ambient;
    el('#areas').hidden=!live||!data.areas?.length;
    el('#areas').setAttribute('aria-pressed',plate.classList.contains('areas'));
    labels.hidden=!live||!view.svg.querySelector('[data-note]');
    el('#record').hidden=!!recording;
    for(const id of ['finish','cancel','elapsed'])el('#'+id).hidden=!recording;
    el('#open').disabled=!!recording;
    save.disabled=!tour||!!recording;
    save.textContent=dirty?'Save tour':'Save offline';
    el('#help').textContent=recording?'Recording the drawing. Press and drag to point. Finish within three minutes.':
      live?'You have control. Find a starting pose, then press Record.':
      'Watch the tour or take control at any point. Return to the same moment when you’re ready.';
  }
  function paint(){
    if(!live){
      const pose=tour.at(Math.floor(position));
      ms=pose.ms;air=pose.air;pointer=pose.point;marked=pose.labels;
    }
    const a=Math.floor(ms),b=show.ambient?Math.floor(air):0;
    // A held drawing needs no work while the tour cursor or pointer moves.
    if(!drawn||drawn.ms!==a||drawn.air!==b||drawn.labels!==marked){
      drawn={ms:a,air:b,labels:marked};
      const i=view.seek(a,b,!!marked);
      mark(a,b);
      if(active!==i){
        active=i;
        el('h1').textContent=data.cues[i].title;
        el('.words p').textContent=data.cues[i].body;
        fit();
      }
    }
    spot.hidden=!pointer;
    if(pointer){
      spot.style.left=((pointer-1)%1201)/12+'%';
      spot.style.top=Math.floor((pointer-1)/1201)/6+'%';
    }
    const t=live?a:Math.floor(position);
    const shown=(live?'Diagram ':'Tour ')+format(t);
    if(time.value!==String(t))time.value=t;
    if(el('output').value!==shown){
      el('output').value=shown;
      time.setAttribute('aria-valuetext',shown);
    }
    const title=playing?'Pause':(t===+time.max?'Replay':live?'Play diagram':t?'Resume tour':'Play tour');
    if(play.textContent!==title)play.textContent=title;
    ambient.setAttribute('aria-pressed',flow);
    labels.setAttribute('aria-pressed',!!marked);
    if(recording){
      const t=elapsed();
      if(!recording.add(t,a,b,pointer,marked)||t===trace.maxMs)
        finish('Reached the recording limit. Your tour is ready.');
    }
  }
  function stop(){
    cancelAnimationFrame(handle);
    handle=0;last=origin=slot=undefined;
  }
  function schedule(){
    if(hidden()||!(playing||flow))stop();
    else if(!handle)handle=requestAnimationFrame(frame);
  }
  function frame(t){
    handle=0;
    if(hidden())return;
    const dt=Math.max(0,t-(last??t));
    last=t;origin??=t;
    const moving=playing;
    if(live){
      if(playing){
        ms=Math.min(data.duration,ms+dt);
        if(ms===data.duration)playing=false;
      }
      if(flow)air+=dt;
    }else{
      position=Math.min(tour.end,position+dt);
      if(position===tour.end)playing=false;
    }
    const next=Math.floor((t-origin+.5)*.06);
    if(next!==slot || moving!==playing){slot=next;paint()}
    schedule();
  }
  function refresh(){paint();schedule()}
  function control(){
    if(live)return;
    stop();live=true;playing=flow=false;pointer=0;
    controls();paint();
  }
  function resume(){
    stop();live=false;playing=flow=false;finger=null;
    plate.classList.remove('areas');
    controls();paint();
  }
  function counted(){
    const t=elapsed();
    el('#elapsed').textContent=Math.floor(t/60000)+':'+String(Math.floor(t/1000)%60).padStart(2,'0');
    if(t===trace.maxMs)finish('Three minutes recorded. Your tour is ready.');
    else alarm=setTimeout(counted,1000-t%1000);
  }
  function finish(msg){
    const end=Math.max(1,elapsed());
    route=recording.finish(end);
    tour=trace.open(route);
    recording=null;clearTimeout(alarm);dirty=true;position=0;
    resume();
    notice(msg||'Play your tour to check it, then save an offline copy.');
  }
  function cancel(){
    recording=null;clearTimeout(alarm);
    playing=flow=false;pointer=0;finger=null;stop();
    if(tour)resume();
    else{controls();paint()}
    notice('Recording cancelled.');
  }
  function interrupt(){
    if(recording)finish('Recording stopped when the drawing left view. Review the tour before saving.');
    stop();playing=flow=false;paint();
  }
  function open(source,record,pose=[0,0,1]){
    const model=createShow(source),timeline=walkTrace(source.duration);
    const replay=record?timeline.open(record):null;
    if(dirty&&!confirm('Discard the unsaved walkthrough?'))return;
    stop();playing=flow=dirty=false;
    data={...source,cues:source.cues.map(({notes,...cue})=>cue)};
    show=model;view=show.mount(plate);trace=timeline;route=record;tour=replay;
    document.title=data.title+' · Walkthrough';
    plate.classList.remove('areas');
    active=-1;live=!tour;position=pointer=0;finger=drawn=null;
    [ms,air,marked]=pose;
    mark=inspect(view.svg,data.areas,(at,other)=>{
      control();
      if(other){air=at;flow=false}
      else{ms=at;playing=false}
      refresh();
    });
    controls();paint();notice('');
  }
  el('#try').onclick=control;
  el('#back').onclick=resume;
  play.onclick=()=>{
    if(!visible)plate.scrollIntoView({block:'center'});
    if(!playing){
      if(live&&ms===data.duration)ms=0;
      if(!live&&position===tour.end)position=0;
    }
    playing=!playing;refresh();
  };
  time.oninput=()=>{
    if(live)ms=+time.value;
    else position=+time.value;
    playing=false;refresh();
  };
  ambient.onclick=()=>{flow=!flow;refresh()};
  labels.onclick=()=>{marked=1-marked;paint()};
  el('#areas').onclick=()=>{plate.classList.toggle('areas');controls()};
  el('#record').onclick=()=>{
    if(!visible){plate.scrollIntoView({block:'center'});notice('Keep the drawing in view and press Record.');return}
    if(dirty&&!confirm('Replace the unsaved walkthrough if you finish a new recording?'))return;
    pending++;
    control();stop();playing=flow=false;pointer=0;finger=null;
    recording=trace.record();started=performance.now();
    recording.add(0,Math.floor(ms),show.ambient?Math.floor(air):0,0,marked);
    notice('');controls();paint();counted();
  };
  el('#finish').onclick=()=>finish();
  el('#cancel').onclick=cancel;
  // Only a deliberate press on the drawing is a pointer. Native interactive
  // areas keep pointer capture, so the very same drag can also operate a rail.
  function point(e){
    if(finger!==e.pointerId||!recording)return;
    const box=plate.getBoundingClientRect();
    const x=Math.round(1200*(e.clientX-box.left)/box.width);
    const y=Math.round(600*(e.clientY-box.top)/box.height);
    pointer=x<0||x>1200||y<0||y>600?0:1+x+y*1201;
    paint();
  }
  plate.addEventListener('pointerdown',e=>{
    if(!recording||!e.isPrimary||e.button!==0)return;
    finger=e.pointerId;
    if(!e.target.closest('[data-inspect]'))plate.setPointerCapture(finger);
    point(e);
  },true);
  plate.addEventListener('pointermove',point);
  function release(e){
    if(e.pointerId===finger){pointer=0;finger=null;paint()}
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])window.addEventListener(name,release);
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey)return;
    if(e.key==='Escape'&&recording){cancel();return}
    if(e.key===' '&&!e.target.matches('button,summary')){e.preventDefault();play.click();return}
    if(!live||e.target===time&&e.key.startsWith('Arrow'))return;
    const dest={ArrowLeft:data.cues[active-1]?.at,ArrowRight:data.cues[active+1]?.at,
      Home:0,End:data.duration,',':Math.floor(ms)-1,'.':Math.floor(ms)+1}[e.key];
    if(!Number.isFinite(dest))return;
    e.preventDefault();ms=Math.max(0,Math.min(data.duration,dest));playing=false;refresh();
  });
  const input=el('#file');
  el('#open').onclick=()=>{interrupt();input.click()};
  let pending=0;
  async function load(files){
    if(!files.length||recording)return;
    const key=++pending;
    try{
      if(files.length!==1||files[0].size>524288)throw Error('Choose one .show.json file up to 512 KiB.');
      const bytes=await files[0].arrayBuffer();
      if(key===pending&&!recording)open(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),null);
    }catch(error){if(key===pending)notice('Could not open this show. '+error.message)}
  }
  input.onchange=()=>{load([...input.files]);input.value=''};
  document.addEventListener('dragover',e=>e.preventDefault());
  document.addEventListener('drop',e=>{e.preventDefault();load([...e.dataTransfer.files])});
  save.onclick=()=>{
    const payload=JSON.stringify([data,route]).replaceAll('<','\\u003c').replaceAll('&','\\u0026');
    const tag='id="performance">';
    const html=page.replace(tag+initial,()=>tag+payload);
    const a=document.createElement('a');
    a.download=(data.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'phasepaint')+'-walkthrough.html';
    a.href=URL.createObjectURL(new Blob([html],{type:'text/html'}));a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    dirty=false;controls();notice('Offline copy prepared. It includes the full public drawing and tour.');
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt()});
  window.addEventListener('beforeprint',interrupt);
  window.addEventListener('beforeunload',e=>{if(dirty||recording){e.preventDefault();e.returnValue=true}});
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',e=>{if(e.matches)interrupt()});
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(visible)schedule();
    else interrupt();
  }).observe(plate);
  new ResizeObserver(fit).observe(plate);
  open(...JSON.parse(initial));
}

// A short directed tour of the two independent clocks in North Mole.
// Hold a wave, fold the flag, then leave the beam in the 83 ms signal
// while the sea keeps moving.
export function example(show){
  const recorder=walkTrace(show.duration).record();
  const point=(x,y)=>1+Math.round(x)+1201*Math.round(y);
  for(let i=0;i<=16*60;i++){
    const t=Math.round(i*1000/60);
    let ms=t,air=t,spot=0;
    if(t>=5000){
      const drag=Math.min(1,(t-5000)/1250);
      air=1000+Math.round(2350*drag);
      if(t<6500)spot=point(849+296*air/3999,508);
    }
    if(t>=9000){
      ms=11800;
      if(t<9800)spot=point(493,330);
    }
    if(t>=10500){
      ms=11800+Math.round(Math.min(1,(t-10500)/1000)*3800);
      if(t<11500)spot=point(849+296*ms/20000,397);
    }
    if(t>=12000){
      ms=17014;air+=t-12000;
      if(t<13000)spot=point(1010,182);
    }
    recorder.add(t,ms,air,spot,1);
  }
  return recorder.finish(16000);
}

const file=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export function walkthrough(){
  const data=JSON.parse(file('examples/mole.json'));
  data.cues=data.cues.map(({notes,...cue})=>cue);
  createShow(data);
  const code='/* '+file('../LICENSE').trim()+' */\n'+[createShow,inspect,walkTrace,walk,'walk();'].join('\n');
  const hash=createHash('sha256').update(code).digest('base64');
  const json=JSON.stringify([data,example(data)]).replaceAll('<','\\u003c').replaceAll('&','\\u0026');
  return file('walk.template.html')
    .replace('SCRIPT_DIGEST',hash)
    .replace('<!--DATA-->',()=>'<script type="application/json" id="performance">'+json+'</script>')
    .replace('<!--READER-->',()=>'<script type="module">'+code+'</script>');
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  writeFileSync(new URL('walk.html',import.meta.url),walkthrough());
