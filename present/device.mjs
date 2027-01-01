// Build the field check with node present/device.mjs. Its instrumentation
// lives outside the workshop, exports and shared reader.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createShow} from './show.mjs';
import {inspect} from './inspect.mjs';
import {player} from './player.mjs';
import {download} from './export.mjs';
import {samples} from '../experiments/materials/native-host/type-samples.mjs';

export function summarize(passes,duration,cues) {
  const gaps=[],seconds=Array(duration/1000).fill(0);
  let positions=0,reached=0,updates=0;
  for(const rows of passes){
    let last=-1,previous=-1,bin=-1,active=-1;
    for(const [wall,at,cue] of rows){
      if(!Number.isFinite(wall)||wall<0||wall<last||!Number.isFinite(at)||at<0||
        at>duration||at<=previous||!Number.isInteger(cue)||cue<0||cue>=cues||cue<active)
        throw Error('Invalid playback sequence');
      if(last>=0)gaps.push(wall-last);
      last=wall;previous=at;updates++;
      if(cue!==active){reached++;active=cue}
      const next=Math.floor(at*24/1000);
      if(next!==bin&&at<duration){
        seconds[Math.floor(at/1000)]++;
        positions++;
        bin=next;
      }
    }
  }
  gaps.sort((a,b)=>a-b);
  const gap=f=>gaps.length?Math.round(gaps[Math.ceil(gaps.length*f)-1]*10)/10:null;
  return {updates,reached,positions,positionsBySecond:seconds,p95GapMs:gap(.95),maxGapMs:gap(1)};
}

