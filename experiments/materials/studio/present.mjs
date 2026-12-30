import {drawScene, validateDrawing} from './reader.mjs';

// These two held observations are copied from the queue study at exactly 10 s.
// The tests compare both rows to its event model. No simulator is shipped.
export function queueSnapshot(id='retries') {
  const options = [
    ['retries','Retries · 10 s',[900,57,5,8,764,66]],
    ['valid','All valid · 10 s',[900,0,4,0,896,0]],
    ['missing','No signal',null],
  ];
  const sample=options.find(entry=>entry[0]===id);
  if (!sample) throw Error('Unknown queue snapshot');
  const [,title,row]=sample;
  const signals=row ? {} : null;
  if (row) ['arrived','waiting','busy','delayed','done','dead'].forEach((key,i)=>{
    signals[key]={type:'u32',unit:key==='busy'?'workers':'messages',value:row[i]};
  });
  return {id,title,signals,options:options.map(([key,label])=>[key,label])};
}

export function printPages(drawing, ms, sample=queueSnapshot('missing')) {
  const sheets = document.createElement('section');
  sheets.className = 'sheets';
  for (const [i,c] of drawing.cues.entries()) {
    const page=document.createElement('article');
    const heading=document.createElement('div'), pic=document.createElement('div'), notes=document.createElement('div');
    heading.textContent = drawing.title+'  /  '+(i+1)+' · '+c.title;
    heading.dir=notes.dir='auto';
    notes.textContent=c.caption;
    page.append(heading,pic,notes);
    sheets.append(page);
    const svg=drawScene(pic,drawing,c.id,ms,sample.signals);
    if (svg.querySelector('[data-signal]')) heading.textContent+='  /  Queue simulation · '+sample.title;
  }
  return sheets;
}

// Each view prints at the same instant, regardless of navigation history.
export function installPrint(getDrawing, getTime, getSample=()=>queueSnapshot('missing')) {
  const css = document.createElement('style');
  css.textContent = `
    .sheets{display:none}
    @page{size:landscape;margin:10mm}
    @media print {
      body{margin:0!important;padding:0!important;background:white!important}
      body > :not(.sheets){display:none!important}
      body .sheets{display:block;color:#182c28;font:11pt/1.3 system-ui;print-color-adjust:exact}
      .sheets article{break-after:page;overflow-wrap:anywhere;white-space:pre-wrap}
      .sheets article:last-child{break-after:auto}
      .sheets article>div:nth-child(2){max-width:215mm;max-height:121mm;margin:3mm auto}
      .sheets article>div:first-child{font-weight:bold}
    }`;
  document.head.append(css);
  let page;
  window.addEventListener('beforeprint',()=>{
    page?.remove();
    page=printPages(getDrawing(),getTime(),getSample());
    document.body.append(page);
  });
  window.addEventListener('afterprint',()=>page?.remove());
}

