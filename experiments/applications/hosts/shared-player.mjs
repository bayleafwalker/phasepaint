import { openProgram } from '../../living/lifeblood/program.mjs';
import { mapToLed } from './led.mjs';
import { binding, locationFor } from '../../living/library.mjs';
import { readCollection } from '../../living/collection.mjs';
import { offsetWallSample, wallSample, phaseInputs, parseInputs } from './hosts.mjs';

const MAX_PACK_GZIP = 1024 * 1024;
const MAX_PACK_BYTES = 32 * 1024 * 1024;
const MAX_WASM_BYTES = 1024 * 1024;

async function readBounded(stream, limit, label) {
  if (!stream) throw new Error(`${label} has no readable body`);
  const reader = stream.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        throw new RangeError(`${label} exceeds the ${limit}-byte limit`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function fetchBounded(url, limit, label, signal) {
  const response = await fetch(new URL(url,import.meta.url), {signal});
  if (!response.ok) throw new Error(`${label} could not be loaded (${response.status})`);
  return readBounded(response.body, limit, label);
}

const names = {'north-mole':'North Mole','reed-light':'Reed Light','last-ferry':'Last Ferry','glasswater':'Glasswater'};

async function loadPainter(id, node, signal) {
  if (!Object.hasOwn(names,id)) throw Error('Unknown painting');
  const [wasm,compressed,collection,manifest] = await Promise.all([
    fetchBounded('../../living/lifeblood/life.wasm',MAX_WASM_BYTES,'Lifeblood Wasm',signal),
    fetchBounded('../../living/'+locationFor(id),MAX_PACK_GZIP,names[id],signal),
    fetchBounded('../../living/paintings.living',1024*1024,'Painting collection',signal),
    fetchBounded('../../living/programs.json',4096,'Program registry',signal),
  ]);
  const scene=(await readCollection(collection)).find(s=>s.id===id);
  const registry=JSON.parse(new TextDecoder().decode(manifest));
  if (!scene || JSON.stringify(await binding(scene,compressed))!==JSON.stringify(registry[id]))
    throw Error('Stale program or source for '+names[id]);
  const decoded=await readBounded(new Blob([compressed]).stream().pipeThrough(
    new DecompressionStream('gzip')),MAX_PACK_BYTES,names[id]);
  const painter=await openProgram(wasm,decoded);
  if(painter.clockCount!==scene.clocks.length || painter.width!==scene.width || painter.height!==scene.height)
    throw Error('Incompatible program for '+names[id]);
  const data=new DataView(decoded.buffer);
  const clocks=scene.clocks.map(({id},i)=>({
    id, words:[0,1,2].map(j=>BigInt(data.getUint32(32+12*i+4*j,true)))
  }));
  return {id,painter,clocks,nodePainter:node ? await openProgram(wasm,decoded) : null};
}

function paint(active,painter,sample) {
  if(!active.directed)return painter.draw(sample);
  const vector=active.clocks.map(({id,words:[d,step,start]})=>
    active.inputs[id]??[(sample*step+start)%d,d]);
  return painter.drawPhases(vector);
}

function pixelHash(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes[i], 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export async function mountPlayer(root, { node = false } = {}) {
  const canvas = root.querySelector('[data-painting]');
  const status = root.querySelector('[data-status]');
  const sampleOut = root.querySelector('[data-sample]');
  const nodeSampleOut = root.querySelector('[data-node-sample]');
  const utcOut = root.querySelector('[data-utc]');
  const fingerprint = root.querySelector('[data-fingerprint]');
  const skew = root.querySelector('[data-skew]');
  const skewOut = root.querySelector('[data-skew-value]');
  const ledCanvas = root.querySelector('[data-led]');
  const context = canvas.getContext('2d',{alpha:false});
  const selector=root.querySelector('[data-scene]');
  const fields=root.querySelector('[data-phases]');
  const notice=root.querySelector('[data-message]');
  const retry=root.querySelector('[data-retry]');
  const pauseButton=root.querySelector('[data-pause]');
  const ledContext=node && ledCanvas ? ledCanvas.getContext('2d',{alpha:false}) : null;
  if(ledContext) ledCanvas.width=ledCanvas.height=32;
  const ledImage=ledContext?.createImageData(32,32);
  let active, image, pending, failed, paused=false, away=false, lost=false;
  let dirty=true, animation=0, lastSample=-1n, lastNode=-1n, lastSecond=null;
  const listeners=new AbortController();
  const on=(target,type,fn)=>target?.addEventListener(type,fn,{signal:listeners.signal});
  const sleeping=()=>away||document.hidden||paused||lost||listeners.signal.aborted;
  const stop=()=>{cancelAnimationFrame(animation);animation=0};
  const draw=()=>{
    stop();
    if(!active||sleeping())return;
    const {painter,nodePainter}=active;
    const now=Date.now();
    const sample=wallSample(now,painter.hz);
    const second=Math.floor(now/1000);
    if(dirty||sample!==lastSample){
      image.data.set(paint(active,painter,sample));
      context.putImageData(image,0,0);
      if(sampleOut) sampleOut.textContent=sample.toString();
      if(utcOut) utcOut.textContent=new Date(now).toISOString();
      if(fingerprint&&(second!==lastSecond||sample<lastSample)) fingerprint.textContent=pixelHash(image.data);
      lastSample=sample;
      lastSecond=second;
    }
    if(ledContext){
      const offset=Number(skew?.value??0);
      const t=offsetWallSample(now,offset,nodePainter.hz);
      if(skewOut) skewOut.textContent=offset+' ms';
      if(dirty||t!==lastNode){
        const pixels=mapToLed(paint(active,nodePainter,t),painter.width,painter.height);
        for(let i=0,k=0;i<pixels.length;i+=3,k+=4){
          ledImage.data[k]=pixels[i]; ledImage.data[k+1]=pixels[i+1];
          ledImage.data[k+2]=pixels[i+2]; ledImage.data[k+3]=255;
        }
        ledContext.putImageData(ledImage,0,0);
        if(nodeSampleOut)nodeSampleOut.textContent=String(t);
        lastNode=t;
      }
    }
    dirty=false;
    animation=requestAnimationFrame(draw);
  };
  function refresh(){
    dirty=true;
    lastSecond=null;
    draw();
  }
  function report(message){
    if(notice)notice.textContent=message;
    else if(message)status.textContent=message;
    if(retry)retry.hidden=!failed;
  }
  function controls(){
    const {id,painter,inputs,clocks}=active;
    const phases=Object.entries(inputs).map(([k,[n,d]])=>k+':'+n+'/'+d).join(' ');
    if(selector)selector.value=id;
    if(fields){
      fields.value=phases;
      fields.placeholder=clocks[0].id+':1/4';
    }
    const label=root.querySelector('[data-clocks]');
    if(label)label.textContent='Clocks · '+clocks.map(c=>c.id).join(', ');
    status.textContent=names[id]+' · '+painter.width+' × '+painter.height+' · '+painter.hz+' Hz · local Lifeblood';
    canvas.setAttribute('aria-label',names[id]+' animated painting');
    const params=new URLSearchParams({scene:id});
    if(phases)params.set('phase',phases);
    const link=document.querySelector('[data-other]');
    if(link)link.search=params.toString();
    if(root.dataset.surface){
      document.title=names[id]+' · '+root.dataset.surface;
      const url=new URL(location.href);
      url.searchParams.set('scene',id);
      if(phases)url.searchParams.set('phase',phases);else url.searchParams.delete('phase');
      try{history.replaceState(null,'',url)}catch{ /* embedded host may disallow navigation */ }
    }
    root.dataset.current=id;
    report('');
    refresh();
  }
  function drive(overrides={}, {live=false}={}){
    if(!active||listeners.signal.aborted)throw Error('No active painting');
    const inputs=phaseInputs(active.clocks.map(c=>c.id),overrides);
    active.inputs=inputs;
    active.directed=Object.keys(inputs).length>0;
    if(live){
      // Coalesce device updates before the next refresh. Do not write live
      // gestures into browser history, form fields or links.
      dirty=true;
    }else controls();
  }
  async function select(id,overrides={}){
    if(listeners.signal.aborted)throw Error('Player closed');
    pending?.abort();
    const request=pending=new AbortController();
    const timeout=setTimeout(()=>request.abort(),15000);
    failed=null;
    report('Loading…');
    try{
      const next=await loadPainter(id,node,request.signal);
      if(request!==pending)return false;
      request.signal.throwIfAborted();
      const inputs=phaseInputs(next.clocks.map(c=>c.id),overrides);
      const nextImage=context.createImageData(next.painter.width,next.painter.height);
      active={...next,inputs,directed:Object.keys(inputs).length>0};
      image=nextImage;
      canvas.width=next.painter.width;
      canvas.height=next.painter.height;
      paused=false;
      if(pauseButton)pauseButton.textContent='Pause';
      controls();
      root.dataset.ready='true';
      return true;
    }catch(error){
      if(request!==pending)return false;
      request.abort();
      failed=()=>select(id,overrides);
      if(active&&selector)selector.value=active.id;
      if(!active){root.dataset.ready='error';status.textContent='No painting loaded'}
      report(error.message);
      throw error;
    }finally{
      clearTimeout(timeout);
      if(pending===request)pending=null;
    }
  }
  function pause(value=true){
    paused=!!value;
    if(pauseButton)pauseButton.textContent=paused?'Resume':'Pause';
    if(paused)stop();else refresh();
  }
  const api=Object.freeze({
    get painter(){return active?.painter},
    get sample(){return lastSample},
    get clocks(){return active?.clocks.map(c=>c.id)??[]},
    drive,select,pause,
    close(){stop();listeners.abort();pending?.abort();pending=null;delete root.phasepaint}
  });
  root.phasepaint=api;
  on(skew,'input',draw);
  on(selector,'change',()=>select(selector.value).catch(()=>{}));
  on(retry,'click',()=>failed?.().catch(()=>{}));
  on(pauseButton,'click',()=>pause(!paused));
  on(root.querySelector('[data-drive]'),'submit',e=>{
    e.preventDefault();
    try{drive(parseInputs(fields.value))}catch(error){report(error.message)}
  });
  on(root.querySelector('[data-reset]'),'click',()=>{if(active)drive()});
  on(window,'pagehide',()=>{away=true;stop()});
  on(window,'pageshow',()=>{away=false;refresh()});
  on(document,'visibilitychange',()=>document.hidden?stop():refresh());
  on(canvas,'contextlost',e=>{e.preventDefault();lost=true;stop()});
  on(canvas,'contextrestored',()=>{lost=false;refresh()});
  const query=new URLSearchParams(location.search);
  const initial=query.get('scene')||'north-mole';
  let holds={};
  try{
    holds=parseInputs(query.get('phase')??'');
  }catch(error){
    await select(initial);
    report(error.message+' · following UTC');
    return api;
  }
  await select(initial,holds);
  return api;
}
