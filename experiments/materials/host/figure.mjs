import {read} from '../recording/trace.mjs';
import {Clock, cueFor, checkScore} from './time.mjs';
const keys=['arrived','waiting','busy','delayed','done','dead','ageMs','activity'];
const labels=['Arrived','Waiting','At work','On delay','Delivered','Dead letters'];
const sheet=new URL('./figure.css',import.meta.url).href;
const names=['in','wait','work','back','done','dead'];
const seconds=ms=>(ms/1000).toFixed(1)+' s';
const now=()=>Math.floor(performance.now());
const makeTag=(name,text)=>{const node=document.createElement(name);node.textContent=text;return node;};
export async function bytes(url,limit) {
  if (url.origin!==location.origin || url.username || url.password) throw Error('Use a local publication');
  const response=await fetch(url,{mode:'same-origin',redirect:'error'});
  if(!response.ok||!response.body) throw Error('Recording unavailable');
  const reader=response.body.getReader(), chunks=[];
  let size=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>limit){await reader.cancel();throw RangeError('Resource too large');}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const b=new Uint8Array(size);
  let p=0; for(const chunk of chunks){b.set(chunk,p);p+=chunk.length;}
  return b;
}
const catalog=new Map();
export async function publication(src) {
  const url=new URL(src,document.baseURI);
  if(!catalog.has(url.href)) catalog.set(url.href,(async()=>{
    const source=await bytes(url,256*1024);
    const score=checkScore(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(source)));
    const data=new Map();
    for(const cue of score.cues) {
      const info=score.runs?.[cue.run];
      if(info?.kind!=='simulation'||info.model!=='fifo-v1'||info.hz!==3600||
         !Number.isSafeInteger(info.attempts)||info.attempts<0||
         !Number.isSafeInteger(info.completionTick)||info.completionTick<0||
         JSON.stringify(info.columns)!==JSON.stringify(keys)) throw Error('Unknown signal binding');
    }
    const load=async id=>{
      const cue=cueFor(score.cues,id);
      const key=cue.run;
      if(!data.has(key)) data.set(key,bytes(new URL(key+'.frames',url),1024*1024)
        .then(input=>{
          const trace=read(input);
          if(trace.width!==8||trace.count>20000||trace.step!==100||
             score.cues.some(c=>c.run===key&&c.atMs>trace.durationMs))throw Error('Unsupported recording');
          for(let i=0;i<trace.count;i++)checkedRow(trace,i*trace.step);
          return {trace,recording:()=>input.slice()};
        }).catch(e=>{data.delete(key);throw e;}));
      return {cue,...await data.get(key),info:score.runs[key]};
    };
    return {score,load};
  })().catch(e=>{catalog.delete(url.href);throw e;}));
  return catalog.get(url.href);
}

export function checkedRow(trace,ms) {
  const row=trace.at(ms);
  const [total,waiting,busy,delayed,done,dead,,mask]=row;
  if(total!==waiting+busy+delayed+done+dead||busy>5||mask>31) throw Error('Message imbalance');
  return row;
}

