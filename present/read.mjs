// Build the single-file article. Only the reader, hit testing, three scenes and
// these controls travel to the browser. The workshop is not needed at runtime.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createShow} from './show.mjs';
import {inspect} from './inspect.mjs';

function read(data) {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  for(const [id,show] of Object.entries(data)){
    const root=document.getElementById(id);
    const el=q=>root.querySelector(q);
    const sea=id==='mole',lock=id==='lock';
    const model=createShow(show),view=model.mount(el('.plate'));
    const output=el('.value'),button=el('[data-play]'),airButton=el('[data-air]');
    let ms=sea?0:lock?12250:6888,air=0;
    let moving=sea&&!reduced.matches,flow=(sea||lock)&&!reduced.matches;
    let printing=false,visible=false,handle=0,start,last,slot;
    const mark=inspect(view.svg,show.areas,(at,ambient)=>{
      if(ambient){air=at;flow=false}
      else{ms=at;moving=false}
      update();
    });
    function draw(){
      if(printing){
        const at=sea?17014:lock?12250:6889;
        view.seek(at,1340);
        output.textContent=sea?'Passing light':lock?'2.0 m rise':'6.889 s';
        el('.detail').textContent=sea?'17.014 s':'';
        return;
      }
      const i=view.seek(ms,air);
      mark(ms,air);
      const time=(ms/1000).toFixed(3)+' s';
      const text=sea?(model.sample('passing',ms)?'Passing light':'North Mole'):
        lock?model.sample('level',ms).toFixed(1)+' m rise':time;
      if(output.textContent!==text)output.textContent=text;
      const title=el('.detail');
      const detail=sea?(moving?'Turning':'Held')+' beam  /  '+(flow?'moving':'still')+' water':show.cues[i].title;
      if(title.textContent!==detail)title.textContent=detail;
      for(const b of root.querySelectorAll('[data-at]')){
        const value=String(ms===+b.dataset.at);
        if(b.getAttribute('aria-pressed')!==value)b.setAttribute('aria-pressed',value);
      }
    }
    function schedule(){
      if(!printing&&visible&&!document.hidden&&(moving||flow)&&!handle)handle=requestAnimationFrame(frame);
    }
    function update(){
      if(button)button.textContent=sea?(moving?'Hold beam':'Turn beam'):(moving?'Pause lift':'Lift the boat');
      if(airButton)airButton.textContent=flow?(sea?'Hold water':'Still the waves'):(sea?'Move water':'Start waves');
      if(!moving&&!flow){
        cancelAnimationFrame(handle);handle=0;last=slot=start=undefined;
      }
      draw();schedule();
    }
    function frame(t){
      handle=0;
      start??=t;
      const dt=Math.max(0,t-(last??t));
      last=t;
      if(flow)air+=dt;
      if(moving){
        ms+=dt;
        if(sea)ms%=show.duration;
        else if(ms>=15100){ms=15100;moving=false;update();return}
      }
      const next=Math.floor((t-start+.5)*.03);
      if(next!==slot){slot=next;draw()}
      schedule();
    }
    function pause(){
      cancelAnimationFrame(handle);handle=0;last=slot=start=undefined;
      schedule();
    }
    if(button)button.onclick=()=>{
      if(lock&&!moving&&(ms<9400||ms>=15100))ms=9400;
      moving=!moving;update();
    };
    if(airButton)airButton.onclick=()=>{flow=!flow;update()};
    for(const b of root.querySelectorAll('[data-at]'))b.onclick=()=>{
      ms=+b.dataset.at;moving=false;update();
    };
    window.addEventListener('beforeprint',()=>{printing=true;pause();draw()});
    window.addEventListener('afterprint',()=>{printing=false;update()});
    document.addEventListener('visibilitychange',pause);
    new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;pause()}).observe(root.querySelector('figure'));
    reduced.addEventListener('change',()=>{if(reduced.matches){flow=moving=false;update()}});
    update();
  }
}

const file=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export function article(){
  const data={};
  for(const id of ['mole','lock','post']){
    const source=JSON.parse(file('examples/'+id+'.json'));
    source.cues=source.cues.map(({notes,...cue})=>cue);
    createShow(source);
    data[id]=source;
  }
  const code=`/* ${file('../LICENSE').trim()} */
${createShow}
${inspect}
${read}
read(JSON.parse(document.getElementById('drawings').textContent));`;
  const hash=createHash('sha256').update(code).digest('base64');
  const json=JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('&','\\u0026');
  return file('read.template.html')
    .replace('SCRIPT_DIGEST',hash)
    .replace('<!--DRAWINGS-->',()=>'<script type="application/json" id="drawings">'+json+'</script>')
    .replace('<!--READER-->',()=>'<script type="module">'+code+'</script>');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  writeFileSync(new URL('read.html',import.meta.url),article());
