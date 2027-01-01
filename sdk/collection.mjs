// Optional host module. Only trusted host code chooses URLs. Collection
// entries carry data and can never supply an executable runtime.
import {get} from './host.mjs'
import {openEdition} from './request.mjs'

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
      records.set(key,{data,camera})
    }finally{scene.close()}
  }
  const id=await hash(new TextEncoder().encode(JSON.stringify(['Phasepaint collection 1',signatures])))
  signal?.throwIfAborted()
  if(expectedId!==undefined&&expectedId!==id)throw Error('Collection identity mismatch')
  return {id,bytes,records,runtimes}
}

// Retain the compressed page union plus saved cameras. Materialize one
// member at a time for validation and to preserve the legacy collection ID.
export async function prepareRegional(reader,views,{signal,maxBytes=64*1024*1024,expectedId,limits}){
  const {openRegions}=await import('./panorama/regions.mjs')
  const {covering,missingView,coversUnion}=await import('./panorama/coverage.mjs')
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1)throw RangeError('Invalid collection budget')
  const records=new Map(),cuts=[],signatures=[]
  for(const {key} of views){
    if(typeof key!=='string'||!key.length||!key.isWellFormed()||key.length>128||records.has(key))
      throw RangeError('Invalid region key')
    records.set(key,null)
  }
  const bytes=await reader.archive(views.map(v=>v.request.viewport),{signal,maxBytes})
  const source={length:bytes.length,read:(at,n)=>bytes.subarray(at,at+n)}
  const local=await openRegions(source,{maxCacheBytes:0})
  let total=bytes.length
  for(const {key,request} of views){
    const {media,record,viewport}=await local.region(request,limits,{signal,portable:true})
    total+=record.length
    if(total>maxBytes)throw RangeError('Region collection budget exceeded')
    const index=cuts.length
    cuts.push(Object.freeze({key,coverage:Object.freeze(viewport),bytes:media.length}))
    records.set(key,{index,request})
    signatures.push([key,await hash(media),await hash(record)])
  }
  const id=await hash(new TextEncoder().encode(JSON.stringify(['Phasepaint collection 1',signatures])))
  if(expectedId!==undefined&&expectedId!==id)throw Error('Collection identity mismatch')
  await import('./panorama/quality.mjs')
  signal?.throwIfAborted()
  return {id,bytes:total,records,cuts:Object.freeze(cuts),covering,
    archive:()=>bytes.slice(),
    choose(viewport,current){
      const [index]=covering(cuts,viewport,current)
      if(index===undefined&&!coversUnion(local.coverage,viewport))throw missingView()
      return index
    },
    async region(q,policy,options){
      // A shared book can serve independent mounts and cancellation scopes.
      const copy=await openRegions(source,{maxCacheBytes:0})
      return copy.region(q,policy,options)
    }}
}
