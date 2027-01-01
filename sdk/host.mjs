// The network boundary. Only the host chooses media URLs and executable resources.
import {open} from './core.mjs'
import {openMedia,packMedia} from './media/index.mjs'
export async function get(url,signal,max=36*1024*1024){
  return readResponse(await fetch(url,{signal}),max)
}
// Older browsers, including Chrome 123, cannot iterate a ReadableStream directly.
async function* chunksOf(stream){
  const reader=stream.getReader()
  try{
    for(;;){
      const {done,value}=await reader.read()
      if(done)return
      yield value
    }
  }finally{await reader.cancel()}
}
async function readResponse(res,max){
  if(!res.ok)throw Error('Asset request failed '+res.status)
  const parts=[]
  let total=0
  for await(const part of chunksOf(res.body)){
    total+=part.length
    if(total>max)throw RangeError('Oversized asset')
    parts.push(part)
  }
  const bytes=new Uint8Array(total)
  let offset=0
  for(const part of parts){bytes.set(part,offset);offset+=part.length}
  return bytes
}
async function digest(bytes){
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
// Both hosts assemble the same uncompressed PP01. The main thread
// checks its identity before giving the wire to the Blood decoder.
export async function reconstruct(applyRevision,{base,delta,pin,max}){
  const {bytes,clocks,title}=await openMedia(base)
  const program=await applyRevision(bytes,delta,pin,max)
  return packMedia(program,{title,clocks})
}

async function rebuild(base,patch,limits,signal,onFallback){
  const max=Math.min(limits?.maxDecodedBytes??Infinity,limits?.maxBytes??Infinity,32*1024*1024)
  const wireLimit=Math.min(limits?.maxBytes??Infinity,32*1024*1024+65536)
  const {pin}=patch
  let worker
  if(patch.worker){
    try{worker=new Worker(new URL('./upgrade-worker.mjs',import.meta.url),{type:'module'})}
    catch(error){onFallback?.(error)}
  }
  if(!worker){
    const [{applyRevision},delta]=await Promise.all([
      import('./revision.mjs'),get(patch.url,signal,wireLimit)])
    signal.throwIfAborted()
    return reconstruct(applyRevision,{base,delta,pin,max})
  }
  const transfer=new AbortController()
  const cancel=()=>transfer.abort()
  signal.addEventListener('abort',cancel,{once:true})
  try{
    signal.throwIfAborted()
    const result=new Promise((resolve,reject)=>{
      worker.onerror=e=>reject(Error(e.message||'Upgrade worker failed'))
      worker.onmessageerror=()=>reject(Error('Invalid upgrade message'))
      worker.onmessage=({data})=>data?.wire instanceof Uint8Array?
        resolve(data.wire):reject(Error(data?.error||'Invalid upgrade response'))
      transfer.signal.addEventListener('abort',()=>reject(transfer.signal.reason),{once:true})
    })
    // Start the module graph during transfer. A copy of the compressed
    // opening stays with the player so failed upgrades remain retryable.
    const send=get(patch.url,transfer.signal,wireLimit).then(delta=>{
      transfer.signal.throwIfAborted()
      worker.postMessage({base,delta,pin,max},[delta.buffer])
    })
    return (await Promise.all([result,send]))[0]
  }finally{
    signal.removeEventListener('abort',cancel)
    transfer.abort()
    worker.terminate()
  }
}

// Only a completed gzip stream may return a worker to the idle slot.
// Clear handlers here, outside the scope holding the destination arena.
const completedJobs=new WeakMap()
let idleInflator
function takeInflator(){
  const idle=idleInflator
  if(!idle)return
  idleInflator=null
  clearTimeout(idle.timer)
  globalThis.removeEventListener?.('pagehide',idle.close)
  idle.worker.onerror=null
  if(performance.now()<idle.until)return idle.worker
  idle.worker.terminate()
}
function parkInflator(worker){
  worker.onmessage=worker.onmessageerror=null
  const jobs=(completedJobs.get(worker)??0)+1
  if(jobs>=4||idleInflator){worker.terminate();return}
  completedJobs.set(worker,jobs)
  const close=()=>{
    if(idleInflator?.worker!==worker)return
    clearTimeout(idleInflator.timer)
    idleInflator=null
    globalThis.removeEventListener?.('pagehide',close)
    worker.terminate()
  }
  worker.onerror=close
  idleInflator={worker,close,until:performance.now()+250,timer:setTimeout(close,250)}
  globalThis.addEventListener?.('pagehide',close)
}

// A blocked worker can fall back to the original private snapshot.
// Content errors and aborted operations must never start a second decode.
function expander(signal,onFallback,reuse){
  return async(bytes,dst)=>{
    signal?.throwIfAborted()
    let worker,cancel,complete=false
    try{worker=(reuse?takeInflator():null)??new Worker(new URL('./inflate-worker.mjs',import.meta.url),{type:'module'})}
    catch(error){onFallback?.(error);signal?.throwIfAborted();return false}
    try{
      return await new Promise((resolve,reject)=>{
        let offset=0
        cancel=()=>reject(signal.reason)
        signal?.addEventListener('abort',cancel,{once:true})
        worker.onerror=e=>{
          e.preventDefault()
          const error=Error(e.message||'Gzip worker unavailable')
          if(offset)return reject(error)
          try{
            onFallback?.(error)
            signal?.throwIfAborted()
            resolve(false)
          }catch(reason){reject(reason)}
        }
        worker.onmessageerror=()=>reject(Error('Gzip transfer failed'))
        worker.onmessage=({data})=>{
          try{
            signal?.throwIfAborted()
            if(data?.error)throw Error(data.error)
            if(data?.done===true&&offset===dst.length){complete=true;return resolve(true)}
            const block=data?.block
            if(!(block instanceof Uint8Array)||!block.length||block.length!==Math.min(262144,dst.length-offset))
              throw Error('Invalid gzip block')
            dst.set(block,offset)
            offset+=block.length
            worker.postMessage(block.buffer,[block.buffer])
          }catch(error){reject(error)}
        }
        worker.postMessage({bytes,size:dst.length},[bytes.buffer])
      })
    }finally{
      signal?.removeEventListener('abort',cancel)
      if(reuse&&complete&&!signal?.aborted)parkInflator(worker)
      else worker.terminate()
    }
  }
}

function cooperate(signal){
  return async()=>{
    signal?.throwIfAborted()
    await (globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0)))
    signal?.throwIfAborted()
  }
}

