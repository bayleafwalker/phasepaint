// The caller supplies the pinned edition URL and trusted player module.
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {applyRevision} from './revision.mjs'

const LIMIT=32*1024*1024,WIRE=LIMIT+65536,MANIFEST=16384
const require=(ok,msg)=>{if(!ok)throw Error(msg)}
const pin=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
export async function hash(data){
  const key=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(key),x=>x.toString(16).padStart(2,'0')).join('')
}
function validate(doc){
  const asset=(a,n)=>a && Number.isInteger(a.bytes) && a.bytes>0 && a.bytes<=n && pin(a.sha256)
  require(doc?.schema==='Life1' && typeof doc.version==='string' &&
    /^[a-z0-9][a-z0-9_-]{0,62}$/.test(doc.version) &&
    asset(doc.full,WIRE) && asset(doc.raw,LIMIT) && doc.raw.bytes>=32 && !(doc.raw.bytes%4) &&
    Array.isArray(doc.patches) && doc.patches.length<=8 &&
    doc.patches.every(p=>asset(p,doc.full.bytes-1) && pin(p.base) && pin(p.baseRaw)),
    'Invalid manifest')
}
export async function bounded(stream,limit,receipt){
  const limited=stream.pipeThrough(new TransformStream({transform(chunk,controller){
    if(receipt)receipt.bytes+=chunk.byteLength
    limit-=chunk.byteLength
    require(limit>=0,'Oversize response')
    controller.enqueue(chunk)
  }}))
  return new Uint8Array(await new Response(limited).arrayBuffer())
}

export async function fetchAsset(manifest,name,id,max,signal,requests){
  const record={file:name||manifest.pathname.split('/').pop(),bytes:0}
  requests.push(record)
  const timeout=AbortSignal.timeout(15000)
  const response=await fetch(name?new URL(name,manifest):manifest,{
    redirect:'error',cache:'no-store',signal:signal?AbortSignal.any([signal,timeout]):timeout
  })
  if(response.status!==200){
    await response.body?.cancel()
    throw Error('Edition download failed')
  }
  const data=await bounded(response.body,max,record)
  require(await hash(data)===id,'Invalid download')
  return data
}

// Returned program is already indexed and has drawn sample zero.
// Keep displaying the previous program if the promise rejects.
export async function loadEdition(wasm,url,expected,{signal}={}){
  const manifest=new URL(url,location.href)
  require(manifest.origin===location.origin && pin(expected),'Invalid publication')
  const requests=[]
  let cache, persistent=true
  try{cache=await caches.open('phasepaint-life1')}catch{persistent=false}
  const key=(kind,id)=>new URL('/.phasepaint-life1/'+kind+'/'+id,location.origin).href
  const get=async(kind,id,max)=>{
    if(!cache)return
    try{
      const cached=await cache.match(key(kind,id))
      if(cached){
        const bytes=await bounded(cached.body,max)
        if(await hash(bytes)===id)return bytes
      }
    }catch{ /* Corrupt or unreadable cache entries are misses. */ }
  }
  const put=async(kind,id,data)=>{
    if(!cache)return
    try{await cache.put(key(kind,id),new Response(data))}catch{persistent=false}
  }
  const fetchBytes=(name,id,max)=>fetchAsset(manifest,name,id,max,signal,requests)
  signal?.throwIfAborted()
  const previous=await get('manifest',expected,MANIFEST)
  const info=previous??await fetchBytes('',expected,MANIFEST)
  const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(info))
  validate(doc)
  let mode='cache',fallback=false
  let bytes=await get('raw',doc.raw.sha256,doc.raw.bytes)
  if(!bytes){
    for(const delta of doc.patches){
      const base=await get('raw',delta.baseRaw,LIMIT)
      if(!base)continue
      try{
        const patch=await fetchBytes(delta.sha256+'.lfr',delta.sha256,delta.bytes)
        require(patch.length===delta.bytes,'Incorrect patch size')
        bytes=await applyRevision(base,patch,delta.sha256)
        require(bytes.length===doc.raw.bytes && await hash(bytes)===doc.raw.sha256,'Wrong revision')
        mode='patch'
      }catch{
        signal?.throwIfAborted()
        fallback=true
        bytes=undefined
      }
      break
    }
  }
  if(!bytes){
    const full=await fetchBytes('demo.qfp.gz',doc.full.sha256,doc.full.bytes)
    require(full.length===doc.full.bytes,'Incorrect full size')
    bytes=await bounded(new Blob([full]).stream().pipeThrough(new DecompressionStream('gzip')),doc.raw.bytes)
    require(await hash(bytes)===doc.raw.sha256,'Wrong edition')
    mode='full'
  }
  require(bytes.length===doc.raw.bytes,'Wrong program length')
  const program=await openProgram(wasm,bytes)
  program.draw(0)
  signal?.throwIfAborted()
  if(mode!=='cache')await put('raw',doc.raw.sha256,bytes)
  if(!previous)await put('manifest',expected,info)
  signal?.throwIfAborted()
  return {version:doc.version,program,mode,fallback,persistent,requests,
          bytes:requests.reduce((n,r)=>n+r.bytes,0)}
}
