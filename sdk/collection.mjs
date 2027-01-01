// Optional host module. Only trusted host code chooses URLs. Collection
// entries carry data and can never supply an executable runtime.
import {get} from './host.mjs'
import {openEdition} from './request.mjs'
import {requestCodec} from './media/record.mjs'
import {crc} from './media/index.mjs'

async function hash(bytes){
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}

export async function prepare(entries,{signal,maxBytes,expectedId,limits}){
  const records=new Map(),runtimes=new Map(),signatures=[]
  let bytes=0
  for(const {src,view} of entries)
    bytes+=(src.byteLength??0)+(view?.byteLength??0)
  async function asset(value,cap){
    signal?.throwIfAborted()
    if(typeof value!=='string')return value
    const left=maxBytes-bytes
    if(left<1)throw RangeError('Collection budget exhausted')
    const data=await get(value,signal,Math.min(cap,left))
    bytes+=data.length
    return data
  }
  async function runtime(name){
    if(!runtimes.has(name))
      runtimes.set(name,await asset(new URL(name,import.meta.url).href,1024*1024))
    return runtimes.get(name)
  }
  // Serialize decoder allocation. Keep only the original bytes and runtimes.
  for(const {key,src,view} of entries){
    const data=await asset(src,36*1024*1024)
    const camera=await asset(view,3632)
    signal?.throwIfAborted()
    const scene=await openEdition(data,{life:()=>runtime('life.wasm'),indexed:()=>runtime('pack.wasm'),
      privateRenderer:true,indexedScratch:'adaptive',limits})
    try{
      if(scene.info.format==='PN01')await import('./panorama/quality.mjs')
      if(camera)scene.preflightPlayback(scene.restore(camera))
      signatures.push([key,await hash(data),camera?await hash(camera):null])
      const {coverage,width,height,clocks}=scene.info
      const codec=coverage?requestCodec({id:crc(data),size:data.length,width,height,clocks,coverage},crc):null
      records.set(key,{data,camera,coverage,codec})
    }finally{scene.close()}
  }
  const id=await hash(new TextEncoder().encode(JSON.stringify(['Phasepaint collection 1',signatures])))
  signal?.throwIfAborted()
  if(expectedId!==undefined&&expectedId!==id)throw Error('Collection identity mismatch')
  return {id,bytes,records,runtimes}
}
