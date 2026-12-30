import { example } from './example.mjs';
import { drawScene, validateDrawing } from './reader.mjs';
import { exportReader, installPrint, queueSnapshot } from './present.mjs';
import {
  Journal, activeItems, bounds, clamp, deleteItem, duplicateCue,
  hasLabel, move, nextId, previewEdits,
} from './document.mjs';

const $ = id => document.getElementById(id);
const drawing = () => journal.current;
const cue = (d=drawing()) => d.cues.find(c=>c.id===cueId);
const visible = (d=drawing()) => activeItems(d,cueId);
const object = (d=drawing(), id=selected) => visible(d).find(o=>o.id===id);
const shared = o => drawing().items.includes(o);
const currentScope = () => $('scope').value === 'shared';
const layer = (d,global) => global ? d.items : cue(d).items;
const describe = o => o.type === 'link' ? o.from+' → '+o.to : (o.text?.trim() || o.id);
const tools = [...$('tools').children], swatches = [...$('swatches').children];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let journal = new Journal(example), cueId=example.cues[0].id, selected='worker', dirty=false;
let tool='select', first=null, drag=null, pending=null;
let ms=620, playing=!reduced.matches, timer, last=0, inView=true;
let sample=queueSnapshot(), preview=null, captureGeneration=0;
const signals=()=>preview ? preview.signals : sample.signals;
// A local recording is for inspection only. Neither its identity nor a
// captured value goes into a source download, standalone export or print.
const publicSample=()=>preview ? queueSnapshot('missing') : sample;

$('snapshot').replaceChildren(...sample.options.map(([key,label])=>new Option(label,key)));
$('snapshot').onchange=()=>{
  if (preview) return;
  $('capture-error').textContent='';
  sample=queueSnapshot($('snapshot').value);
  paint();
  message('This fixed sample changes the queue readouts. It leaves the drawing clock alone.');
};
// Start the optional import with the desk so a later disconnect does not
// prevent opening a local recording. A studio-only directory still works.
const recordingSupport=import('../host/capture.mjs').then(({openCapture})=>{
  $('capture-actions').hidden=false;
  return openCapture;
}).catch(()=>null);

function clearRecording(){
  ++captureGeneration;
  preview=null;
  $('capture-name').textContent=$('capture-clock').textContent=$('capture-error').textContent='';
  $('capture-time').max=$('capture-time').value='0';
  $('capture-time').removeAttribute('aria-valuetext');
  $('held-controls').hidden=$('snapshot').disabled=false;
  $('capture-panel').hidden=$('capture-close').hidden=$('mark-label').hidden=true;
  $('capture-open').textContent='Open recording';
}
function seekRecording(atMs) {
  const {run}=preview;
  const seconds=t=>(t/1000).toFixed(1)+' s';
  preview.signals=run.at(atMs);
  $('capture-clock').textContent=seconds(atMs)+' / '+seconds(run.durationMs);
  $('capture-time').value=String(atMs);
  $('capture-time').setAttribute('aria-valuetext',$('capture-clock').textContent);
  paint();
}
$('capture-open').onclick=()=>$('capture-file').click();
$('capture-file').onchange=async()=>{
  const file=$('capture-file').files[0];
  if (!file) return;
  $('capture-file').value='';
  const generation=++captureGeneration;
  try {
    if (!/\.queue\.json$/i.test(file.name)) throw Error('Choose a .queue.json recording.');
    if (file.size>2_000_000) throw Error('Maximum queue file size is 2 MB.');
    const open=await recordingSupport;
    if (!open) throw Error('Recording reader unavailable.');
    const bytes=await file.arrayBuffer();
    if (generation!==captureGeneration) return;
    const run=open(new Uint8Array(bytes));
    preview={run};
    $('capture-error').textContent='';
    $('capture-name').textContent='Recording · '+run.name;
    $('held-controls').hidden=$('snapshot').disabled=true;
    $('capture-panel').hidden=$('capture-close').hidden=$('mark-label').hidden=false;
    $('capture-open').textContent='Replace recording';
    $('capture-time').max=String(run.durationMs);
    $('capture-time').step=String(run.step);
    seekRecording(run.atMs);
    message('Previewing the recording locally. The marks have their own clock.');
  } catch(e) {
    if (generation!==captureGeneration) return;
    const reason=e instanceof SyntaxError ? 'Malformed JSON.' : e.message.replace(/([^.!?])$/,'$1.');
    $('capture-error').textContent='Could not open recording. '+reason+' '+
      (preview?'Keeping the previous recording.':'Fixed sample unchanged.');
  }
};
$('capture-time').oninput=()=>{if(preview)seekRecording($('capture-time').valueAsNumber);};
$('capture-reset').onclick=()=>seekRecording(preview.run.atMs);
$('capture-close').onclick=()=>{clearRecording();paint();message('Back to the fixed queue sample.');};
const hints = {
  select:'Drag to move. Double-click a label to write.',
  box:'Click to place a box or drag to set its size.',
  ellipse:'Click to place an oval or drag to set its size.',
  text:'Click to write or drag to define a text area.',
  ink:'Draw a stroke. Choose Move when finished.',
  link:'Choose the start shape on the page or in the Object menu.',
};

