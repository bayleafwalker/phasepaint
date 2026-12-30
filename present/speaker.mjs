import {createShow} from './show.mjs';

// A same-origin companion window. No messages or external address needed.
// All control stays with the original player and its single pair of clocks.
export function speaker(win,reader,closed){
  const doc=win.document;
  win.opener=null;
  doc.title='Speaker view · Phasepaint';
  const css=doc.createElement('style');
  css.textContent=`
    *{box-sizing:border-box}
    body{margin:0 auto;max-width:860px;background:#0a1422;color:#edf6ff;color-scheme:dark;font:500 16px/1.45 system-ui,sans-serif}
    header,nav,.options{display:flex;align-items:center;gap:12px}
    header{justify-content:space-between;font-variant-numeric:tabular-nums;padding:16px 22px;background:#13243a}
    strong{color:#74efd0}time{font-size:20px;letter-spacing:.02em}
    main,footer{padding:18px 22px}main{overflow-wrap:anywhere}
    h1,h2{margin:7px 0;letter-spacing:-.03em;line-height:1.16}
    h1{font-size:30px}h2{font-size:20px}
    .notes{font-size:21px;white-space:pre-wrap;margin:12px 0 20px;min-height:80px}
    section{border-top:1px solid #293a4f;padding:14px 0}
    p{margin:4px 0 12px}.preview{aspect-ratio:2;width:100%;max-width:480px;overflow:hidden;border-radius:8px}
    footer{position:sticky;bottom:0;background:#0a1422;border-top:1px solid #293a4f}
    button{font:inherit;border:0;border-radius:8px;background:#20354e;color:inherit;padding:10px 15px;cursor:pointer}
    button:disabled{opacity:.42;cursor:default}
    nav button{flex:1}
    .start{background:#74efd0;color:#09243a;font-weight:650}
    .options{justify-content:space-between;font-size:14px;margin-top:12px}
    input{accent-color:#74efd0;vertical-align:middle;width:18px;height:18px}
    small,p,.options{color:#acc1d9}
    header button{font-size:13px;padding:7px 10px}
    @media(max-width:470px){header,main,footer{padding:12px}nav{gap:7px}button{padding-inline:6px}.options{flex-wrap:wrap}}
  `;
  doc.head.append(css);
  doc.body.innerHTML=`
    <header><strong>Speaker view</strong><time>0:00</time><button class="reset">Reset timer</button></header>
    <main>
      <strong class="progress"></strong><h1></h1>
      <div class="notes"></div>
      <section><small>Up next</small><h2></h2><p></p><div class="preview"></div></section>
    </main>
    <footer><nav><button class="prev">← Previous</button><button class="start"></button><button class="next">Next →</button></nav>
      <div class="options"><label><input type="checkbox"> Pause after each cue</label><span></span></div>
    </footer>`;
  const el=q=>doc.querySelector(q);
  const fmt=t=>Math.floor(t/60000)+':'+String(Math.floor(t/1000)%60).padStart(2,'0');
  let start=performance.now(),data,view,active=-1,timer,displayed='',ended=false;
  function tick(){
    if(win.closed)return close();
    el('time').textContent=fmt(performance.now()-start);
  }
  function close(){
    if(ended)return;
    ended=true;
    clearInterval(timer);
    if(!win.closed)win.close();
    closed();
  }
  function update(show,s){
    if(ended||win.closed)return;
    if(data!==show){
      data=show;
      active=-1;
      view=createShow(show).mount(el('.preview'));
    }
    const {cues,duration}=data;
    if(s.active!==active){
      active=s.active;
      const cue=cues[active],next=cues[active+1];
      el('.progress').textContent='Cue '+(active+1)+' of '+cues.length;
      el('h1').textContent=cue.title;
      el('.notes').textContent=cue.notes||cue.body||'No notes for this cue.';
      el('small').textContent=next?'Up next':'Last cue';
      el('h2').textContent=next?.title||'End of presentation';
      el('p').textContent=next?.body||'';
      el('.preview').hidden=!next;
      if(next)view.seek(next.at,s.air,s.labels);
      el('.prev').disabled=!active;
      el('.next').disabled=!next;
      win.scrollTo(0,0);
    }
    const button=s.playing?'Pause':s.ms===duration?'Replay':'Play';
    if(el('.start').textContent!==button)el('.start').textContent=button;
    el('input').checked=s.stepped;
    const time=fmt(s.ms)+' / '+fmt(duration);
    if(time!==displayed)el('.options span').textContent=displayed=time;
  }
  el('.reset').onclick=()=>{start=performance.now();tick()};
  el('.start').onclick=()=>reader().toggle();
  el('.prev').onclick=()=>reader().jump(active-1);
  el('.next').onclick=()=>reader().jump(active+1);
  el('input').onchange=e=>reader().step(e.target.checked);
  win.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey)return;
    if(['ArrowRight','PageDown'].includes(e.key))el('.next').click();
    else if(['ArrowLeft','PageUp'].includes(e.key))el('.prev').click();
    else if(e.key===' '&&!e.target.matches('button,input'))el('.start').click();
    else if(e.key==='Escape')close();
    else return;
    e.preventDefault();
  });
  timer=setInterval(tick,1000);
  win.addEventListener('pagehide',close,{once:true});
  return {update,close,focus:()=>win.focus()};
}
