import {readFile,writeFile} from 'node:fs/promises'
import {gzipSync,gunzipSync} from 'node:zlib'
import {player,width,height} from './bank.mjs'

// A legacy player can use a joint loop. Each observed (ink,phase) pair
// becomes one 384-step colour history. No per-pixel second clock.
export async function bake(wasm,bytes,weather='clear',mode='ordered'){
  const p=await player(wasm,bytes)
  const curves=Array.from({length:384},(_,t)=>
    p.update(t*1440/384,t*32000/384,weather,mode,'loop').slice())
  // Dry weather leaves the precipitation cells identical to the base.
  if(weather==='clear')for(let i=0;i<p.keys.length;i++)if(p.keys[i]<190*16)p.keys[i]&=~15
  const id=[...new Set(p.keys)].sort((a,b)=>a-b)
  const slots=new Map(id.map((k,i)=>[k,i]))
  const blocks=[]
  function append(kind,values){
    blocks.push(Buffer.from(new Uint32Array([kind,values.length]).buffer),Buffer.from(values.buffer))
  }
  const raw=(...v)=>append(0,new Uint32Array(v))
  raw(0x31504651,width*2,height*2,384,Math.ceil(id.length/256),0)
  append(0,new Uint32Array(width*height*4).fill(0xff000000))
  for(let start=0;start<id.length;start+=256){
    const group=id.slice(start,start+256)
    const offsets=[],keys=[]
    let last=0
    for(let i=0;i<width*height*4;i++){
      const index=(i%(width*2)>>1)+Math.floor(i/(width*4))*width
      const slot=slots.get(p.keys[index])-start
      if(slot<0||slot>=256)continue
      offsets.push(i-last);last=i;keys.push(slot*16)
    }
    const size=group.length*16
    raw(keys.length,size,24)
    append(5,Uint32Array.from(offsets));append(2,Uint16Array.from(keys))
    const ramp=new Uint32Array(size*24)
    for(let t=0;t<384;t++)group.forEach((key,j)=>{ramp[(t>>4)*size+j*16+(t&15)]=curves[t][key]})
    append(0,ramp)
    append(0,Uint32Array.from({length:384},(_,i)=>i))
  }
  append(0,new Uint32Array(384))
  return gzipSync(Buffer.concat([Buffer.from(new Uint32Array([0x32504651,blocks.length/2]).buffer),...blocks]),{level:9})
}
if(import.meta.main){
  const wasm=await readFile(new URL('bank.wasm',import.meta.url))
  const day=gunzipSync(await readFile(new URL('orchard.day.gz',import.meta.url)))
  await writeFile(process.argv[2],await bake(wasm,day,process.argv[3],process.argv[4]),{flag:'wx'})
}