function message(text,error=false) {
  $('status').textContent=text;
  $('status').classList.toggle('error',error);
  if (error) {
    $('notice').textContent=text;
    $('notice').hidden=false;
    clearTimeout(message.timeout);
    message.timeout=setTimeout(()=>$('notice').hidden=true,5000);
  } else $('notice').hidden=true;
}
function attempt(fn) {
  try { fn();return true; }
  catch(e) {message(e.message,true);return false;}
}
function setValue(key,value) {
  if ($(key).value!==String(value)) $(key).value=value;
}
function paint(d=drawing()) {
  const svg=drawScene($('picture'),d,cueId,ms,signals());
  $('samplebar').hidden=!preview && !svg.querySelector('[data-signal]');
  const target=object(d);
  $('selection').hidden=presenting || !target || !$('direct').hidden;
  if (!target) return;
  const g=svg.querySelector('[data-id="'+selected+'"]');
  const box=target.type==='link' ? g.getBBox() : bounds(target);
  Object.assign($('selection').style, {
    left:box.x/9.6+'%', top:box.y/5.4+'%',
    width:(box.w??box.width)/9.6+'%', height:(box.h??box.height)/5.4+'%',
  });
  $('selection').toggleAttribute('data-locked',!!target.locked);
  $('resize').hidden=target.locked || !hasLabel(target);
  const text=g.querySelector('foreignObject div');
  $('overflow').hidden=!text || text.scrollWidth<=text.clientWidth+1 && text.scrollHeight<=text.clientHeight+1;
}

function clock() {
  $('clock').textContent=(ms/1000).toFixed(2)+' s';
  if (+$('time').max<ms) $('time').max=String(12000*Math.ceil(ms/12000));
  $('time').value=String(ms);
  $('time').setAttribute('aria-valuetext',$('clock').textContent);
}
function schedule(){
  clearInterval(timer);
  $('play').textContent=playing?'Pause':'Play';
  last=performance.now();
  if (!playing || !inView || document.hidden || !visible().some(o=>o.type==='link' && o.moving!==false)) return;
  timer=setInterval(()=>{
    const now=performance.now();
    ms+=now-last;
    last=now;
    if (!drag) drawScene($('picture'),drawing(),cueId,ms,signals());
    clock();
  },40);
}
$('play').onclick=()=>{playing=!playing;schedule();};
$('time').oninput=()=>{
  playing=false;
  ms=+$('time').value;
  schedule();clock();paint();
};
document.addEventListener('visibilitychange',schedule);
const observer=new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;schedule();});
observer.observe($('stage'));
reduced.addEventListener('change',()=>{if(reduced.matches){playing=false;schedule();}});