class PhaseFigure extends HTMLElement {
  static observedAttributes=['src','view'];
  connectedCallback(){
    if(!this.shadowRoot){
      const root=this.attachShadow({mode:'open'});
      // Keep the stylesheet mounted across views, including after disconnect.
      root.innerHTML=`<link rel="stylesheet" href="${sheet}"><div></div>`;
      this.content=root.lastElementChild;
    }
    this.visible=!document.hidden;
    this.onVisibility=()=>this.schedule();
    document.addEventListener('visibilitychange',this.onVisibility);
    this.observer=new IntersectionObserver(entries=>{
      for(const entry of entries) if(entry.target===this.surface)this.visible=entry.isIntersecting;
      this.schedule();
    });
    this.followVisibilityOf(this);
    this.show();
  }
  // A second view can borrow this clock while the figure itself is hidden.
  followVisibilityOf(surface) {
    this.surface=surface;
    this.observer.disconnect();
    this.observer.observe(surface);
  }
  disconnectedCallback(){
    ++this.generation;
    this.observer?.disconnect();
    document.removeEventListener('visibilitychange',this.onVisibility);
    clearTimeout(this.timer);
  }
  attributeChangedCallback(){if(this.isConnected)this.show();}
  generation=0;
  async show(){
    const generation=++this.generation;
    clearTimeout(this.timer);
    this.clock=null;
    this.trace=null;
    this.content.replaceChildren(makeTag('p','Opening recording…'));
    try{
      const pub=await publication(this.getAttribute('src')||'runs/views.json');
      const id=this.getAttribute('view')||pub.score.start;
      const run=await pub.load(id);
      if(generation!==this.generation || !this.isConnected)return;
      Object.assign(this,run);
      this.clock=new Clock(run.cue.atMs,now());
      this.mount();
      this.paint();
      this.dispatchEvent(new CustomEvent('ready',{detail:{id}}));
    } catch(e) { if(generation===this.generation)this.fail(e); }
  }
  fail(error) {
    clearTimeout(this.timer);
    this.clock=null;
    this.trace=null;
    this.content.replaceChildren(makeTag('p','This view could not be verified. No counts to show.'));
    this.dispatchEvent(new CustomEvent('unavailable',{detail:error.message}));
  }
  mount(){
    const root=this.content;
    root.innerHTML=`<section aria-label="Recorded queue"><div class="rule"></div>
    <dl>${labels.map((s,i)=>`<div class="${names[i]}" data-field="${keys[i]}"><dt>${s}</dt><dd></dd></div>`).join('')}</dl>
    <div class="chart"><svg viewBox="0 0 640 64" aria-label="Waiting and dead letters over the recorded interval" role="img" preserveAspectRatio="none">
      <path class="waiting-line"/><path class="dead-line"/><path class="cursor" d="M0 0V64"/></svg></div>
    <div class="legend"><span>Waiting</span><span>Dead letters</span><span class="scale"></span></div>
    <div class="transport"><button type="button" class="play">Play</button>
    <input type="range" min="0" aria-label="Simulation time">
    <output aria-live="off"></output><button type="button" class="pin">Reset</button></div>
    <div class="detail"></div></section>`;
    const q=s=>root.querySelector(s);
    this.inputs={play:q('.play'),slider:q('input'),time:q('output'),cursor:q('.cursor'),counts:[...root.querySelectorAll('dd')]};
    const {info,trace,cue}=this, {rules}=info;
    const desc=[rules.rate+' / s',rules.bad?'Every tenth invalid':'All valid',
      rules.limit===1?'One attempt':rules.limit+' attempts allowed'];
    if(rules.outage) desc.push('Outage 4–6 s');
    if(rules.classified) desc.push('Skip permanent failures');
    q('.rule').textContent=desc.join('   ·   ');
    q('.detail').textContent='Whole run   ·   '+info.attempts.toLocaleString('en-US')+' attempts   ·   Last completion at '+(info.completionTick/info.hz).toFixed(3)+' s';
    q('[data-field="'+cue.focus+'"]').classList.add('focus');
    const {play,slider}=this.inputs;
    slider.step=String(trace.step); slider.max=String(trace.durationMs);
    play.onclick=()=>this.toggle();
    slider.oninput=()=>this.seek(Number(slider.value));
    q('.pin').onclick=()=>this.seek(cue.atMs);
    const rows=Array.from({length:trace.count},(_,i)=>checkedRow(trace,i*trace.step));
    const max=Math.max(1,...rows.map(row=>Math.max(row[1],row[5])));
    q('.scale').textContent='0–'+max+' messages';
    for (const [k,name] of [[1,'waiting'],[5,'dead']]) {
      const path=rows.map((row,i)=>(i?'L':'M')+(640*i/(rows.length-1)).toFixed(1)+' '+(62-row[k]*60/max).toFixed(1)).join('');
      q('.'+name+'-line').setAttribute('d',path);
    }
  }
  toggle(){
    if (!this.clock)return;
    const time=now();
    if(this.clock.at(time)>=this.trace.durationMs)this.clock.seek(0,time);
    this.clock.play(!this.clock.running,time);
    this.paint(); this.schedule();
  }
  seek(ms){
    if (!this.clock)return;
    const t=now();
    this.clock.play(false,t);this.clock.seek(Math.min(ms,this.trace.durationMs),t);
    this.paint(); this.schedule();
  }
  get positionMs(){return this.trace?Math.min(this.trace.durationMs,this.clock.at(now())):null;}
  paint(){
    if(!this.trace)return;
    const ms=this.positionMs;
    if(ms===this.trace.durationMs)this.clock.play(false,now());
    const row=checkedRow(this.trace,ms);
    const {play,time,counts,slider,cursor}=this.inputs;
    const t=Math.floor(ms/this.trace.step)*this.trace.step;
    counts.forEach((el,k)=>el.textContent=String(row[k]));
    cursor.setAttribute('transform','translate('+(640*t/this.trace.durationMs)+' 0)');
    slider.value=String(t);slider.setAttribute('aria-valuetext',seconds(t));
    time.textContent=seconds(t); play.textContent=this.clock.running?'Pause':ms===this.trace.durationMs?'Replay':'Play';
    this.dispatchEvent(new CustomEvent('sample',{detail:{
      id:this.cue.id,ms:t,step:this.trace.step,durationMs:this.trace.durationMs,running:this.clock.running
    }}));
  }
  schedule(){
    clearTimeout(this.timer);
    if(!this.clock?.running||document.hidden||!this.isConnected||!this.visible)return;
    this.paint();
    if(this.clock.running)this.timer=setTimeout(()=>this.schedule(),this.trace.step-this.positionMs%this.trace.step);
  }
}
if(!customElements.get('phase-figure'))customElements.define('phase-figure',PhaseFigure);
