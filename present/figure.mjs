import {inspect} from './inspect.mjs';
import {createShow} from './show.mjs';

// Minimal article host. One transport for both clocks. No editor or slide controls.
export function figure(root,data,{at=0,air=at,labels=true,play=true}={}){
  const show=createShow(data);
  root.innerHTML=`<style>
    .picture{aspect-ratio:2}
    .track{display:flex;align-items:center;gap:12px;padding:8px 0}
    .track input{accent-color:#68efcf;min-width:0;flex:1;cursor:ew-resize}
    .track button{color:#102239;background:#68efcf;border:none;border-radius:6px;min-height:36px;font:inherit;width:5em;cursor:pointer}
    .track output{font-variant-numeric:tabular-nums}
    figcaption{color:#c8d8eb;overflow-wrap:anywhere}figcaption b{color:#fff}
  </style><figure style="margin:0"><div class="picture"></div>
  <div class="track"><button type="button"></button><input type="range" min="0" step="1" aria-label="Diagram time"><output></output></div>
  <figcaption><b></b> <span></span></figcaption></figure>`;
  const el=q=>root.querySelector(q);
  const view=show.mount(el('.picture')),input=el('input'),button=el('button');
  const highlight=inspect(view.svg,data.areas,(t,ambient)=>{
    if(ambient)air=t;
    else ms=t;
    play=false;schedule();
  });
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let ms=at,last,origin,drawn,handle=0,visible=false,active=-1;
  input.max=data.duration;
  play=play&&!reduced.matches;
  function paint(){
    const i=view.seek(ms,air,labels);
    highlight(ms,air);
    if(i!==active){
      el('b').textContent=data.cues[i].title;
      el('span').textContent=data.cues[i].body;
      active=i;
    }
    input.value=ms;
    const time=(ms/1000).toFixed(2)+' s';
    input.setAttribute('aria-valuetext',time);
    el('output').value=time;
    const label=play?'Pause':ms===data.duration?'Replay':'Play';
    if(button.textContent!==label)button.textContent=label;
  }
  function frame(t){
    const dt=Math.max(0,t-(last??t));
    last=t;
    air+=Math.min(dt,data.duration-ms);
    ms=Math.min(data.duration,ms+dt);
    if(ms===data.duration)play=false;
    origin??=t;
    const slot=Math.floor((t-origin+.5)*.06);
    if(!play||slot!==drawn){paint();drawn=slot}
    if(play)handle=requestAnimationFrame(frame);
  }
  function schedule(){
    cancelAnimationFrame(handle);
    last=origin=drawn=undefined;
    paint();
    if(visible && !document.hidden && play)handle=requestAnimationFrame(frame);
  }
  button.onclick=()=>{
    if(ms===data.duration)ms=air=0;
    play=!play;schedule();
  };
  input.oninput=()=>{ms=air=+input.value;play=false;schedule()};
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;schedule()});
  observer.observe(root);
  document.addEventListener('visibilitychange',schedule);
  const preference=()=>{if(reduced.matches){play=false;schedule()}};
  reduced.addEventListener('change',preference);
  paint();
  return ()=>{
    observer.disconnect();cancelAnimationFrame(handle);
    reduced.removeEventListener('change',preference);
    document.removeEventListener('visibilitychange',schedule);
    root.replaceChildren();
  };
}