function controls() {
  const o=object();
  $('pick').replaceChildren(new Option('Select an object',''),...visible().map(item=>
    new Option((shared(item)?'All':'Cue')+' · '+describe(item).slice(0,45)+' ('+item.id+')',item.id)));
  $('pick').value=selected || '';
  $('origin').textContent=o ? (shared(o)?'All cues':'This cue only') : '';
  $('origin').classList.toggle('local',!!o&&!shared(o));
  $('origin').hidden=$('inspector').hidden=!o;
  $('empty').hidden=!!o;
  $('sample').disabled=!o || !!o.locked;
  if (!o) return;
  $('object-id').textContent=o.id;
  $('lock').checked=$('properties').disabled=!!o.locked;
  $('link-panel').hidden=o.type!=='link';
  $('type-panel').hidden=!hasLabel(o);
  if (hasLabel(o)) setValue('binding',o.binding?.signal || '');
  $('stroke-panel').hidden=o.type!=='ink';
  $('geometry').hidden=o.type==='link';
  if (o.type==='link') {
    for (const key of ['from','to']) {
      const targets=(shared(o)?drawing().items:visible()).filter(hasLabel);
      $(key).replaceChildren(...targets.map(t=>new Option(describe(t)+' ('+t.id+')',t.id)));
      $(key).value=o[key];
    }
    $('animate').checked=o.moving!==false;
    $('period').disabled=o.moving===false;
    $('reverse').checked=o.reverse;
    setValue('route',o.route);
    setValue('period',o.period);
  } else {
    const b=bounds(o);
    for(const key of ['x','y','w','h']) setValue(key,b[key]);
    $('w').disabled=$('h').disabled=o.type==='ink';
    if (o.type==='ink') setValue('width',o.width);
    else for(const key of ['text','size','align','lang']) setValue(key,o[key]);
  }
  for(const button of swatches) button.setAttribute('aria-pressed',String(o.tone===button.dataset.tone));
}
function chooseTool(name) {
  tool=name;
  first=null;
  $('stage').dataset.tool=name;
  for(const button of tools) button.setAttribute('aria-pressed',String(button.dataset.tool===name));
  $('hint').textContent=hints[name];
  $('pick').value=name==='link'?'':selected || '';
}
function refresh(){
  if (!cue()) cueId=drawing().cues[0].id;
  if (!object()) selected=null;
  $('revision').textContent='r'+drawing().revision+(dirty?' · unsaved':' · local');
  $('undo').disabled=!journal.past.length;
  $('redo').disabled=!journal.future.length;
  $('drop-cue').disabled=drawing().cues.length===1;
  $('add-cue').disabled=$('copy-cue').disabled=drawing().cues.length>=24;
  setValue('title',drawing().title);
  setValue('cue-title',cue().title);
  setValue('caption',cue().caption);
  $('reader-caption').textContent=cue().caption;
  $('cues').replaceChildren(...drawing().cues.map((c,i)=>{
    const button=document.createElement('button');
    const number=document.createElement('small');
    number.textContent=String(i+1).padStart(2,'0');
    button.append(number,c.title || 'Untitled');
    button.setAttribute('aria-current',String(c.id===cueId));
    button.onclick=()=>{
      cueId=c.id;
      chooseTool('select');
      refresh();
      $('cues').children[i].focus({preventScroll:true});
    };
    return button;
  }));
  $('time').max=String(Math.max(12000,...visible().map(o=>o.period || 0),12000*Math.ceil(ms/12000)));
  paint();controls();schedule();clock();
}
function changed() {
  dirty=true;
  message('Save drawing keeps an editable copy. Export reader makes a standalone presentation.');
  refresh();
}
function edit(apply,merge) {
  const ok=attempt(()=>journal.commit(apply,merge));
  if (ok) changed();
  else refresh();
  return ok;
}
function editObject(apply,merge) {
  if (!object() || object().locked) return false;
  return edit(d=>apply(object(d)),merge);
}
function undo(redo=false){
  if (drag || !(redo?journal.future:journal.past).length) return;
  journal.step(redo);chooseTool('select');changed();
}
$('undo').onclick=()=>undo();
$('redo').onclick=()=>undo(true);
$('lock').onchange=()=>edit(d=>object(d).locked=$('lock').checked);

function live(key, fn) {
  const target=$(key);
  const update=e=>{
    if (e.isComposing) return;
    const value=target.value;
    if (value===({title:drawing().title,'cue-title':cue().title,caption:cue().caption,text:object()?.text})[key]) return;
    edit(d=>fn(d,value),key);
  };
  target.addEventListener('input',update);
  target.addEventListener('compositionend',update);
  target.addEventListener('blur',()=>journal.lastKey=null);
}
live('title',(d,t)=>d.title=t);
live('cue-title',(d,t)=>cue(d).title=t);
live('caption',(d,t)=>cue(d).caption=t);
live('text',(d,t)=>{ if (!object(d).locked) object(d).text=t; });
for (const key of ['size','align','lang','x','y','w','h','from','to','route','period','width']){
  $(key).onchange=()=>editObject(o=>{
    const v=$(key).value;
    if (['x','y'].includes(key)) {
      if (!v) throw Error('Enter a coordinate.');
      move(o,key==='x'?+v-bounds(o).x:0,key==='y'?+v-bounds(o).y:0);
    } else o[key]=$(key).type==='number'?+v:v;
  });
}
$('binding').onchange=()=>editObject(o=>{
  const signal=$('binding').value;
  if (!signal) delete o.binding;
  else o.binding={signal,type:'u32',unit:signal==='busy'?'workers':'messages'};
});
$('animate').onchange=()=>editObject(o=>o.moving=$('animate').checked);
$('reverse').onchange=()=>editObject(o=>o.reverse=$('reverse').checked);
for (const b of swatches) b.onclick=()=>editObject(o=>o.tone=b.dataset.tone);

