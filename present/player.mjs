import {inspect} from './inspect.mjs';
import {createShow} from './show.mjs';

// The same player runs inside the workshop, in an iframe and in a single HTML file.
// It uses the reader and the optional hit areas. All authored strings enter through textContent.
export function player(root, data, options={}) {
  const show=createShow(data), {duration,cues}=data;
  const abort=new AbortController();
  function on(target,type,fn) {
    target.addEventListener(type,fn,{signal:abort.signal});
  }
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let ms=options.at??0, air=options.air??ms, labels=options.labels??true;
  let playing=Boolean(options.play && !motion.matches), breeze=options.breeze??!motion.matches;
  let speed=options.speed??1, stepped=options.stepped??false, active=-1;
  let handle=0, timer=0, last, origin, drawn, inView=true, disposed=false, held=false;
  const paths={
    back:'M5 5v14M19 5L8 12l11 7z', next:'M19 5v14M5 5l11 7L5 19z',
    play:'M6 4l13 8-13 8Z',pause:'M8 5v14M16 5v14',
    list:'M4 5h1M4 12h1M4 19h1M10 5h10M10 12h10M10 19h10',
    target:'M5 9a7 7 0 1 1 0 6M2 12h10M12 2v3M12 19v3M19 12h3M12 9a3 3 0 1 1 0 6a3 3 0 1 1 0-6',
    tags:'M3 5h13l6 7-6 7H3zM8 12h.2',
    air:'M2 8h11a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2.5-2.5M4 16h9a3 3 0 1 1-3 3',
    zoom:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6M10 7v6',
    expand:'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
    close:'M6 6l12 12M6 18L18 6',
    again:'M4 11a8 8 0 1 1 2 7M4 4v7h7',
    note:'M4 4h16v13H9l-5 4ZM8 9h8M8 13h5',
    down:'M6 9l6 6 6-6',
  };
  const icon=id=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="'+(id==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(id==='pause'?4:2)+'" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+paths[id]+'"/></svg>';
  const button=(id,label,pic,body='')=>'<button type="button" class="'+id+'" aria-label="'+label+'" title="'+label+'">'+icon(pic)+body+'</button>';
  root.classList.add('pp');
  root.innerHTML=`<style>
.pp{font:500 15px/1.35 system-ui,sans-serif;color:#f0f5ff;--pp-green:#68efcf;--pp-slate:#a9bdd3;--pp-line:#34465e;position:relative;max-width:100%;isolation:isolate;color-scheme:dark;container-type:inline-size}
.pp *{box-sizing:border-box}
.pp [hidden]{display:none!important}
.pp .stage{position:relative;aspect-ratio:2;background:#101f36;overflow:hidden;border-radius:12px}
.pp .art{position:absolute;inset:0}
.pp .stage.detail .art{overflow:auto;cursor:grab;scrollbar-width:thin;overscroll-behavior:contain}
.pp .stage.detail .art:not(.explore) [data-inspect]{pointer-events:none}
.pp .stage.detail .art>svg{width:var(--factor);height:var(--factor);max-width:none;user-select:none}
@container(min-width:621px){.pp .stage.detail .words{visibility:hidden}}
.pp .words{position:absolute;top:4.7%;left:3.75%;width:57%;pointer-events:none;color:white;text-shadow:0 2px 6px #101e4388;overflow-wrap:anywhere}
.pp h1{font-size:3.65cqw;line-height:1.08;letter-spacing:-.042em;margin:0;font-weight:720;text-wrap:balance}
.pp .caption{font-size:1.67cqw;line-height:1.36;letter-spacing:-.012em;font-weight:500;max-width:94%;margin:.8cqw 0 0;text-wrap:pretty}
.pp button,.pp select{font:inherit;color:inherit;cursor:pointer;background:none;border:0;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:0 10px}
.pp button:hover,.pp select:hover{background:#ffffff12;color:white}
.pp button:disabled{opacity:.33;cursor:default}
.pp :focus-visible{outline:2px solid var(--pp-green);outline-offset:3px}
.pp .controls{padding:10px 0 0;position:relative}
.pp .scrub{height:28px;position:relative;display:flex;align-items:center;margin:0 8px;--progress:0%}
.pp .rail{width:100%;height:5px;border-radius:8px;background:linear-gradient(to right,var(--pp-green) var(--progress),var(--pp-line) var(--progress));position:relative;pointer-events:none}
.pp .rail i{position:absolute;top:50%;width:3px;height:11px;background:#a5bdd0;border-radius:1px;transform:translate(-50%,-50%);box-shadow:0 0 0 2px #0a1422}
.pp .rail:after{content:'';position:absolute;left:var(--progress);width:15px;height:15px;border-radius:50%;background:var(--pp-green);top:50%;transform:translate(-50%,-50%)}
.pp .scrub:hover .rail:after{box-shadow:0 0 0 6px #68efcf30}
.pp .scrub input{position:absolute;inset:0 -8px;width:calc(100% + 16px);height:100%;margin:0;cursor:ew-resize;opacity:0}
.pp .scrub:focus-within .rail{outline:2px solid white;outline-offset:5px}
.pp .tip{position:absolute;bottom:110%;transform:translateX(-50%);background:#071527ed;padding:6px 12px;border-radius:6px;max-width:65%;font-size:13px;width:max-content;pointer-events:none}
.pp .bar,.pp .cluster{display:flex;align-items:center;gap:5px}
.pp .bar{justify-content:space-between;margin-top:5px;flex-wrap:wrap}
.pp .clock{font-variant-numeric:tabular-nums;font-weight:500;font-size:14px;letter-spacing:.015em;margin-left:10px;color:var(--pp-slate)}
.pp .clock b{color:#f4f8ff;font-weight:550}
.pp .cluster .start{border-radius:50%;background:var(--pp-green);color:#082134;width:46px;height:46px}
.pp .start:hover{background:#aafee2}
.pp .start svg{width:23px;height:23px}
.pp .index{font-variant-numeric:tabular-nums}
.pp .index svg:last-child{width:14px;margin-left:-3px}
.pp select{appearance:none;padding:0 5px;text-align:center;text-align-last:center;font-variant-numeric:tabular-nums}
.pp option{background:#12243a}
.pp .tools{gap:2px;color:#c1d0df}
.pp .art.explore [data-inspect] rect{stroke-opacity:1;stroke-width:3;stroke-dasharray:6 5;fill-opacity:.13}
.pp .art.explore [data-inspect] [role=slider]{stroke:#ffe494;stroke-dasharray:none;fill:#ffd870}
.pp .art.explore [data-inspect] rect:is(:hover,:focus){stroke:#fff;fill-opacity:.24}
.pp .hint{font-size:14px;color:#e3edf8;text-align:center;padding:8px 0;font-weight:400}
.pp .hint b{color:#ffe494;font-weight:600}
.pp .tools [aria-pressed=true]{color:var(--pp-green)}
.pp .sheet{position:absolute;z-index:5;left:50%;bottom:65px;transform:translateX(-50%);width:min(450px,96%);padding:16px;background:#13243a;border:1px solid #41536a;border-radius:14px;box-shadow:0 10px 38px #0006;max-height:calc(100% - 78px);overflow:auto}
.pp .sheet header{display:flex;align-items:center;justify-content:space-between;padding-left:9px}
.pp .sheet strong{font-size:17px}
.pp .sheet p{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px;line-height:1.6;font-weight:400}
.pp .sheet ol{margin:4px 0 0;padding:0;list-style:none}
.pp .sheet li button{width:100%;justify-content:start;text-align:left;overflow-wrap:anywhere;padding-block:6px}
.pp .sheet small{margin-left:auto;font-variant-numeric:tabular-nums;color:#bccce1;flex-shrink:0}
.pp .sheet [aria-current]{background:#68efcf18;color:var(--pp-green)}
.pp .sheet label{display:flex;gap:8px;align-items:center;padding:12px 8px 0;border-top:1px solid #34465e;margin-top:10px;cursor:pointer}
.pp .sheet input{accent-color:var(--pp-green);width:18px;height:18px}
.pp .read{position:absolute;inset:auto 0 0;pointer-events:none}
.pp.theatre{position:fixed;inset:0!important;z-index:1000;width:100%!important;height:100dvh;background:#060e18;display:flex;flex-direction:column;justify-content:safe center;align-items:center;overflow:auto}
.pp.theatre .stage,.pp.theatre .controls{width:min(100%,calc((100dvh - 106px)*2))}
.pp.theatre .stage{flex:none;border-radius:0}
.pp.theatre .controls{padding:8px 12px}
.pp.theatre .words{font-size:min(1vw,calc((100dvh - 106px)*.02))}
.pp.theatre h1{font-size:3.65em}.pp.theatre .caption{font-size:1.67em;margin-top:.8em}
.pp.theatre .sheet{max-height:70dvh}
@container(max-width:910px){
  .pp .tools span{display:none}.pp .tools button{padding:0 7px}.pp .bar{gap:0}
  .pp .cluster{gap:1px}.pp .clock{margin-left:5px;font-size:13px}.pp .index{font-size:14px}
}
@container(max-width:620px){
  .pp .stage,.pp.theatre .stage{display:flex;flex-direction:column-reverse;aspect-ratio:auto;background:transparent;width:100%;border-radius:0}
  .pp .art{position:relative;aspect-ratio:2;border-radius:8px;overflow:hidden}
  .pp .words,.pp.theatre .words{position:static;font-size:1rem;width:100%;min-height:120px;padding:0 0 16px}
  .pp h1,.pp.theatre h1{font-size:clamp(23px,6cqw,33px)}
  .pp .caption,.pp.theatre .caption{font-size:15px;max-width:100%;margin-top:7px;color:#cbd8e8}
  .pp .tools{width:100%;justify-content:space-between;padding:4px 0;margin-top:8px;border-top:1px solid #293a4f}
  .pp .tools button{padding:0 6px}.pp .tools span{display:inline}
  .pp .index{padding:0 4px;gap:6px}.pp .cluster .start{height:40px;width:40px}
  .pp .controls{padding-top:4px}.pp .transport button{padding:0 6px}
  .pp.theatre{padding:10px}.pp.theatre .controls{padding-inline:0;width:100%}
  .pp .sheet{bottom:105px;max-height:calc(100% - 108px)}
}
@container(max-width:505px){.pp .tools span{display:none}.pp .clock{font-size:12px}.pp .index svg:first-child{display:none}}
@media(orientation:landscape) and (max-height:520px){
  .pp.theatre{padding:0}
  .pp.theatre .stage{display:block;aspect-ratio:2;width:min(100%,calc((100dvh - 78px)*2));container-type:inline-size}
  .pp.theatre .art{position:absolute;border-radius:0}
  .pp.theatre .words{position:absolute;width:60%;padding:0;min-height:0}
  .pp.theatre h1{font-size:4cqw}
  .pp.theatre .caption{font-size:2.1cqw;margin-top:.7cqw}
  .pp.theatre .detail .words{visibility:hidden}
  .pp.theatre .controls{width:min(100%,960px);padding:3px 8px}
  .pp.theatre .bar{margin:0;gap:0}
  .pp.theatre .cluster{gap:0}
  .pp.theatre .tools{width:auto;margin:0;padding:0;border:0}
  .pp.theatre .tools span,.pp.theatre .index svg:first-child{display:none}
  .pp.theatre button{padding-inline:6px;min-height:38px}
  .pp.theatre .start{height:40px;width:40px}
  .pp.theatre .sheet{bottom:68px;max-height:72dvh}
}
@media(orientation:landscape) and (max-width:560px){.pp.theatre .clock{display:none}}
</style>
<section class="stage">
  <div class="art"></div>
  <div class="words" dir="auto"><h1></h1><p class="caption"></p></div>
</section>
<div class="controls">
  <div class="scrub"><div class="rail"></div><input type="range" min="0" step="1" value="0" aria-label="Presentation time"><div class="tip" hidden></div></div>
  <div class="bar">
    <div class="cluster transport">
      ${button('prev','Previous cue (←)','back')}
      ${button('start','Play (Space)','play')}
      ${button('next','Next cue (→)','next')}
      <span class="clock"><b></b> / <span></span></span>
    </div>
    ${button('index','Choose a cue','list','<span></span>'+icon('down'))}
    <div class="cluster tools">
      ${button('explore','Highlight interactive areas (I)','target','<span>Explore</span>')}
      ${button('notes','Show speaker notes (N)','note','<span>Notes</span>')}
      ${button('tags','Diagram labels (L)','tags','<span>Labels</span>')}
      ${button('air','Ambient motion (A)','air')}
      <select aria-label="Playback speed" title="Playback speed">${[.25,.5,1,1.5,2].map(n=>'<option value="'+n+'">'+n+'×</option>').join('')}</select>
      ${button('zoom','Magnify and pan (Z)','zoom')}
      ${button('expand','Full screen (F)','expand')}
    </div>
  </div>
  <div class="hint" role="status" hidden></div>
</div>
<aside class="sheet" hidden><header><strong></strong>${button('close','Close panel','close')}</header>
  <ol></ol><p dir="auto"></p><label><input type="checkbox">Pause at the end of each cue</label>
</aside>`;
  const el=sel=>root.querySelector(sel);
  const scene=show.mount(el('.art'));
  const highlight=inspect(scene.svg,data.areas,(t,ambient)=>{
    if(!ambient)return seek(t);
    air=t;breeze=false;
    // Keep the main clock's pending frame and time origin during a drag.
    if(playing){el('.air').setAttribute('aria-pressed',false);paint()}
    else reset();
  });
  const scrub=el('.scrub input'),rail=el('.rail'),tip=el('.tip'),sheet=el('.sheet'),list=el('ol');
  const media=el('.start'), expanded=()=>root.classList.contains('theatre');
  const fmt=t=>Math.floor(t/60000)+':'+String(Math.floor(t/1000)%60).padStart(2,'0');
  const precise=t=>fmt(t)+'.'+String(Math.floor(t)%1000).padStart(3,'0');
  scrub.max=duration;
  el('.clock span').textContent=fmt(duration);
  el('select').value=speed;
  el('.sheet input').checked=stepped;
  const explore=el('.explore'),hint=el('.hint');
  explore.hidden=!data.areas?.length;
  explore.setAttribute('aria-pressed','false');
  if(!explore.hidden){
    const tips=document.createElement('b');
    tips.textContent=data.areas.filter(a=>a.axis).map(a=>a.label).join(' · ');
    hint.append(tips);
    if(data.areas.some(a=>!a.axis))hint.append((tips.textContent?' · ':'')+'Choose a dashed area to jump to that moment.');
    explore.onclick=()=>{
      const visible=el('.art').classList.toggle('explore');
      explore.setAttribute('aria-pressed',visible);
      hint.hidden=!visible;
    };
  }
  el('.air').hidden=!show.ambient;
  el('.tags').hidden=!scene.svg.querySelector('[data-note]');
  el('.notes').hidden=!cues.some(c=>c.notes);
  for(const [i,c] of cues.entries()){
    if(i){
      const mark=document.createElement('i');
      mark.style.left=100*c.at/duration+'%';
      rail.append(mark);
    }
    const li=document.createElement('li'),b=document.createElement('button'),at=document.createElement('small');
    b.textContent=(i+1)+'. '+c.title;
    at.textContent=fmt(c.at);
    b.append(at);li.append(b);list.append(li);
    b.onclick=()=>{jump(i);closePanel()};
  }
  function status(){
    const end=ms===duration && !playing;
    media.title=playing?'Pause (Space)':end?'Replay (Space)':'Play (Space)';
    media.setAttribute('aria-label',media.title);
    media.innerHTML=icon(playing?'pause':end?'again':'play');
    el('.air').setAttribute('aria-pressed',breeze);
    el('.tags').setAttribute('aria-pressed',labels);
    el('.expand').innerHTML=icon(expanded()?'close':'expand');
    el('.expand').title=expanded()?'Exit presentation (Esc)':'Full screen (F)';
    el('.expand').setAttribute('aria-label',el('.expand').title);
  }
  function cue(i){
    active=i;
    const c=cues[i];
    el('h1').textContent=c.title;
    el('.caption').textContent=c.body;
    el('.sheet p').textContent=c.notes||'No notes for this cue.';
    el('.index span').textContent=(i+1)+' of '+cues.length;
    el('.prev').disabled=i===0;
    el('.next').disabled=i===cues.length-1;
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    list.children[i].firstChild.setAttribute('aria-current','step');
    // Keep the text in the reserved region even for long translated cues.
    const words=el('.words');
    words.style.removeProperty('scale');
    if(words.offsetHeight && getComputedStyle(words).position==='absolute'){
      const s=Math.min(1,el('.stage').offsetHeight*.188/words.offsetHeight);
      words.style.transformOrigin='top left';
      words.style.scale=s;
    }
  }
  let previous=-1;
  function paint(){
    const i=scene.seek(ms,air,labels);
    if(active!==i)cue(i);
    highlight(ms,air);
    if(ms!==previous){
      scrub.value=ms;
      scrub.setAttribute('aria-valuetext',precise(ms)+' · '+cues[i].title);
      rail.style.setProperty('--progress',100*ms/duration+'%');
      if(fmt(ms)!==fmt(previous))el('.clock b').textContent=fmt(ms);
      previous=ms;
    }
    options.change?.(state());
  }
  const state=()=>({ms,air,active,labels,breeze,speed,playing,stepped});
  function stop(){
    cancelAnimationFrame(handle);clearTimeout(timer);
    handle=timer=0;last=origin=drawn=undefined;
  }
  function schedule(){
    if(disposed || held || document.hidden || !inView || handle || timer || !(playing || (show.ambient && breeze)))return;
    if(playing)handle=requestAnimationFrame(tick);
    else timer=setTimeout(()=>{timer=0;handle=requestAnimationFrame(tick)},55);
  }
  function tick(now){
    handle=0;
    if(held || document.hidden || !inView || disposed)return;
    const dt=Math.max(0,now-(last??now));
    last=now;
    if(playing){
      const end=stepped && active+1<cues.length ? cues[active+1].at-1 : duration;
      ms+=dt*speed;
      if(ms>=end){ms=end;playing=false;status()}
    }
    if(breeze)air+=dt;
    // Anchor to the first callback. Starting a fresh 16.7 ms wait at each
    // draw would lock a 144 Hz display to every third refresh (48 Hz).
    origin??=now;
    const slot=Math.floor((now-origin+.5)*.06);
    if(!playing || slot!==drawn){paint();drawn=slot}
    schedule();
  }
  function reset(){
    stop();status();paint();schedule();
  }
  function seek(t,a=air){
    if(!Number.isFinite(t)||!Number.isFinite(a)||a<0||a>Number.MAX_SAFE_INTEGER)throw Error('Invalid seek');
    ms=Math.max(0,Math.min(duration,t));air=a;playing=false;reset();
  }
  function jump(i){if(cues[i])seek(cues[i].at)}
  function toggle(){
    if(!playing){
      if(ms>=duration)ms=0;
      else if(stepped && ms===cues[active+1]?.at-1)ms++;
    }
    playing=!playing;
    reset();
  }
  function closePanel(){
    if(sheet.hidden)return;
    sheet.hidden=true;
    el(list.hidden?'.notes':'.index').focus({preventScroll:true});
  }
  function panel(notes){
    if(!sheet.hidden && list.hidden===notes)return closePanel();
    sheet.hidden=false;list.hidden=notes;
    el('.sheet strong').textContent=notes?'Speaker notes':'Cues';
    el('.sheet p').hidden=!notes;
    el('.sheet label').hidden=notes;
    if(!notes)el('[aria-current]').focus({preventScroll:true});
    else el('.close').focus({preventScroll:true});
  }
  const stage=el('.stage'),art=el('.art'),lens=el('.zoom');
  function zoom(enabled=!stage.classList.contains('detail')){
    stage.classList.toggle('detail',enabled);
    lens.setAttribute('aria-pressed',enabled);
    lens.title=enabled?'Fit the diagram (Z)':'Magnify and pan (Z)';
    lens.setAttribute('aria-label',lens.title);
    if(enabled){
      art.style.setProperty('--factor',art.clientWidth<620?'270%':'180%');
      art.scrollTo((art.scrollWidth-art.clientWidth)/2,(art.scrollHeight-art.clientHeight)/2);
    }else art.scrollTo(0,0);
  }
  lens.onclick=()=>zoom();
  lens.setAttribute('aria-pressed',false);
  let pan;
  art.onpointerdown=e=>{
    if(e.pointerType!=='mouse'||e.button!==0||!stage.classList.contains('detail')||e.target.closest('[data-inspect]'))return;
    pan=[e.clientX+art.scrollLeft,e.clientY+art.scrollTop];
    art.setPointerCapture(e.pointerId);
  };
  art.onpointermove=e=>{
    if(pan&&art.hasPointerCapture(e.pointerId))art.scrollTo(pan[0]-e.clientX,pan[1]-e.clientY);
  };
  art.onlostpointercapture=()=>{pan=null};
  function clean(){
    root.classList.remove('theatre');
    status();
  }
  async function fullscreen(){
    if(expanded()){
      clean();
      if(document.fullscreenElement===root)await document.exitFullscreen();
    }else{
      root.classList.add('theatre');
      status();
      try{await root.requestFullscreen()}catch{/* CSS fallback for embedded displays */}
    }
  }
  el('.prev').onclick=()=>jump(active-1);
  el('.next').onclick=()=>jump(active+1);
  el('.expand').onclick=fullscreen;
  media.onclick=toggle;
  el('.tags').onclick=()=>{labels=!labels;reset()};
  el('.air').onclick=()=>{breeze=!breeze;reset()};
  el('.index').onclick=()=>panel(false);
  el('.notes').onclick=()=>panel(true);
  el('.close').onclick=closePanel;
  function step(on){el('.sheet input').checked=stepped=on;reset()}
  el('.sheet input').onchange=e=>step(e.target.checked);
  el('select').onchange=e=>{speed=+e.target.value;reset()};
  scrub.oninput=()=>seek(+scrub.value);
  const ruler=el('.scrub');
  ruler.onpointermove=e=>{
    const rect=rail.getBoundingClientRect();
    const f=Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width));
    tip.hidden=false;
    const t=Math.round(duration*f);
    tip.textContent=precise(t)+' · '+cues[show.cueAt(t)].title;
    tip.style.left=Math.max(tip.offsetWidth/2,Math.min(rect.width-tip.offsetWidth/2,rect.width*f))+'px';
  };
  ruler.onpointerleave=ruler.onpointercancel=()=>{tip.hidden=true};
  on(document,'fullscreenchange',()=>{if(!document.fullscreenElement)clean()});
  on(document,'visibilitychange',()=>{stop();schedule()});
  on(document,'pointerdown',e=>{
    if(!sheet.hidden&&!sheet.contains(e.target)&&!e.target.closest('.notes,.index'))closePanel();
  });
  on(motion,'change',()=>{if(motion.matches){playing=breeze=false;reset()}});
  on(document,'keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||document.querySelector('dialog[open]'))return;
    if(e.key==='Escape'){
      if(!sheet.hidden)closePanel();
      else if(stage.classList.contains('detail'))zoom(false);
      else if(expanded())fullscreen();
      return;
    }
    if(e.target.matches('input:not([type=range]),select,textarea,[contenteditable]'))return;
    if(e.target===scrub && ['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return;
    if(e.key===' ' && e.target.matches('button'))return;
    const doIt={
      ' ':toggle,ArrowLeft:()=>jump(active-1),ArrowRight:()=>jump(active+1),
      PageUp:()=>jump(active-1),PageDown:()=>jump(active+1),Home:()=>seek(0),End:()=>seek(duration),
      z:()=>{if(lens.offsetWidth)zoom()},i:()=>explore.click(),a:()=>el('.air').click(),l:()=>el('.tags').click(),f:fullscreen,n:()=>!el('.notes').hidden&&el('.notes').click(),
      ',':()=>seek(Math.floor(ms)-1),'.':()=>seek(Math.floor(ms)+1)
    }[e.key];
    if(doIt){e.preventDefault();doIt()}
  });
  const visibility=new IntersectionObserver(([entry])=>{
    inView=entry.isIntersecting;stop();schedule();
  });
  const size=new ResizeObserver(()=>{if(active>=0)cue(active)});
  visibility.observe(root);size.observe(root);
  reset();
  return {state,scene,seek,jump,toggle,fullscreen,zoom,step,notes(on){if(!on && list.hidden)closePanel();el('.notes').hidden=!on||!cues.some(c=>c.notes)},hold(on){held=on;stop();schedule()},pause:()=>{if(playing)toggle()},
    destroy(){disposed=true;stop();size.disconnect();visibility.disconnect();abort.abort();root.replaceChildren()}};
}
