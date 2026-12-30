import {createShow} from './show.mjs';
import {player} from './player.mjs';

const $=q=>document.querySelector(q);
const root=$('#player'),chapters=$('#chapters'),panel=$('#panel'),content=$('.content');
const examples={
  lock:['How a canal lock works','Follow a boat up a four-metre step.'],
  post:['The last chance for letter #357','Compare two retry policies during an outage.']
};
const url=new URL(location.href);
const edits={undo:[],redo:[]};
let current,reader,example,editor,pending=0,dirty=false,noticeTimer;
function notify(s){
  clearTimeout(noticeTimer);
  $('#notice').textContent=s;
  $('#notice').hidden=false;
  noticeTimer=setTimeout(()=>$('#notice').hidden=true,3300);
}
function report(err){
  if(panel.open){
    $('#error').hidden=false;
    $('#error').textContent=err.message;
  }else if(reader)notify(err.message);
  else root.querySelector('p').textContent='Could not open this presentation. '+err.message;
}
function dialog(title){
  reader?.pause();
  $('#dialog-title').textContent=title;
  $('#error').hidden=true;
  content.replaceChildren();
  if(!panel.open)panel.showModal();
}
function row(title,detail,action,tail=''){
  const b=document.createElement('button');
  b.className='row';
  b.innerHTML='<span><b></b><small></small></span><em></em>';
  b.querySelector('b').textContent=title;
  b.querySelector('small').textContent=detail;
  b.querySelector('em').textContent=tail;
  b.onclick=async()=>{try{await action()}catch(e){report(e)}};
  content.append(b);
  return b;
}
function selectCue(i){
  if(i<0||i>=current.cues.length)return;
  chapters.querySelector('[aria-current]')?.removeAttribute('aria-current');
  chapters.children[i].setAttribute('aria-current','step');
}
function display(data,options={}){
  createShow(data);
  reader?.destroy();
  current=data;
  document.title=data.title+' · Phasepaint';
  $('#choose span').textContent=data.title;
  chapters.replaceChildren();
  for(const [i,c] of data.cues.entries()){
    const b=document.createElement('button');
    b.title=c.title;
    b.innerHTML='<b>'+(i+1)+'</b><span></span>';
    b.querySelector('span').textContent=c.label||c.title;
    b.onclick=()=>reader.jump(i);
    chapters.append(b);
  }
  let last=-1;
  reader=player(root,data,{...options,change(s){
    if(last!==s.active){selectCue(s.active);last=s.active}
    editor?.tick(s);
  }});
}
function replace(data,id,options={}){
  createShow(data);
  if(dirty && !confirm('Discard edits to this presentation? Export the source first to keep them.'))return false;
  closeEditor();
  dirty=false;
  edits.undo.length=edits.redo.length=0;
  example=id;
  display(data,options);
  panel.close();
  if(!location.search.includes('at=')||options.at===undefined){
    const u=new URL(location.href);
    u.search='';u.hash='';
    if(id)u.searchParams.set('show',id);
    history.replaceState(null,'',u);
  }
  return true;
}
async function load(id){
  const res=await fetch('./examples/'+id+'.json');
  if(!res.ok)throw Error('Could not load '+id+' ('+res.status+').');
  return res.json();
}
async function choose(){
  dialog('Presentations');
  for(const [id,[title,body]] of Object.entries(examples)){
    const b=row(title,body,async()=>{
      const key=++pending, data=await file;
      if(pending===key)replace(data,id,{play:true});
    });
    const mini=document.createElement('div');
    mini.className='mini';mini.setAttribute('aria-hidden','true');
    b.prepend(mini);
    const file=load(id);
    file.then(data=>createShow(data).mount(mini).seek(id==='lock'?12600:11000)).catch(()=>{mini.remove()});
  }
  content.append(document.createElement('hr'));
  row('New presentation','Start with an editable flow diagram.',async()=>{
    const {starter}=await import('./studio.mjs');
    if(replace(starter(),null))await edit();
  });
  row('Open local files','Choose a .show.json or a desk drawing with an optional queue recording.',()=>{
    const input=document.createElement('input');
    input.type='file';input.multiple=true;input.accept='.json,application/json';
    input.onchange=()=>openFiles([...input.files]).catch(report);
    input.click();
  });
}
async function openFiles(files){
  if(!files.length)return;
  if(files.length>2||files.some(f=>f.size>2000000))throw Error('Choose a show or a drawing, plus at most one recording. Limit 2 MB per file.');
  const key=++pending;
  const inputs=await Promise.all(files.map(async f=>{
    const bytes=new Uint8Array(await f.arrayBuffer());
    const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    return {data,bytes};
  }));
  const drawing=inputs.find(f=>f.data?.format==='phasepaint.drawing/1');
  let show;
  if(drawing){
    const {fromDrawing}=await import('./import-drawing.mjs');
    show=fromDrawing(drawing.data,inputs.find(f=>f!==drawing)?.bytes);
  }else{
    if(inputs.length!==1||files[0].size>524288)throw Error('Choose one show up to 512 KiB.');
    show=inputs[0].data;
  }
  if(key===pending && replace(show,null)){
    notify(drawing?'Converted the drawing. Export the show to keep it.':'Opened on this device.');
  }
}
function closeEditor(){
  editor?.destroy();
  editor=null;
  document.body.classList.remove('editing');
  $('#editor').hidden=true;
  $('#edit').setAttribute('aria-pressed','false');
  $('#edit span').textContent='Edit';
}
async function edit(){
  if(editor)return closeEditor();
  if(!reader)return;
  reader.pause();
  const {studio}=await import('./studio.mjs');
  document.body.classList.add('editing');
  $('#editor').hidden=false;
  $('#edit').setAttribute('aria-pressed','true');
  $('#edit span').textContent='Done';
  editor=studio($('#editor'),{
    root,notify,history:edits,read:()=>current,view:()=>reader,
    update:(data,at)=>{
      const {ms,air,labels,breeze,speed,stepped}=reader.state();
      display(data,{at:at??ms,air,labels,breeze,speed,stepped});
      dirty=true;example=null;
    }
  });
}
async function share(){
  if(!reader)return;
  dialog('Export and share');
  const {exportsPanel}=await import('./export.mjs');
  await exportsPanel({content,panel,row,notify,reader,data:current,example,saved:()=>{dirty=false}});
}
$('.dismiss').onclick=()=>panel.close();
panel.onclick=e=>{
  const r=panel.getBoundingClientRect();
  if(e.target===panel && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))panel.close();
};
$('#choose').onclick=()=>choose().catch(report);
$('#edit').onclick=()=>edit().catch(report);
$('#export').onclick=()=>share().catch(report);
$('#present').onclick=()=>reader?.fullscreen();
window.addEventListener('keydown',e=>{
  if(e.target.matches('input,select,textarea,[contenteditable]')||panel.open||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='e' && !document.fullscreenElement)edit().catch(report);
});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}});
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{
  e.preventDefault();
  if(e.dataTransfer.files.length)openFiles([...e.dataTransfer.files]).catch(report);
});
const first=url.searchParams.get('show')||'lock';
const id=Object.hasOwn(examples,first)?first:'lock';
const key=++pending;
load(id).then(data=>{
  if(key!==pending)return;
  const params=url.searchParams, pinned=params.has('at');
  const at=Math.min(data.duration,Math.max(0,Number(params.get('at'))||0));
  const air=Math.min(1e12,Math.max(0,Number(params.get('air')??at)||0));
  example=id;
  display(data,{at,air,play:!pinned,breeze:pinned?false:undefined,labels:params.get('labels')!=='0'});
}).catch(report);
