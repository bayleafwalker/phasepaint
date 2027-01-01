// An opt-in, disposable PT01 view. The host owns the canvas, scheduling and
// visibility policy. A terminated worker has no handles left in the page.
import {sharedMemory} from './edition.mjs'

// Promise.withResolvers is missing from Chrome 118 and earlier.
function deferred(){
  let resolve,reject
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no})
  return {promise,resolve,reject}
}

export async function openGallery(wire,{canvas,pool=sharedMemory,signal,base='./',retireHidden=false}){
  signal?.throwIfAborted()
  const lease=pool.reserve(wire,'gallery')
  let worker,closed=false,frame,display
  const ready=deferred()
  function close(reason=new DOMException('Gallery retired','AbortError')){
    if(closed)return
    closed=true
    signal?.removeEventListener('abort',cancel)
    if(retireHidden)document.removeEventListener('visibilitychange',visibility)
    worker?.terminate()
    worker=null
    if(display)canvas.width=0
    display=null
    lease.close()
    ready.reject(reason)
    frame?.reject(reason)
    frame=null
  }
  function cancel(){close(signal.reason)}
  function visibility(){if(document.hidden)close()}
  try{
    const root=new URL(base,document.baseURI)
    if(root.origin!==location.origin)throw Error('Use a same-origin print directory')
    if(canvas.width!==3840||canvas.height!==2160||
       canvas.hasAttribute('data-ground')!==lease.print.ground)throw Error('Incorrect gallery canvas')
    if(retireHidden&&document.hidden)throw new DOMException('Gallery hidden','AbortError')
    const source=Uint8Array.from(wire)
    worker=new Worker(new URL('./gallery-worker.mjs',import.meta.url),{type:'module'})
    worker.onerror=event=>close(Error(event.message||'Gallery worker unavailable'))
    worker.onmessageerror=()=>close(Error('Invalid gallery reply'))
    worker.onmessage=({data})=>{
      if(closed){data.bitmap?.close();return}
      if(data.error)return close(Error(data.error))
      if(data.ready){lease.ready();ready.resolve();return}
      try{display.transferFromImageBitmap(data.bitmap)}
      catch(e){data.bitmap?.close();close(e);return}
      frame?.resolve()
      frame=null
    }
    signal?.addEventListener('abort',cancel,{once:true})
    if(retireHidden)document.addEventListener('visibilitychange',visibility)
    display=canvas.getContext('bitmaprenderer')
    if(!display)throw Error('Gallery needs a fresh bitmap canvas')
    worker.postMessage({wire:source,base:root.href})
    await ready.promise
    signal?.throwIfAborted()
    return {
      get closed(){return closed},
      cost:lease.cost,
      close,
      async draw(sample){
        if(closed)throw Error('Gallery closed')
        if(frame)throw Error('A draw is already pending')
        if(!(Number.isSafeInteger(sample)||typeof sample==='bigint')||sample<0||sample>0xffffffffffffffffn)
          throw RangeError('Invalid sample')
        frame=deferred()
        worker.postMessage({sample})
        return frame.promise
      }
    }
  }catch(error){
    // No receiver may be awaiting ready yet if construction failed.
    ready.promise.catch(()=>{})
    close(error)
    throw error
  }
}