export async function load(url,{signal,limits,reserveSource,runtimes,runtimeLoader,beforeDecode,detailWorker=false,reuseWorker=false,cooperative=false,prepared=false,workers=0,onFallback,portable=false,privateRenderer=false,patch,expected,patches=false}={}){
  const cache=new Map()
  function asset(name){
    if(runtimes?.has(name))return runtimes.get(name)
    if(prepared)throw Error('Missing prepared runtime')
    if(runtimeLoader)return runtimeLoader(new URL(name,import.meta.url),signal)
    if(!cache.has(name))cache.set(name,get(new URL(name,import.meta.url),signal).then(bytes=>{
      if(!signal?.aborted)runtimes?.set(name,bytes)
      return bytes
    }))
    return cache.get(name)
  }
  const limit=Math.min(limits?.maxBytes??Infinity,36*1024*1024)
  if(url instanceof Blob){
    if(url.size>limit)throw RangeError('Oversized asset')
    signal?.throwIfAborted()
    url=new Uint8Array(await url.arrayBuffer())
  }
  let data=url instanceof Uint8Array?url:await get(url,signal,limit)
  if(data.length>limit)throw RangeError('Oversized asset')
  if(expected&&globalThis.crypto?.subtle&&await digest(data)!==expected)
    throw Error('Unexpected detail edition')
  const backend=async(media,canvas)=>{
    const {openDevice}=await import('./webgl.mjs')
    const [cycle,source]=await Promise.all([asset('cycle.wasm'),asset('night.txt')])
    return openDevice(media,canvas,{cycle,plate:new TextDecoder().decode(source)})
  }
  // Portable views use the same CPU projection as the offline reader.
  const decode=portable?(await import('./request.mjs')).openEdition:open
  const options={patches,privateRenderer,expandLayer:detailWorker?expander(signal,onFallback,reuseWorker):undefined,
    yieldValidation:cooperative?cooperate(signal):undefined,indexedScratch:privateRenderer?'adaptive':'fixed',life:()=>asset('life.wasm'),indexed:()=>asset('pack.wasm'),
    indexedScanout:portable||limits?.maxGridPixels!==undefined?undefined:async()=> (await import('./webgl.mjs')).scanout,backend,limits}
  signal?.throwIfAborted()
  reserveSource?.(data.byteLength)
  if(beforeDecode)await beforeDecode()
  const scene=await decode(data,options)
  if(!patch&&scene.info.format!=='PN01')data=null
  if(patch&&scene.info.profile==='layers'){
    let base=data,busy=false
    const lifetime=new AbortController()
    const cancel=()=>lifetime.abort()
    if(signal?.aborted)cancel()
    else signal?.addEventListener('abort',cancel,{once:true})
    const active=lifetime.signal
    async function upgradeBytes(detail){
      if(!/^[a-f0-9]{64}$/.test(patch.pin))throw Error('Invalid revision pin')
      // LFR1 binds the program. Pin the enclosing PP01 as well so
      // stale titles or clock names cannot change the exported PR01.
      if(await digest(base)!==patch.basePin)throw Error('Unexpected base edition')
      active.throwIfAborted()
      // A previous interrupted upgrade may already have cached the full
      // fallback. Only use the compiler's exact file.
      if(detail&&patch.fullPin){
        try{
          const res=await fetch(detail,{mode:'same-origin',cache:'only-if-cached',signal:active})
          const full=await readResponse(res,Math.min(limits?.maxBytes??Infinity,36*1024*1024))
          if(await digest(full)===patch.fullPin)return full
        }catch{ /* Miss or unsupported cache mode. Try the delta. */ }
        active.throwIfAborted()
      }
      const wire=await rebuild(base,patch,limits,active,onFallback)
      if(patch.fullPin&&await digest(wire)!==patch.fullPin)throw Error('Unexpected detail edition')
      return wire
    }
    return Object.freeze({...scene,
      close(){
        signal?.removeEventListener('abort',cancel)
        cancel()
        base=null
        scene.close()
      },
      async upgrade(detail,beforeDecode){
        active.throwIfAborted()
        if(busy)throw Error('Upgrade already in flight')
        busy=true
        try{
          const wire=await upgradeBytes(detail)
          active.throwIfAborted()
          if(beforeDecode)await beforeDecode()
          active.throwIfAborted()
          const next=await decode(wire,{...options,yieldValidation:cooperate(active),
            expandLayer:patch.worker?expander(active,onFallback,reuseWorker):undefined})
          if(active.aborted){next.close();active.throwIfAborted()}
          return next
        }finally{busy=false}
      }
    })
  }
  if(!workers||scene.info.format!=='PN01')return scene
  let closed=false
  return Object.freeze({...scene,
    close(){closed=true;scene.close()},
    async createRenderer({canvas,resize=false}={}){
      if(closed||signal?.aborted)throw Error('Scene closed')
      if(!canvas)return scene.createRenderer()
      if(workers==='auto'&&globalThis.navigator?.hardwareConcurrency===1)return scene.createRenderer({canvas,resize})
      try{
        const {openParallelPanorama,adaptiveView}=await import('./panorama/parallel.mjs')
        const auto=workers==='auto'
        const half=Math.floor((limits?.maxSpanCacheBytes??1048576)/2)
        const view=await openParallelPanorama(data,auto?
          {workers:2,canvas,resize,limits:{...limits,maxSpanCacheBytes:half}}:{workers,canvas,resize,limits})
        if(auto){
          try{
            const direct=await scene.createRenderer({canvas,resize,spanCacheBytes:half})
            if(closed||signal?.aborted){direct.close();throw Error('Scene closed')}
            return adaptiveView(direct,view,undefined,canvas.width*canvas.height>=2560*1080)
          }catch(error){view.close();throw error}
        }
        if(closed||signal?.aborted){view.close();throw Error('Scene closed')}
        return view
      }catch(error){
        if(closed||signal?.aborted)throw error
        onFallback?.(error)
        return scene.createRenderer({canvas,resize})
      }
    }
  })
}