function check({show,samples,build}) {
  const $=s=>document.querySelector(s),demo=$('#demo'),status=$('#status');
  // Save the untouched document, before browser information or results exist.
  const source='<!doctype html>\n'+document.documentElement.outerHTML;
  const {duration,cues}=show,slots=duration*24/1000;
  const bars=Array.from({length:duration/1000},()=>$('#bars').appendChild(document.createElement('i')));
  const labels=samples.map(([id,lang,text])=>{
    const item=document.createElement('div');
    item.innerHTML='<div class="line"><h3></h3><small></small></div><svg class="specimen" viewBox="0 0 360 170"><foreignObject width="360" height="170"><div dir="auto"></div></foreignObject></svg>';
    item.querySelector('h3').textContent=({fi:'Finnish',ar:'Arabic',ja:'Japanese',en:'English'})[lang];
    const label=item.querySelector('foreignObject div');
    label.lang=lang;label.textContent=text;
    $('#samples').append(item);
    return {id,label,out:item.querySelector('small')};
  });
  function typeProof(){
    return labels.map(({id,label,out})=>{
      const range=document.createRange();
      range.selectNodeContents(label);
      const lines=new Set([...range.getClientRects()].filter(r=>r.width).map(r=>Math.round(r.top))).size;
      const clipped=label.scrollWidth>label.clientWidth||label.scrollHeight>label.clientHeight;
      const available=label.clientWidth>0&&label.clientHeight>0&&lines>0;
      out.textContent=!available?'Check by eye':clipped?'Clipped':lines+(lines===1?' line':' lines');
      out.toggleAttribute('data-alert',clipped);
      return {id,direction:getComputedStyle(label).direction,lines:available?lines:null,
        clipped:available?clipped:null,width:label.clientWidth,height:label.clientHeight};
    });
  }
  const short=$('#short'),long=$('#long'),start=$('#start'),save=$('#report'),log=$('#log');
  const ms=n=>n===null?'—':n.toFixed(1)+' ms';
  const now=()=>new Date().toISOString();
  const elapsed=t=>performance.now()-t;
  const size=()=>{
    const r=demo.querySelector('.art').getBoundingClientRect();
    return [Math.round(r.width),Math.round(r.height),devicePixelRatio];
  };
  const measure=passes=>summarize(passes,duration,cues.length);
  function paintBars(summary,passes,at){
    const limit=passes*24;
    for(const [i,b] of bars.entries()){
      const n=summary.positionsBySecond[i];
      b.style.setProperty('--level',100*n/limit+'%');
      b.classList.toggle('missed',n<limit&&(i+1)*1000<=at);
    }
  }
  function stats(s,total){
    $('#cues').textContent=s.reached+' / '+cues.length*total;
    $('#slots').textContent=s.positions+' / '+slots*total;
    $('#p95').textContent=ms(s.p95GapMs);
    $('#worst').textContent=ms(s.maxGapMs);
  }
  let run=null,result,pass,base,timer,lastSecond,selected=1;
  function message(text,warning=false){
    status.textContent=text;
    status.toggleAttribute('data-alert',warning);
  }
  function controls(on){
    start.textContent=on?'Stop check':result?'Run again':'Start check';
    start.classList.toggle('live',on);
    for(const button of [short,long,$('#offline'),$('#print')])button.disabled=on;
    save.hidden=on||!result;
  }
  function finish(reason){
    if(!run)return;
    const r=run;
    run=null;clearTimeout(timer);
    r.endedUTC=now();
    r.elapsedMs=elapsed(base);
    r.interrupted=reason;
    reader.hold(true);
    reader.pause();
    const counts=r.passes.map(p=>measure([p.updates]));
    const all=r.summary=measure(r.passes.map(p=>p.updates));
    const completed=r.passes.filter(p=>p.completed).length;
    r.completed=completed;
    const lost=r.requested*slots-all.positions;
    if(reason)message(reason+' The report records an incomplete run.',true);
    else if(all.reached!==cues.length*completed)message('Finished with skipped cues. See the report for the affected passes.',true);
    else message(lost?'Finished. Missed '+lost+' of '+(r.requested*slots)+' positions.':'Finished. Every cue and every position was visited.');
    const table=$('tbody');
    for(const [i,s] of counts.entries()){
      const tr=table.insertRow();
      for(const value of [i+1+(r.passes[i].completed?'':'*'),s.reached+'/'+cues.length,s.positions+'/'+slots,ms(s.p95GapMs),ms(s.maxGapMs)])
        tr.insertCell().textContent=value;
    }
    log.hidden=counts.length<2;
    $('summary').textContent=reason?'Pass details · * unfinished':'Pass details';
    $('#pass').textContent=reason?'Last pass · unfinished':completed===1?'One bar per second':'All '+completed+' passes combined';
    if(!reason){
      paintBars(all,completed,duration);
      $('#moment').textContent=completed+' / '+completed+(completed===1?' pass':' passes');
    }else{
      const at=pass.updates.at(-1)?.[1]??0;
      paintBars(counts.at(-1),1,at);
      $('#moment').textContent=(at/1000).toFixed(1)+' / 34 s';
    }
    stats(all,r.requested);
    result=r;
    controls(false);
  }
  function changed({ms:time,active,playing}){
    if(!run)return;
    const at=time,last=pass.updates.at(-1)?.[1];
    if(at!==last)pass.updates.push([elapsed(base),at,active]);
    const second=Math.floor(at/1000);
    if(second!==lastSecond){
      lastSecond=second;
      const s=measure([pass.updates]);
      paintBars(s,1,at);stats(s,1);
      $('#moment').textContent=second+' / 34 s';
    }
    if(!playing){
      const token=run;
      // Let the player finish its current frame before replaying.
      queueMicrotask(()=>{
        if(token!==run)return;
        if(time!==duration)return finish('Playback paused.');
        clearTimeout(timer);
        pass.completed=true;
        if(run.passes.length===run.requested)finish(null);
        else next();
      });
    }
  }
  function next(){
    pass={completed:false,updates:[]};
    run.passes.push(pass);
    $('#pass').textContent='Pass '+run.passes.length+' of '+run.requested;
    lastSecond=-1;
    timer=setTimeout(()=>finish('The player took too long.'),duration+10000);
    reader.toggle();reader.hold(false);
  }
  function begin(){
    if(run)return finish('You stopped playback.');
    if(document.hidden)return message('Return to the visible tab and try again.',true);
    const art=demo.querySelector('.art');
    const box=art.getBoundingClientRect();
    if(box.bottom>innerHeight||box.top<0)art.scrollIntoView({block:'center',behavior:'instant'});
    reader.seek(0,0);
    if(!reader.state().breeze)demo.querySelector('.air').click();
    $('tbody').replaceChildren();log.hidden=true;log.open=false;
    result=null;
    message('Keep the drawing visible. Changing tabs or resizing the picture stops this run.');
    controls(true);
    run={build,requested:selected,startedUTC:now(),browser:navigator.userAgent,
      viewport:[innerWidth,innerHeight],artCssWidthHeightAndPixelRatio:size(),
      reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,labels:typeProof(),
      durationMs:duration,cues:cues.map(c=>c.id),binsPerSecond:24,
      measurement:'Player updates only. No physical display timing or energy reading.',
      columns:['elapsedMs','positionMs','cueIndex'],passes:[]};
    base=performance.now();
    next();
  }
  // The actual talk runs inert. Keep its document-level shortcuts from
  // seeking behind the counter. Let the browser operate the form controls.
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape')finish('You stopped playback.');
    e.stopPropagation();
  },true);
  const reader=player(demo,show,{at:12250,air:1340,breeze:true,change:changed});
  reader.hold(true);
  for(const button of [short,long])button.onclick=()=>{
    selected=button===short?1:18;
    short.setAttribute('aria-pressed',selected===1);
    long.setAttribute('aria-pressed',selected===18);
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)finish('The page was hidden.')});
  window.addEventListener('pagehide',()=>finish('The page closed.'));
  const art=demo.querySelector('.art');
  new IntersectionObserver(([entry])=>{
    if(!entry.isIntersecting)finish('The drawing went off screen.');
  }).observe(art);
  new ResizeObserver(()=>{
    if(run&&size().some((n,i)=>n!==run.artCssWidthHeightAndPixelRatio[i]))finish('The drawing changed size.');
    if(!run)typeProof();
  }).observe(art);
  $('#offline').onclick=()=>download('Phasepaint-device.html',source,'text/html');
  save.onclick=()=>download('Phasepaint-playback.json',JSON.stringify(result)+'\n','application/json');
  $('#edition').textContent='Edition '+build.slice(0,12);
  $('#print').onclick=()=>window.print();
  window.addEventListener('beforeprint',()=>{
    finish('Printing interrupted playback.');
    if(!$('#printArt').firstChild)createShow(show).mount($('#printArt')).seek(12250,1340,true);
  });
  window.addEventListener('afterprint',()=>$('#printArt').replaceChildren());
  document.fonts.ready.then(()=>{
    typeProof();start.disabled=false;start.onclick=begin;
  });
}

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const digest=(bytes,format='hex')=>createHash('sha256').update(bytes).digest(format);
export function device(){
  const show=JSON.parse(read('examples/lock.json'));
  show.cues=show.cues.map(({notes,...cue})=>cue);
  createShow(show);
  const code=['/* '+read('../LICENSE').trim()+' */',createShow,inspect,player,download,summarize,check,
    "check(JSON.parse(document.getElementById('payload').textContent));"].join('\n');
  const template=read('device.template.html');
  const build=digest(template+code+JSON.stringify({show,samples}));
  const payload=JSON.stringify({show,samples,build}).replaceAll('<','\\u003c').replaceAll('&','\\u0026');
  return template.replace('SCRIPT_DIGEST',digest(code,'base64'))
    .replace('<!--DATA-->',()=>'<script type="application/json" id="payload">'+payload+'</script>')
    .replace('<!--CODE-->',()=>'<script type="module">'+code+'</script>');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)
  writeFileSync(new URL('device.html',import.meta.url),device());
