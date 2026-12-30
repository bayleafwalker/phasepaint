// The network boundary. Only the host chooses media URLs and executable resources.
import {open} from './core.mjs'
export async function get(url,signal,max=36*1024*1024){
  const res=await fetch(url,{signal})
  if(!res.ok)throw Error('Asset request failed '+res.status)
  const parts=[]
  let total=0
  for await(const part of res.body){
    total+=part.length
    if(total>max)throw RangeError('Oversized asset')
    parts.push(part)
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}
export async function load(url,{signal,limits}={}){
  const cache=new Map()
  function asset(name){
    if(!cache.has(name))cache.set(name,get(new URL(name,import.meta.url),signal))
    return cache.get(name)
  }
  const data=await get(url,signal,Math.min(limits?.maxBytes??Infinity,36*1024*1024))
  const backend=async(media,canvas)=>{
    const {openDevice}=await import('./webgl.mjs')
    const [cycle,source]=await Promise.all([asset('cycle.wasm'),asset('night.txt')])
    return openDevice(media,canvas,{cycle,plate:new TextDecoder().decode(source)})
  }
  return open(data,{life:()=>asset('life.wasm'),indexed:()=>asset('pack.wasm'),
    indexedScanout:async()=> (await import('./webgl.mjs')).scanout,backend,limits})
}
