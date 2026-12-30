// The installed player and three known programs are the only executable path.
// A score can choose their public names. It cannot provide shaders or modules.
import { openProgram } from '../../living/lifeblood/program.mjs';

const names = new Map([
  ['last-ferry','ferry/last-ferry.qfp.gz'],
  ['north-mole','lifeblood/programs/north-mole.qfp.gz'],
  ['reed-light','lifeblood/programs/reed-light.qfp.gz']
]);
async function bytes(url, cap, gzip=false) {
  const response=await fetch(url);
  if(!response.ok || !response.body) throw Error('Painting resource unavailable');
  const body=gzip?response.body.pipeThrough(new DecompressionStream('gzip')):response.body;
  const reader=body.getReader(), chunks=[];
  let length=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      length+=value.length;
      if(length>cap) {await reader.cancel();throw RangeError('Painting too large');}
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const result=new Uint8Array(length);
  let p=0;
  for(const chunk of chunks){result.set(chunk,p);p+=chunk.length;}
  return result;
}
const catalog = new Map();
// The three programs need separate memory. Their Wasm input bytes are identical.
let runtime;
function runtimeBytes(){
  return runtime??=bytes(new URL('../../living/lifeblood/life.wasm',import.meta.url),128*1024)
    .catch(error=>{runtime=null;throw error;});
}
async function load(id) {
  if (id==='talvisatama'||id==='kipinakoski') {
    const {openHarbour}=await import('../harbour/harbour.mjs');
    const scene=await openHarbour(id);
    return {width:scene.width,height:scene.height,hz:24,branches:scene.branches,
      draw:(ms,branch)=>scene.draw(ms%scene.durationMs,branch??scene.branches[0])};
  }
  if(!names.has(id)) throw RangeError('Unknown painting');
  const [wasm,body]=await Promise.all([
    runtimeBytes(),
    bytes(new URL('../../living/'+names.get(id),import.meta.url),2*1024*1024,true)
  ]);
  const painter=await openProgram(wasm,body);
  const {width,height,hz}=painter;
  return {width,height,hz,branches:[],draw:ms=>painter.draw(BigInt(ms)*BigInt(hz)/1000n)};
}
export async function picture(id) {
  if (!catalog.has(id)) catalog.set(id,load(id).catch(error=>{catalog.delete(id);throw error;}));
  return catalog.get(id);
}

export function paintSurface(canvas) {
  let scene, generation=0, last='', lastBranch, current;
  const ctx=canvas.getContext('2d',{alpha:false});
  return {
    async select(id) {
      const request=++generation;
      const next=await picture(id);
      if(request!==generation) return null;
      scene=next; last=''; current=id;
      canvas.width=scene.width; canvas.height=scene.height;
      return scene;
    },
    draw(ms,branch) {
      if(!scene) return;
      const frame=Math.floor(ms*scene.hz/1000);
      if(frame===last && branch===lastBranch) return;
      const data=scene.draw(ms,branch);
      ctx.putImageData(new ImageData(data,scene.width,scene.height),0,0);
      last=frame;lastBranch=branch;canvas.dataset.painting=current;
    }
  };
}
