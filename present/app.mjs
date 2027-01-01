import {createShow} from './show.mjs';
import {player} from './player.mjs';

const $=q=>document.querySelector(q);
const root=$('#player'),chapters=$('#chapters'),panel=$('#panel'),content=$('.content');
const examples={
  lock:['How a canal lock works','Follow a boat up a four-metre step.'],
  mole:['Two clocks at North Mole','Hold a wave and catch a lighthouse signal.'],
  post:['The last chance for letter #357','Compare two retry policies during an outage.']
};
const url=new URL(location.href);
const shelf=$('#offline-shows')?JSON.parse($('#offline-shows').textContent):null;
const edits={undo:[],redo:[]};
let current,reader,example,editor,consoleView,pending=0,dirty=false,noticeTimer;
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
  reader?.pause();reader?.hold(true);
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
  const opening=!reader;
  reader?.destroy();
  current=data;
  document.title=data.title+' · Phasepaint Present';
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
    consoleView?.update(data,s);
  }});
  if(opening)for(const button of document.querySelectorAll('.actions button'))button.disabled=false;
  if(consoleView)reader.notes(false);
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
  if(!shelf && (!location.search.includes('at=')||options.at===undefined)){
    const u=new URL(location.href);
    u.search='';u.hash='';
    if(id)u.searchParams.set('show',id);
    history.replaceState(null,'',u);
  }
  return true;
}
async function load(id){
  if(shelf)return shelf[id];
  const res=await fetch('./examples/'+id+'.json');
  if(!res.ok)throw Error('Could not load '+id+' ('+res.status+').');
  return res.json();
}
// The web catalogue can add studies without growing the offline workshop.
if(!shelf){
  examples.tick=['220 letters took longer','Follow the same letter across two runs, one tick apart.'];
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
    file.then(data=>createShow(data).mount(mini).seek({lock:12600,mole:2014,post:11000,tick:38460}[id])).catch(()=>{mini.remove()});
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
  if(!shelf){
    for(const [page,title,detail,kind] of [
      ['read','Hold the sea still','Read the lighthouse, lock and letter diagrams together.','Article'],
      ['tick','Inspect the sorting office','Select any of 780 envelopes to compare its two timelines.','Article'],
      ['guide','Lift the boat step by step','Pick a picture for each step, then save or print the guide.','Guide'],
      ['walk','Record a walkthrough','Follow the lighthouse tour, take control or record your own explanation.','Tour'],
      ['device','Test this browser','Check playback timing, labels and printing on this device.','Check'],
    ])row(title,detail,()=>window.open(page+'.html','_blank','noopener'),kind);
    const button=row('Save offline workshop','Take the editor, boat, lighthouse and #357. Export other shows as editable source.',async()=>{
      button.disabled=true;
      button.querySelector('em').textContent='Packing…';
      try{
        const {workshop}=await import('./offline.mjs');
        const {download}=await import('./export.mjs');
        download('Phasepaint-workshop.html',await workshop(),'text/html');
        panel.close();notify('Offline workshop prepared');
      }finally{
        button.disabled=false;button.querySelector('em').textContent='HTML';
      }
    },'HTML');
  }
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
    const recording=inputs.find(f=>f!==drawing)?.bytes;
    show=fromDrawing(drawing.data,recording);
    if(recording && key===pending){
      dialog('Use the queue recording');
      row('Play the recording','Follow the bound readings through time. Exported files include changes in those counts.',()=>{
        if(key===pending)replace(fromDrawing(drawing.data,recording,{replay:true}),null);
      });
      row('Keep the saved reading','Take a snapshot of the counts at the saved position for every cue.',()=>{
        if(key===pending)replace(show,null);
      });
      return;
    }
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
  reader.pause();reader.zoom(false);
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
  await exportsPanel({content,panel,row,notify,reader,data:current,example:shelf?null:example,saved:()=>{dirty=false}});
}
async function openSpeaker(){
  if(!reader)return;
  if(consoleView)return consoleView.focus();
  const win=window.open('','_blank','popup,width=570,height=800');
  if(!win)return notify('The browser blocked the speaker window. Enable pop-ups here to use it.');
  const button=$('#speaker');
  button.disabled=true;
  try{
    const {speaker}=await import('./speaker.mjs');
    if(win.closed)return;
    consoleView=speaker(win,()=>reader,()=>{
      consoleView=null;reader.notes(true);button.setAttribute('aria-pressed','false');
    });
    button.setAttribute('aria-pressed','true');
    reader.notes(false);
    consoleView.update(current,reader.state());
  }catch(e){win.close();throw e}
  finally{button.disabled=false}
}
$('#speaker').onclick=()=>openSpeaker().catch(report);
window.addEventListener('pagehide',()=>consoleView?.close());
panel.onclose=()=>{if(!panel.open)reader?.hold(false)};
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
  if(e.key==='s')$('#speaker').click();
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
