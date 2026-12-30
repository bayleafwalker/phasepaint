// The network boundary. Only the host chooses media URLs and executable resources.
import {open} from './core.mjs'
import {openMedia,packMedia} from './media/index.mjs'
export async function get(url,signal,max=36*1024*1024){
  return readResponse(await fetch(url,{signal}),max)
}
async function readResponse(res,max){
  if(!res.ok)throw Error('Asset request failed '+res.status)
  const parts=[]
  let total=0
  for await(const part of res.body){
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
export async function load(url,{signal,limits,workers=0,onFallback,portable=false,patch,expected}={}){
  const cache=new Map()
  function asset(name){
    if(!cache.has(name))cache.set(name,get(new URL(name,import.meta.url),signal))
    return cache.get(name)
  }
  const data=await get(url,signal,Math.min(limits?.maxBytes??Infinity,36*1024*1024))
  if(expected&&globalThis.crypto?.subtle&&await digest(data)!==expected)
    throw Error('Unexpected detail edition')
  const backend=async(media,canvas)=>{
    const {openDevice}=await import('./webgl.mjs')
    const [cycle,source]=await Promise.all([asset('cycle.wasm'),asset('night.txt')])
    return openDevice(media,canvas,{cycle,plate:new TextDecoder().decode(source)})
  }
  // Portable views use the same CPU projection as the offline reader.
  const decode=portable?(await import('./request.mjs')).openEdition:open
  const options={life:()=>asset('life.wasm'),indexed:()=>asset('pack.wasm'),
    indexedScanout:portable?undefined:async()=> (await import('./webgl.mjs')).scanout,backend,limits}
  const scene=await decode(data,options)
  if(patch&&scene.info.profile==='layers'){
    let base=data
    return Object.freeze({...scene,
      close(){base=null;scene.close()},
      async upgrade(detail){
        if(!base||signal?.aborted)throw Error('Scene closed')
        if(!/^[a-f0-9]{64}$/.test(patch.pin))throw Error('Invalid revision pin')
        // LFR1 binds the program. Pin the enclosing PP01 as well so
        // stale titles or clock names cannot change the exported PR01.
        if(await digest(base)!==patch.basePin)throw Error('Unexpected base edition')
        // A previous interrupted upgrade may already have cached the full
        // fallback. Accept it only when it matches the compiler's exact file.
        if(detail&&patch.fullPin){
          try{
            const res=await fetch(detail,{mode:'same-origin',cache:'only-if-cached',signal})
            const full=await readResponse(res,Math.min(limits?.maxBytes??Infinity,36*1024*1024))
            if(await digest(full)===patch.fullPin)return await decode(full,options)
          }catch{ /* Miss or unsupported cache mode. Try the delta. */ }
          if(!base||signal?.aborted)throw Error('Scene closed')
        }
        const [{applyRevision},delta]=await Promise.all([
          import('./revision.mjs'),get(patch.url,signal,Math.min(limits?.maxBytes??Infinity,32*1024*1024+65536))])
        if(!base||signal?.aborted)throw Error('Scene closed')
        const {bytes,clocks,title}=await openMedia(base)
        const program=await applyRevision(bytes,delta,patch.pin,Math.min(limits?.maxDecodedBytes??Infinity,limits?.maxBytes??Infinity,32*1024*1024))
        if(!base||signal?.aborted)throw Error('Scene closed')
        // The compiler publishes this exact uncompressed PP01 for native
        // readers. A different gzip recipe would change the PR01 identity.
        const wire=await packMedia(program,{title,clocks})
        if(patch.fullPin&&await digest(wire)!==patch.fullPin)throw Error('Unexpected detail edition')
        return decode(wire,options)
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