function insert(o,global=currentScope()){
  const ok=edit(d=>layer(d,global).push(o));
  if (!ok) return;
  selected=o.id;
  if (tool!=='ink') chooseTool('select');
  refresh();
}
function shape(type,x,y,w,h){
  const text=type==='text'?'Write here':type==='box'?'Box':'Oval';
  return { id:nextId(drawing(),type), type, x:clamp(x,0,960-w), y:clamp(y,0,540-h),
    w,h,text,size:24,align:type==='text'?'start':'center',lang:'en',tone:'pine' };
}
function place(type, x,y) {
  const w=type==='text'?325:190,h=type==='text'?76:96;
  insert(shape(type,Math.round(x-w/2),Math.round(y-h/2),w,h));
}
function targetLink(id) {
  const o=object(drawing(),id);
  if (!hasLabel(o)) {
    message('Choose a box, oval or text object.',true);controls();return;
  }
  if (currentScope() && !shared(o)) {
    message('Change New objects to This cue only to connect a cue-local target.',true);
    controls();return;
  }
  if (!first) {
    selected=first=id;
    $('hint').textContent='Now choose the end shape. Escape cancels.';
    refresh();return;
  }
  if (first===id) {message('Choose a different object.',true);return;}
  insert({id:nextId(drawing(),'link'),type:'link',from:first,to:id,tone:'pine',period:1600,
    reverse:false,route:'straight'});
}
$('pick').onchange=()=>{
  if (tool==='link') targetLink($('pick').value);
  else {selected=$('pick').value || null;chooseTool('select');refresh();}
};
$('scope').onchange=()=>chooseTool(tool);
for (const b of tools) {
  b.onclick=()=>chooseTool(b.dataset.tool);
  b.onkeydown=e=>{
    if (e.key==='Enter' && e.shiftKey && ['text','box','ellipse'].includes(b.dataset.tool)){
      e.preventDefault();place(b.dataset.tool,480,270);$('text').focus();$('text').select();
    }
  };
}
$('clone').onclick=()=>{
  const o=structuredClone(object());
  o.id=nextId(drawing(),o.type);
  if (o.type!=='link') move(o,24,24);
  insert(o,false);
  message('This copy belongs to '+cue().title+'. The original is unchanged.');
};
function remove(){
  if (selected) edit(d=>deleteItem(d,selected));
}
$('delete').onclick=remove;
$('add-cue').onclick=()=>{
  const id=nextId(drawing(),'cue');
  if (edit(d=>d.cues.push({id,title:'New cue',caption:'',items:[]}))) {
    cueId=id;selected=null;chooseTool('select');$('scope').value='local';refresh();
    $('cue-title').focus();$('cue-title').select();
  }
};
$('copy-cue').onclick=()=>{
  let id;
  if (edit(d=>id=duplicateCue(d,cueId))) {
    cueId=id;selected=null;chooseTool('select');$('scope').value='local';refresh();
  }
};
$('drop-cue').onclick=()=>{
  if (cue().items.some(o=>o.locked)) return message('Unlock protected objects in this cue first.',true);
  chooseTool('select');
  edit(d=>d.cues=d.cues.filter(c=>c.id!==cueId));
};

