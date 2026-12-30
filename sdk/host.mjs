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
export async function load(url,{signal,limits,workers=0,onFallback,portable=false}={}){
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
  // Portable views use the same CPU projection as the offline reader.
  const decode=portable?(await import('./request.mjs')).openEdition:open
  const scene=await decode(data,{life:()=>asset('life.wasm'),indexed:()=>asset('pack.wasm'),
    indexedScanout:portable?undefined:async()=> (await import('./webgl.mjs')).scanout,backend,limits})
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
