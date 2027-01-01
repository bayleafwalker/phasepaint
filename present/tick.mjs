// Build with node present/tick.mjs. Only the reader and the short controller
// below run in the article. The queue simulation stays on the build host.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createShow} from './show.mjs';
import {inspect} from './inspect.mjs';
import {tick,receipts,journey} from './examples/tick.mjs';
export {tick};

function openMail({show,rows}){
  const $=s=>document.querySelector(s);
  const html='<!doctype html>\n'+document.documentElement.outerHTML;
  if(location.protocol!=='file:')for(const a of document.querySelectorAll('[data-talk]'))
    a.href=new URL('./?show=tick&at=14400',location.href);
  const model=createShow({...show,art:show.art.map(o=>o.id==='journey'?{id:o.id,group:[]}:o)});
  const view=model.mount($('#plate')),layer=view.svg.querySelector('[data-id=journey]');
  const letters=$('.envelopes'),focus=letters.firstElementChild,time=$('.transport input');
  const play=$('#play'),output=$('output'),end=show.duration;
  const split=show.cues.find(c=>c.id==='split').at;
  let at=end,selected,route,running=false,handle=0,start,from,slot,lastCue=-1;
  let visible=false,printing=false;
  const seconds=t=>(t/3600).toFixed(4)+' s';
  const group=n=>n.toLocaleString('en-US');
  const mark=inspect(view.svg,show.areas.filter(a=>a.axis),seek);
  function draw(){
    const cue=view.seek(at);
    route.seek(at);
    mark(at);
    if(cue!==lastCue){
      $('.cue h2').textContent=show.cues[cue].title;
      $('.cue p').textContent=show.cues[cue].body;
      lastCue=cue;
    }
    const label='Tick '+group(at)+'  ·  '+seconds(at);
    output.value=label;
    time.value=at;
    time.setAttribute('aria-valuetext',label);
    for(const name of ['later','sooner']){
      const el=$(name==='later'?'.counts span:first-child':'.counts span:last-child');
      const value=model.sample(name,at)+' '+name;
      if(el.textContent!==value)el.textContent=value;
    }
    const text=running?'Pause':at===end?'Replay':at===split?'Resume':'Play';
    if(play.textContent!==text)play.textContent=text;
    $('#back').disabled=at===0;
    $('#forward').disabled=at===end;
  }
  function frame(t){
    handle=0;
    start??=t;
    // Play at half the simulated speed. Recompute from elapsed time so a
    // delayed callback never changes an event's position in the drawing.
    // Hold the first decision even if a single display interval crosses
    // both adjacent ticks. Resume or step to see the service return.
    const stop=from<split?split:end;
    const position=Math.min(stop,from+Math.floor((t-start)*1.8));
    const next=Math.floor((t-start+.5)*.06);
    if(position===stop)running=false;
    if(position!==at&&(next!==slot||!running)){at=position;slot=next;draw()}
    if(running)handle=requestAnimationFrame(frame);
  }
  function schedule(){
    cancelAnimationFrame(handle);
    start=slot=undefined;from=at;
    if(running&&visible&&!document.hidden&&!printing)handle=requestAnimationFrame(frame);
  }
  function seek(t){
    running=false;at=Math.min(end,Math.max(0,Math.round(t)));
    schedule();draw();
  }
  function select(index){
    index=Math.min(rows.length-1,Math.max(0,index));
    if(selected===index)return;
    selected=index;
    const [a,b,ok]=rows[selected],delta=Math.abs(b-a);
    const row=Math.floor(selected/60);
    const name=selected<600?'Letter '+(selected+1):'Letter B'+(selected-599);
    route=createShow({format:show.format,title:name,duration:end,palette:show.palette,
      cues:[show.cues[0]],...journey(selected,rows[selected],end)}).mount(layer);
    route.seek(at);
    focus.style.left=(selected%60+.5)*100/60+'%';
    focus.style.top=(9+row*17+(row>=10?13:0))*100/234+'%';
    const result=(ok?'Delivered':'Set aside')+(delta?' '+group(delta)+' ticks '+(b>a?'later':'sooner'):' at the same tick');
    letters.setAttribute('aria-valuenow',selected+1);
    letters.setAttribute('aria-valuetext',name+'. '+result);
    $('.switch b').textContent=name;
    $('#receipt strong').textContent=result;
    $('#receipt span').textContent=group(a)+' → '+group(b)+' ticks  ·  '+seconds(a)+' → '+seconds(b);
    $('#previous').disabled=selected===0;
    $('#next').disabled=selected===rows.length-1;
    $('#jump').textContent=delta?'See the split':'Go to finish';
  }
  function point(e){
    const r=letters.getBoundingClientRect();
    const x=Math.min(59,Math.max(0,Math.floor((e.clientX-r.left)*60/r.width)));
    const y=(e.clientY-r.top)*234/r.height;
    const row=Math.min(12,Math.max(0,Math.floor((y>=177?y-13:y)/17)));
    select(60*row+x);
  }
  letters.onpointerdown=e=>{
    if(e.button!==0)return;
    letters.setPointerCapture(e.pointerId);point(e);
  };
  letters.onpointermove=e=>{if(letters.hasPointerCapture(e.pointerId))point(e)};
  letters.onkeydown=e=>{
    const steps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-60,ArrowDown:60,Home:-780,End:780};
    if(Object.hasOwn(steps,e.key)){e.preventDefault();select(selected+steps[e.key])}
  };
  $('#previous').onclick=()=>select(selected-1);
  $('#next').onclick=()=>select(selected+1);
  $('#jump').onclick=()=>seek(Math.min(rows[selected][0],rows[selected][1]));
  $('#back').onclick=()=>seek(at-1);
  $('#forward').onclick=()=>seek(at+1);
  time.oninput=()=>seek(+time.value);
  play.onclick=()=>{
    if(at===end){select(200);at=12000}
    running=!running;
    schedule();draw();
  };
  for(const button of document.querySelectorAll('[data-tick]'))button.onclick=()=>{
    if(button.hasAttribute('data-index'))select(+button.dataset.index);
    seek(+button.dataset.tick);
  };
  document.addEventListener('visibilitychange',schedule);
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;schedule()}).observe($('.stage'));
  let saved;
  window.addEventListener('beforeprint',()=>{
    if(printing)return;
    saved={at,selected};printing=true;at=end;select(200);schedule();draw();
  });
  window.addEventListener('afterprint',()=>{
    if(!printing)return;
    printing=false;at=saved.at;select(saved.selected);schedule();draw();
  });
  function download(name,data,type){
    const a=document.createElement('a');
    a.download=name;a.href=URL.createObjectURL(new Blob([data],{type}));a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  $('#source').onclick=()=>download('220-letters.show.json',JSON.stringify(show)+'\n','application/json');
  $('#save').onclick=()=>download('220-letters.html',html,'text/html');
  select(200);draw();
}

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export function report(){
  const data=JSON.stringify({show:tick,rows:receipts}).replaceAll('<','\\u003c').replaceAll('&','\\u0026');
  const code=[`/* ${read('../LICENSE').trim()} */`,createShow,inspect,journey,openMail,
    "openMail(JSON.parse(document.getElementById('data').textContent));"].join('\n');
  const hash=createHash('sha256').update(code).digest('base64');
  return read('tick.template.html').replace('SCRIPT_DIGEST',hash)
    .replace('<!--DATA-->',()=>'<script type="application/json" id="data">'+data+'</script>')
    .replace('<!--CODE-->',()=>'<script type="module">'+code+'</script>');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  writeFileSync(new URL('examples/tick.json',import.meta.url),JSON.stringify(tick)+'\n');
  writeFileSync(new URL('tick.html',import.meta.url),report());
}
