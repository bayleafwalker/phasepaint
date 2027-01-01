import {createShow} from './show.mjs';

// The portable reading and print view. One validated show supplies every
// drawing. Mount only visible plates, or all plates during a print pass.
export function guide(root,data){
  const show=createShow(data);
  const el=q=>root.querySelector(q);
  const poses=document.getElementById('poses').textContent;
  const initial=JSON.parse(poses);
  const page='<!doctype html>\n'+document.documentElement.outerHTML;
  root.innerHTML=`<style>
    *{box-sizing:border-box}
    :root{font:17px/1.5 system-ui,sans-serif;background:#f6f8fb;color:#142642}
    body,h1,h2,p{margin:0}
    main{width:min(94%,1220px);margin:auto;overflow-wrap:anywhere}
    header,nav,.bar,.step{display:flex;align-items:center;gap:14px}
    header{border-bottom:1px solid #bdc9d9;padding:16px 0;justify-content:space-between}
    header b{display:flex;align-items:center;gap:10px;font-size:19px;letter-spacing:-.7px}
    button{font:600 15px/1.25 system-ui,sans-serif;cursor:pointer;background:transparent;color:inherit;
      border:1px solid #9bb0c9;border-radius:7px;min-height:42px;padding:7px 15px}
    button:hover{background:#e2ebf6}
    :focus-visible{outline:3px solid #db681b;outline-offset:3px}
    #save{background:#204fa0;border-color:transparent;color:white}
    #save:hover{background:#133e88}
    h1{font:normal clamp(36px,5.5vw,72px)/1.07 Georgia,serif;letter-spacing:-.045em;margin:28px 0 12px}
    .hint{color:#405573;margin-bottom:26px}
    article{border-bottom:1px solid #bdc9d9;margin-bottom:36px}
    section{border-top:1px solid #bdc9d9;display:grid;grid-template-columns:1.9fr 1fr;
      gap:clamp(20px,4vw,60px);padding:36px 0;align-items:center}
    .caption{grid-column:2;grid-row:1}
    .step{color:#245295;font-variant-numeric:tabular-nums;font-size:15px;justify-content:space-between}
    a{color:inherit;text-underline-offset:4px;text-decoration-thickness:1px;font-weight:650}
    section:target a{background:#d7e8ff}
    h2{font:normal clamp(27px,2.7vw,41px)/1.1 Georgia,serif;margin:14px 0;letter-spacing:-.036em}
    .caption p{color:#364e6c;font-size:clamp(17px,1.42vw,20px)}
    .diagram{border-radius:11px;overflow:hidden;background:#0a162b;color:white;min-width:0}
    .plate{aspect-ratio:2}
    .bar{padding:9px 14px;border-top:1px solid #344b68}
    .bar button{background:#72f1cf;color:#0b2836;border:0;width:6em;padding:6px;min-height:38px}
    .bar button:hover{background:#b4ffed}
    .bar input{flex:1;min-width:50px;height:34px;margin:0;cursor:ew-resize;accent-color:#72f1cf}
    .bar small{font-size:15px;min-height:38px;display:flex;align-items:center;color:#c5d5e9}
    @media screen and (max-width:820px){
      section{display:flex;flex-direction:column;align-items:stretch;padding:24px 0;gap:18px}
      .hint{margin-bottom:20px}.caption{max-width:60ch}h2{margin:10px 0}
    }
    @media screen and (max-width:530px){
      header,nav{gap:7px}header b{font-size:17px;gap:6px}header svg{display:none}
      button{font-size:14px;padding-inline:9px}h1{margin-top:22px}
      .bar{gap:9px;padding:7px 9px}.bar button{font-size:14px}
    }
    @media print{
      @page{size:auto;margin:12mm 15mm}
      *{print-color-adjust:exact}
      :root{background:white}
      main{width:100%}header,.bar,.hint{display:none}
      h1{font-size:17pt;margin:0 0 3mm}
      article{border:0;margin:0}
      section{display:block;padding:3mm 0 4mm;break-inside:avoid}
      section:nth-child(2n+3){break-before:page}
      .step{float:right;gap:9pt;font-size:9pt;margin:1mm 0 1mm 4mm}
      a{text-decoration:none}h2{font:650 13pt/1.18 system-ui,sans-serif;margin:0 0 1mm;letter-spacing:0}
      .caption p{font-size:10pt;line-height:1.3}
      .diagram{width:min(100%,152mm);margin:3mm auto 0;border-radius:2mm;clear:both}
    }
  </style>
  <header><b><svg width="32" height="27" viewBox="0 0 34 27" aria-hidden="true" fill="#204fa0">
  <path d="M1 14Q8 8 17 13T33 12V16Q25 21 17 17T1 18ZM1 22Q8 16 17 21T33 20V24Q25 29 17 25T1 26ZM2 9Q16-9 32 8Q25 12 17 9T2 9Z"/></svg>Phasepaint</b>
  <nav><button id="print">Print</button><button id="save">Save a copy</button></nav></header>
  <h1 dir="auto"></h1><p class="hint">Play each step or drag its timeline. Printing and saving keep the frames you choose.</p>
  <article></article>`;
  el('h1').textContent=document.title=data.title;
  let active,handle=0,last,origin,slot,printing=false;
  const rows=data.cues.map((cue,i)=>{
    const start=cue.at,end=data.cues[i+1]?data.cues[i+1].at-1:data.duration;
    const section=document.createElement('section');
    section.id='step-'+cue.id;
    section.innerHTML=`<div class="caption"><div class="step"><a></a><span></span></div>
      <h2 dir="auto"></h2><p dir="auto"></p></div>
      <div class="diagram"><div class="plate"></div><div class="bar"></div></div>`;
    const get=q=>section.querySelector(q);
    const link=get('a');
    link.href='#'+section.id;
    link.textContent='Step '+(i+1);
    get('h2').textContent=cue.title===data.title&&cue.label?cue.label:cue.title;
    get('p').textContent=cue.body;
    el('article').append(section);
    const row={end,plate:get('.plate'),time:get('span'),
      ms:initial[i][0],air:initial[i][1],labels:initial[i][2]};
    if(start===end)get('.bar').innerHTML='<small>Single instant</small>';
    else{
      get('.bar').innerHTML='<button>Play step</button><input type="range" step="1">';
      const input=row.input=get('input');
      input.min=start;input.max=end;
      input.setAttribute('aria-label','Step '+(i+1)+' · '+cue.title);
      input.oninput=()=>{
        pause();
        row.ms=row.air=+input.value;
        row.resume=true;
        paint(row);
      };
      row.button=get('button');
      row.button.onclick=()=>{
        const playing=active===row;
        pause();
        if(playing)return;
        if(!row.resume||row.ms===end)row.ms=row.air=start;
        active=row;paint(row);schedule();
      };
    }
    paint(row);
    return row;
  });
  function paint(row){
    const ms=Math.floor(row.ms),time=(ms/1000).toFixed(3)+' s';
    row.view?.seek(ms,row.air,row.labels);
    row.time.textContent=time;
    if(!row.input)return;
    row.input.value=ms;
    row.input.setAttribute('aria-valuetext',time);
    const label=active===row?'Pause':row.ms===row.end?'Replay':row.resume?'Resume':'Play step';
    if(row.button.textContent!==label)row.button.textContent=label;
  }
  function mount(row){
    if(row.visible||printing){
      if(!row.view){row.view=show.mount(row.plate);paint(row)}
    }else if(row.view){
      row.plate.replaceChildren();row.view=null;
    }
  }
  function pause(){
    if(!active)return;
    const row=active;
    active=null;row.resume=true;
    paint(row);schedule();
  }
  function frame(t){
    handle=0;
    const row=active;
    if(!row||!row.visible||printing||document.hidden)return;
    origin??=t;
    const dt=Math.min(row.end-row.ms,Math.max(0,t-(last??t)));
    last=t;row.ms+=dt;row.air+=dt;
    if(row.ms===row.end){pause();return}
    const next=Math.floor((t-origin+.5)*.06);
    if(next!==slot){slot=next;paint(row)}
    handle=requestAnimationFrame(frame);
  }
  function schedule(){
    cancelAnimationFrame(handle);handle=0;
    last=origin=slot=undefined;
    if(active?.visible&&!printing&&!document.hidden)handle=requestAnimationFrame(frame);
  }
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const row=rows.find(r=>r.plate===entry.target);
      row.visible=entry.isIntersecting;mount(row);
      if(row===active)schedule();
    }
  });
  rows.forEach(row=>observer.observe(row.plate));
  document.addEventListener('visibilitychange',schedule);
  window.addEventListener('beforeprint',()=>{printing=true;schedule();rows.forEach(mount)});
  window.addEventListener('afterprint',()=>{printing=false;rows.forEach(mount);schedule()});
  el('#print').onclick=()=>window.print();
  el('#save').onclick=()=>{
    pause();
    const frames=JSON.stringify(rows.map(r=>[Math.floor(r.ms),r.air,r.labels]));
    const tag='id="poses">';
    const html=page.replace(tag+poses,()=>tag+frames);
    const a=document.createElement('a');
    a.download=(data.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'phasepaint')+'-guide.html';
    a.href=URL.createObjectURL(new Blob([html],{type:'text/html'}));a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
