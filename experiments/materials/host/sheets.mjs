import {validateDrawing,drawScene} from '../studio/reader.mjs';
import {makeCapture,asBase64} from './capture.mjs';
import {queueSignals} from './signals.mjs';

// The host may replace the inert drawing payload. Its contents never become
// markup, code, resource addresses or a selector.
function packageTalk(template,document) {
  const pattern=/<div id="material-data" hidden(?:="")?>[a-zA-Z0-9+/=]+<[/]div>/g;
  if(template.match(pattern)?.length!==1)throw Error('Missing talk template');
  const bytes=new TextEncoder().encode(JSON.stringify(document,(k,v)=>k==='locked'?undefined:v));
  return template.replace(pattern,()=>'<div id="material-data" hidden>'+asBase64(bytes)+'</div>');
}

function download(name,data,type){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type:type+';charset=utf-8'}));
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

export function sheets({$,score,redraw,loadDefault,loadTemplate,portable}) {
  let original,loading,active,layer,cue,signals={},sequence=0,template,currentSample;
  const choose=$('route-view'),stage=$('sketch'),status=$('route-status');
  function report(message,error=false){
    status.textContent=message;
    status.dataset.error=String(error);
  }
  function check(data){
    const drawing=validateDrawing(data.drawing),mapping=new Map();
    for(const [id,value] of Object.entries(data.mapping||{})){
      if(!score.cues.some(c=>c.id===id)||!drawing.cues.some(c=>c.id===value))throw Error('Missing layer');
      mapping.set(id,value);
    }
    return {drawing,mapping};
  }
  function describe(){
    const names=layer ? [...active.drawing.items,...layer.items].flatMap(o=>o.binding?[o.binding.signal]:[]) : [];
    const list=$('observations');
    const order=['arrived','waiting','busy','delayed','done','dead'].filter(n=>names.includes(n));
    const key=order.join('-');
    if(list.dataset.names!==key){
      list.dataset.names=key;
      $('route-key').textContent=order.length
        ? 'The counts follow the recording. The moving dots illustrate the route.'
        : 'This layer has no recorded values.';
      list.replaceChildren(...order.map(n=>{
        const item=document.createElement('span');
        const label=document.createElement('span');
        label.textContent=({arrived:'Received',waiting:'Waiting',busy:'At work',delayed:'On delay',done:'Delivered',dead:'Dead letters'})[n];
        item.append(label,document.createElement('b'));
        return item;
      }));
    }
    for(const [i,n] of order.entries()){
      const node=list.children[i].lastChild;
      const reading=signals[n];
      const text=reading?String(reading.value):'Unavailable';
      if(node.textContent!==text){
        node.textContent=text;
        node.setAttribute('aria-label',reading?text+' '+reading.unit:text);
      }
    }
  }
  function show(next){
    cue=next;
    if(!active)return;
    const id=active.mapping.get(cue.id)??cue.drawing;
    layer=active.drawing.cues.find(c=>c.id===id);
    choose.value=layer?.id||'';
    $('all-views').disabled=!layer;
    if(!layer){
      stage.textContent='Choose a drawing layer for this view below.';
      $('mapping').open=true;
    }
    describe();
    redraw();
  }
  function install(data){
    active={drawing:data.drawing,mapping:new Map(data.mapping)};
    choose.replaceChildren(new Option('Choose a layer…',''));
    choose.options[0].disabled=true;
    for(const c of active.drawing.cues)choose.add(new Option(c.title||c.id,c.id));
    $('route-title').textContent=active.drawing.title||active.drawing.id;
    $('save-talk').disabled=$('save-source').disabled=false;
    $('restore').hidden=data===original;
    show(cue);
  }
  async function ready(next){
    cue=next;
    if(active)return;
    loading??=loadDefault().then(check).catch(e=>{loading=null;throw e;});
    try{
      original=await loading;
      if(!active)install(original);
    }catch(error){
      if(active)return;
      report('Drawing unavailable. Open a saved drawing or try this view again.',true);
      throw error;
    }
  }
  choose.onchange=()=>{
    active.mapping.set(cue.id,choose.value);
    $('restore').hidden=false;
    show(cue);
    report('Layer set for this view.');
  };
  $('all-views').onclick=()=>{
    for(const c of score.cues)active.mapping.set(c.id,layer.id);
    $('restore').hidden=false;
    report('This layer will appear on all views.');
  };
  $('route-file').onchange=async e=>{
    const file=e.target.files[0];
    e.target.value='';
    if(!file)return;
    const current=++sequence;
    try{
      if(file.size>2000000)throw Error('Drawing too large');
      const source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      const data=check({drawing:JSON.parse(source)});
      if(current!==sequence)return;
      install(data);
      report('Opened locally. Download the talk to keep this drawing.');
    }catch{
      if(current===sequence)report('Could not open this drawing. Choose a valid drawing JSON file up to 2 MB. Nothing changed.',true);
    }
  };
  $('restore').onclick=async()=>{
    const current=++sequence;
    try {
      original??=check(await loadDefault());
      if(current!==sequence)return;
      install(original);report('Restored the original drawing and layers.');
    }catch{report('Original drawing unavailable.',true);}
  };
  const blank=()=>template??=loadTemplate().catch(e=>{template=null;throw e;});
  $('save-run').onclick=()=>{
    if(!currentSample)return;
    const {ms,figure}=currentSample;
    try{
      const data=makeCapture(cue.label||cue.heading,ms,figure.recording());
      download(cue.id+'.queue.json',data,'application/json');
      report('Open this recording at the desk to preview the drawing at '+(ms/1000).toFixed(1)+' s.');
    }catch{report('The recording could not be saved.',true);}
  };
  $('save-source').onclick=()=>{
    download(active.drawing.id+'.drawing.json',JSON.stringify(active.drawing,null,2),'application/json');
    report('Open the saved drawing at the desk. The talk keeps its own layer choices.');
  };
  $('save-talk').onclick=async()=>{
    const button=$('save-talk');
    button.disabled=true;
    const choice=$('painting').value;
    const painting=portable.includes(choice)?choice:'last-ferry';
    const data={drawing:active.drawing,mapping:Object.fromEntries(active.mapping),start:cue.id,painting};
    try {
      const html=packageTalk(await blank(),data);
      download('Letters-'+data.start+'.html',html,'text/html');
      report(painting===choice?'The offline copy includes all drawing layers. It opens at the pinned time.'
        :'The offline copy uses Last Ferry. This larger painting stays in the room.');
    } catch {report('Download unavailable. Reconnect and try again.',true);}
    finally{button.disabled=false;}
  };
  return {
    ready,show,blank,
    sample(figure,ms){
      currentSample=ms===null?null:{figure,ms};
      $('save-run').disabled=!currentSample;
      signals=ms===null?{}:queueSignals(figure.trace,ms,figure.info.model);
      if(active)describe();
    },
    draw(ms){if(layer)drawScene(stage,active.drawing,layer.id,ms,signals);}
  };
}