export function mountReader(d, cueId, snapshotId='retries') {
  validateDrawing(d);
  const css = document.createElement('style');
  css.textContent = `
    *{box-sizing:border-box}
    body{background:#152e2b;color:#f5f4ed;margin:0;font:16px/1.4 system-ui,sans-serif}
    main{max-width:min(90rem,clamp(38rem,177.78vh - 26rem,100%));padding:clamp(.7rem,3vw,2rem);margin:auto}
    header,nav{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap}
    header{margin:0 0 1rem}
    h1{font-size:clamp(1.05rem,2.4vw,1.55rem);font-weight:500;line-height:1.2;overflow-wrap:anywhere;margin:0 auto 0 0}
    button,select{color:inherit;font:inherit;font-size:.88rem;padding:.45rem .8rem;border:1px solid #76968e;border-radius:4px;background:none;cursor:pointer;min-height:42px;overflow-wrap:anywhere}
    select{background:#152e2b}
    #samplebar{margin-top:.8rem;color:#c9e2dc;font-size:.9rem}
    #samplebar label{display:inline-flex;align-items:center;gap:.45rem;flex-wrap:wrap;margin-right:.65rem}
    button:hover{border-color:white}
    button[aria-current=true]{background:#e5f3d9;color:#152e2b}
    button:focus-visible,select:focus-visible{outline:3px solid #ffbd5b;outline-offset:3px}
    nav{margin-top:1rem}
    p{margin:1rem 0;font-size:clamp(1rem,2vw,1.28rem);white-space:pre-wrap;overflow-wrap:anywhere}
    small,details{display:block;color:#bccec7;margin-top:1rem}
    details{overflow-wrap:anywhere;white-space:pre-wrap}
    summary{cursor:pointer}
    details li{color:#f5f4ed;margin:.45rem 0}
    @media(max-width:500px){h1{flex-basis:100%}}
  `;
  document.head.append(css);
  const main=document.createElement('main');
  main.innerHTML='<header><h1 dir="auto"></h1><button id="motion"></button><button id="print">Print cues</button></header><div id="view"></div><div id="samplebar" hidden><label>Queue simulation <select id="snapshot"></select></label>Fixed sample · The marks have their own clock.</div><p dir="auto" aria-live="polite"></p><nav aria-label="Cues"></nav><details><summary>Read labels and routes</summary><ul></ul></details><small>← → Change cue · Space toggles motion</small>';
  document.body.append(main);
  main.querySelector('details').open=matchMedia('(max-width: 520px)').matches;
  const get=sel=>main.querySelector(sel);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let ms=620, last=0, timer, running=!reduced.matches, index=0, visible=true;
  let sample;
  function show(i, sameCue=false) {
    index = (i+d.cues.length)%d.cues.length;
    const c=d.cues[index];
    const svg=drawScene(get('#view'),d,c.id,ms,sample.signals);
    const readings=new Map([...svg.querySelectorAll('[data-signal]')].map(g=>[g.dataset.id,g.getAttribute('aria-label')]));
    get('#samplebar').hidden=!readings.size;
    get('p').textContent=c.caption;
    const visible=[...d.items,...c.items];
    const names=new Map(visible.map(o=>[o.id,o.text || o.id]));
    get('ul').replaceChildren(...visible.filter(o=>o.type!=='ink').map(o=>{
      const item=document.createElement('li');
      const path=[names.get(o.from),names.get(o.to)];
      item.dir='auto';
      if (o.lang) item.lang=o.lang;
      item.textContent=o.type==='link'?(o.reverse?path.reverse():path).join(' → '):readings.get(o.id) || names.get(o.id);
      return item;
    }));
    if (!sameCue) schedule();
    [...get('nav').children].forEach((b,j)=>b.setAttribute('aria-current',String(index===j)));
  }
  function load(drawing,first,observation='retries') {
    d=validateDrawing(drawing);
    sample=queueSnapshot(observation);
    get('#snapshot').replaceChildren(...sample.options.map(([key,label])=>new Option(label,key)));
    get('#snapshot').value=sample.id;
    document.title=get('h1').textContent=d.title || 'Untitled';
    get('nav').replaceChildren(...d.cues.map((c,i)=>{
      const b=document.createElement('button');
      b.textContent=(i+1)+' · '+(c.title || 'Untitled');
      b.onclick=()=>show(i);
      return b;
    }));
    show(Math.max(0,d.cues.findIndex(c=>c.id===first)));
  }
  get('#snapshot').onchange=e=>{sample=queueSnapshot(e.target.value);show(index,true);};
  function schedule() {
    clearInterval(timer);
    get('#motion').textContent=running?'Pause':'Play';
    last=performance.now();
    const moving=[...d.items,...d.cues[index].items].some(o=>o.type==='link' && o.moving!==false);
    get('#motion').hidden=!moving;
    if (moving && running && visible && !document.hidden) timer=setInterval(()=>{
      const now=performance.now();
      ms+=now-last;
      last=now;
      drawScene(get('#view'),d,d.cues[index].id,ms,sample.signals);
    },40);
  }
  get('#motion').onclick=()=>{running=!running;schedule()};
  get('#print').onclick=()=>window.print();
  window.addEventListener('keydown',e=>{
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest('select')) return;
    if (e.key==='ArrowRight') show(index+1);
    else if (e.key==='ArrowLeft') show(index-1);
    else if (e.code==='Space' && !e.target.closest('button,summary,input')) get('#motion').click();
    else return;
    e.preventDefault();
  });
  reduced.addEventListener('change',()=>{if(reduced.matches){running=false;schedule()}});
  document.addEventListener('visibilitychange',schedule);
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;schedule();});
  observer.observe(get('#view'));
  installPrint(()=>d,()=>ms,()=>sample);
  load(d,cueId,snapshotId);
  return load;
}

export function exportReader(d, cueId, snapshotId='retries') {
  validateDrawing(d);
  if (!d.cues.some(c=>c.id===cueId)) throw Error('Unknown opening cue.');
  // Only the validated public drawing travels. Source history, locks, UI,
  // pending text and proposal buffers are absent. No fetch even when saving.
  const data = JSON.stringify([d,cueId,queueSnapshot(snapshotId).id],(k,v)=>k==='locked'?undefined:v)
    .replaceAll('<','\\u003c').replaceAll('&','\\u0026');
  const code=[validateDrawing,drawScene,queueSnapshot,printPages,installPrint,mountReader].map(fn=>fn.toString()).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Phasepaint · Drawing</title></head><body>
<script type="application/json" id="drawing">${data}</script>
<script>"use strict";${code}
mountReader(...JSON.parse(document.getElementById("drawing").textContent));
</script></body></html>`;
}
