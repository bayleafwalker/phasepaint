// A small envelope for carrying one verified queue recording back to the
// drawing desk. No dependency on the simulator or the presentation runtime.
import {read} from '../recording/trace.mjs';
import {queueSignals} from './signals.mjs';

const columns=['arrived','waiting','busy','delayed','done','dead','ageMs','activity'];
const format='phasepaint.queue/1';

function inspect(name,atMs,frames){
  if(typeof name!=='string'||!name.trim()||name.length>512||
     !(frames instanceof Uint8Array)||frames.length>1024*1024)throw Error('Invalid recording');
  const trace=read(frames);
  if(trace.count>20000||trace.step!==100||trace.width!==8||
     !Number.isSafeInteger(atMs)||atMs<0||atMs>trace.durationMs||atMs%trace.step)
    throw Error('Unsupported recording or initial sample');
  for(let i=0;i<trace.count;i++){
    if(!queueSignals(trace,i*trace.step).arrived)throw Error('Invalid queue sample');
  }
  return Object.freeze({name,atMs,durationMs:trace.durationMs,step:trace.step,
    at(ms){return queueSignals(trace,ms);}});
}

export function asBase64(bytes){
  let raw='';
  for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(raw);
}

export function makeCapture(name,atMs,frames){
  inspect(name,atMs,frames);
  return new TextEncoder().encode(JSON.stringify({
    format,model:'fifo-v1',name,atMs,columns,frames:asBase64(frames)
  }));
}

export function openCapture(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length>2000000)throw Error('Maximum queue file size is 2 MB');
  const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(data?.format!==format||data.model!=='fifo-v1'||Object.keys(data).length!==6||
     JSON.stringify(data.columns)!==JSON.stringify(columns)||typeof data.frames!=='string'||
     data.frames.length>1398104)throw Error('Unknown queue file');
  const frames=Uint8Array.from(atob(data.frames),c=>c.charCodeAt(0));
  if(asBase64(frames)!==data.frames)throw Error('Invalid recording bytes');
  return inspect(data.name,data.atMs,frames);
}