const stage=$('stage'), direct=$('direct');
let presenting=false;
function writeOnPage(){
  const o=object();
  if (!hasLabel(o) || o.locked || presenting || tool!=='select') return;
  direct.value=o.text;direct.lang=o.lang;
  direct.hidden=false;
  $('selection').hidden=true;
  const scale=stage.clientWidth/960;
  Object.assign(direct.style,{
    left:o.x/9.6+'%',top:o.y/5.4+'%',width:o.w/9.6+'%',height:o.h/5.4+'%',
    fontSize:Math.max(o.size*scale,16)+'px',fontWeight:o.size>=30?'650':'520',textAlign:o.align,
  });
  direct.focus();direct.select();
}
direct.onblur=()=>{
  direct.hidden=true;
  if (object() && object().text!==direct.value) editObject(o=>o.text=direct.value);
  else paint();
};
direct.onkeydown=e=>{
  if (e.isComposing) return;
  if (e.key==='Escape') { e.preventDefault();direct.value=object().text;stage.focus(); }
  if (e.key==='Enter' && (e.ctrlKey || e.metaKey)) {e.preventDefault();stage.focus();}
};
stage.ondblclick=e=>{if(e.target!==direct) writeOnPage();};
function point(e) {
  const box=stage.getBoundingClientRect();
  return [clamp(Math.round((e.clientX-box.left)*960/box.width),0,960),
    clamp(Math.round((e.clientY-box.top)*540/box.height),0,540)];
}
stage.onpointerdown=e=>{
  if (e.button!==0 || !e.isPrimary || e.target===direct || presenting || drag) return;
  const id=e.target.closest('[data-id]')?.dataset.id;
  const resizing=e.target===$('resize');
  stage.focus({preventScroll:true});
  if (tool==='link') {targetLink(id || '');return;}
  if (tool==='select') {
    if (!resizing) selected=id || null;
    paint();controls();
    if (!object() || object().locked || object().type==='link') return;
  }
  const [x,y]=point(e);
  drag={id:e.pointerId,x,y,resizing,points:[[x,y]]};
  stage.setPointerCapture(e.pointerId);
};
stage.onpointermove=e=>{
  if (!drag || drag.id!==e.pointerId) return;
  const [x,y]=point(e), dx=x-drag.x,dy=y-drag.y;
  if (!drag.view && Math.hypot(dx,dy)<3) return;
  const d=structuredClone(drawing());
  if (tool==='select'){
    const o=object(d);
    if (drag.resizing){o.w=clamp(o.w+dx,36,960-o.x);o.h=clamp(o.h+dy,24,540-o.y);}
    else move(o,dx,dy);
  } else {
    let o;
    if (tool==='ink') {
      const [px,py]=drag.points.at(-1);
      if (Math.hypot(x-px,y-py)<2 || drag.points.length>=1024) return;
      drag.points.push([x,y]);
      o={id:nextId(d,'ink'),type:'ink',tone:'rust',width:5,points:[...drag.points]};
    } else {
      o=shape(tool,Math.min(x,drag.x),Math.min(y,drag.y),Math.max(36,Math.abs(dx)),Math.max(24,Math.abs(dy)));
    }
    layer(d,currentScope()).push(o);
    drag.created=o.id;
  }
  if (attempt(()=>paint(d))) drag.view=d;
  else cancelDrag();
};
function cancelDrag(){
  if (!drag) return;
  const id=drag.id;
  drag=null;
  if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
  paint();
}
stage.onpointercancel=stage.onlostpointercapture=cancelDrag;
stage.onpointerup=e=>{
  if (!drag || drag.id!==e.pointerId) return;
  const enteringText=tool==='text';
  const {x,y,view,created}=drag;
  drag=null;
  if (view){
    view.revision++;
    journal.set(view);
    if (created) selected=created;
    if (tool!=='ink') chooseTool('select');
    changed();
  } else if (['box','ellipse','text'].includes(tool)) place(tool,x,y);
  else if (tool==='ink') message('Drag across the page to draw.',true);
  else paint();
  if (enteringText) writeOnPage();
};
stage.onkeydown=e=>{
  if (presenting || e.target!==stage || !object()) return;
  if (e.key==='Enter') {e.preventDefault();writeOnPage();return;}
  if (e.key==='Delete' || e.key==='Backspace') {e.preventDefault();remove();return;}
  const vector={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
  if (vector && object().type!=='link'){
    e.preventDefault();
    const [dx,dy]=vector,n=e.shiftKey?10:1;
    editObject(o=>move(o,n*dx,n*dy));
  }
};
function toggleShow(){
  presenting=!presenting;
  document.body.classList.toggle('show',presenting);
  chooseTool('select');
  $('selection').hidden=presenting;
  $('present').textContent=presenting?'End show':'Present';
  $('reader-caption').hidden=!presenting;
  if (!presenting) paint();
  $('present').focus();
}
$('present').onclick=toggleShow;
window.addEventListener('keydown',e=>{
  if (e.isComposing || $('review').open) return;
  if (e.key==='Escape' && presenting) {toggleShow();return;}
  if (e.target.closest('input,textarea,select')) return;
  if (presenting){
    if (['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault();
      const n=drawing().cues.length, i=drawing().cues.indexOf(cue());
      $('cues').children[(i+(e.key==='ArrowRight'?1:-1)+n)%n].click();
    }
    return;
  }
  if (e.key==='Escape') {cancelDrag();chooseTool('select');}
  if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z') {e.preventDefault();undo(e.shiftKey);}
});

$('sample').onclick=()=>{
  const o=object();
  if (!o || o.locked) return;
  const set=hasLabel(o)?{text:o.text+' · revised'}:o.type==='link'?{reverse:!o.reverse}:{width:o.width===4?6:4};
  $('proposal').value=JSON.stringify({drawing:drawing().id,revision:drawing().revision,
    edits:[{id:o.id,set}]},null,2);
  $('proposal').focus();
};
$('preview').onclick=()=>attempt(()=>{
  const proposal=JSON.parse($('proposal').value);
  const {candidate,changes}=previewEdits(drawing(),cueId,proposal);
  pending={proposal,cueId,original:drawing(),running:playing};
  playing=false;schedule();
  drawScene($('before'),drawing(),cueId,ms,signals());
  drawScene($('after'),candidate,cueId,ms,signals());
  $('changes').replaceChildren(...changes.map(c=>{
    const row=document.createElement('li');
    row.textContent=(c.shared?'All cues':'This cue')+' · '+c.id+' · '+c.field+'   '+JSON.stringify(c.from)+' → '+JSON.stringify(c.to);
    return row;
  }));
  $('review').showModal();
});
$('accept').onclick=()=>{
  attempt(()=>{
    if (pending.original!==drawing() || pending.cueId!==cueId) throw Error('Review the current revision again.');
    const {candidate}=previewEdits(drawing(),cueId,pending.proposal);
    journal.set(candidate);changed();
  });
  $('review').close();
};
$('discard').onclick=()=>$('review').close();
$('review').onclose=()=>{
  playing=pending.running;pending=null;
  $('before').replaceChildren();$('after').replaceChildren();$('changes').replaceChildren();
  schedule();
};

function replace(d){
  validateDrawing(d);
  if (dirty && !window.confirm('Replace this unsaved drawing? Save a copy first to keep it.')) return;
  journal=new Journal(d);
  clearRecording();
  sample=queueSnapshot();$('snapshot').value=sample.id;
  selected=null;cueId=d.cues[0].id;ms=0;dirty=false;
  $('proposal').value='';$('scope').value='shared';$('time').max='12000';
  chooseTool('select');refresh();message('Opened '+(d.title || 'Untitled')+'.');
}
$('new').onclick=()=>replace({format:'phasepaint.drawing/1',id:'drawing-'+Date.now().toString(36),
  revision:1,title:'New drawing',items:[],cues:[{id:'cue-1',title:'Opening',caption:'',items:[]}]});
$('open').onclick=()=>$('file').click();
$('file').onchange=async()=>{
  const file=$('file').files[0];
  if (!file) return;
  try {
    if (file.size>2_000_000) throw Error('Maximum drawing size is 2 MB.');
    replace(JSON.parse(await file.text()));
  } catch(e) {message(e.message,true);}
  finally {$('file').value='';}
};
function download(name,data,type){
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([data],{type}));
  link.download=name;link.href=url;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),20000);
}
$('save').onclick=()=>attempt(()=>{
  const source=JSON.stringify(drawing());
  if (new Blob([source]).size>2_000_000) throw Error('Drawing exceeds the 2 MB source limit.');
  download(drawing().id+'.drawing.json',source,'application/json');
  dirty=false;refresh();message('Download requested. Keep the JSON file for future edits.');
});
$('export').onclick=()=>attempt(()=>{
  download(drawing().id+'.html',exportReader(drawing(),cueId,publicSample().id),'text/html;charset=utf-8');
  message(preview?'Standalone reader requested with No signal. The recording stays here.':'Standalone reader requested. Open the HTML directly, even offline.');
});
installPrint(drawing,()=>ms,publicSample);
$('print').onclick=()=>window.print();
chooseTool('select');
refresh();
