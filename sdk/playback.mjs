// The caller owns a fresh HTML canvas. Transfer it only after admission.
import {session} from './playback-session.mjs'
import {channels} from './playback-pool.mjs'

export function playbackPool(options){
  const pool=channels(options)
  return Object.freeze({stats:pool.stats,close:pool.close,
    open:(canvas,source,settings={})=>open(canvas,source,{...settings,thread:'worker'},pool)})
}

export function playback(canvas,source,options){return open(canvas,source,options)}

async function open(canvas,source,{request,take,timeUs,maxTakeBytes=8*1024*1024,thread='auto',limits,work,demand,exclusive=false,trace=0,
  signal,onError=console.error,onShutdown}={},pool){
  if(!['auto','worker','main'].includes(thread)||!Number.isInteger(trace)||trace<0||trace>65536)
    throw RangeError('Invalid playback options')
  signal?.throwIfAborted()
  if((source instanceof Blob?source.size:source instanceof Uint8Array?source.byteLength:0)>Math.min(limits?.maxBytes??Infinity,36*1024*1024))
    throw RangeError('Oversized asset')
  if(!Number.isSafeInteger(maxTakeBytes)||maxTakeBytes<0||maxTakeBytes>8*1024*1024)
    throw RangeError('Invalid take byte limit')
  let takeBytes=0
  if(take===undefined){
    if(timeUs!==undefined)throw RangeError('Time requires a take')
    if(request===undefined)request={}
  }else{
    if(request!==undefined)throw RangeError('Ambiguous initial request')
    if(take instanceof Uint8Array)takeBytes=take.byteLength
    else if((typeof take==='string'&&take.length)||take instanceof URL){
      take=new URL(take,document.baseURI).href
      takeBytes=maxTakeBytes
    }else throw TypeError('Expected take bytes or URL')
    if(!takeBytes||takeBytes>maxTakeBytes)throw RangeError('Invalid take size')
  }
  limits={...limits}
  work=work===undefined?undefined:structuredClone(work)
  let worker,local,info,released,closed=false,ready=false,serial=0
  const pending=new Map()
  let waiting,latest
  function close(reason=Error('Playback closed')){
    if(closed)return released
    closed=true
    signal?.removeEventListener('abort',abort)
    document.removeEventListener('visibilitychange',visibility)
    released=worker?.terminate()
    local?.close()
    waiting?.reject(reason)
    waiting=undefined
    for(const job of pending.values())job.reject(reason)
    pending.clear()
    return released
  }
  function abort(){close(signal.reason)}
  function shutdown(error){
    if(closed)return
    close(error)
    if(ready)onShutdown?.(error)
  }
  function fail(error){
    if(closed)return
    close(error)
    if(ready)queueMicrotask(()=>onError(error))
  }
  // Only an unsent preview may be superseded. Explicit operations
  // flush it into the same FIFO before sending their own command.
  function flush(){
    if(!waiting)return
    const job=waiting
    waiting=undefined
    const sent=latest=send(job.op,job.request)
    function done(){
      if(sent!==latest)return
      latest=undefined
      flush()
    }
    sent.then(done,done)
    sent.then(job.resolve,job.reject)
  }
  function preview(request,op='set'){
    return new Promise((resolve,reject)=>{
      if(closed)throw Error('Playback closed')
      const copy=structuredClone(request)
      waiting?.resolve(null)
      waiting={op,request:copy,resolve,reject}
      if(!latest)flush()
    })
  }
  function call(op,value){
    flush()
    return send(op,value)
  }
  function send(op,value){
    return new Promise((resolve,reject)=>{
      if(closed)throw Error('Playback closed')
      if(local){resolve(local.command(op,value));return}
      // A stalled gallery must still accept a pause and visibility
      // notification. Keep both in FIFO order after admitted edits.
      const pause=op==='pause'||op==='pauseAt'
      if(pending.size>=32&&op!=='hidden'&&(!pause||[...pending.values()].some(job=>job.pause)))
        throw Error('Playback queue full')
      const id=++serial
      const transfers=op==='attach'?[value]:op==='open'&&value.source instanceof Uint8Array?[value.source.buffer]:[]
      if(op==='open'&&value.take instanceof Uint8Array)transfers.push(value.take.buffer)
      const timed=!!trace&&(pause||op==='set'||op==='seekTime')
      const sent=timed?performance.now():undefined
      worker.postMessage({id,op,value,hidden:document.hidden,timed},transfers)
      pending.set(id,{resolve,reject,sent,pause})
    })
  }
  let notifying=false
  function visibility(){
    if(closed||notifying)return
    const hidden=document.hidden
    notifying=true
    call('hidden',hidden).then(()=>{
      notifying=false
      if(!closed&&hidden!==document.hidden)visibility()
    },fail)
  }
  try{
    if(thread!=='main'&&canvas.transferControlToOffscreen&&typeof Worker==='function'){
      try{worker=pool?pool.reserve(limits,shutdown,demand,exclusive,takeBytes):new Worker(new URL('./playback-worker.mjs',import.meta.url),{type:'module'})}
      catch(e){if(thread==='worker')throw e}
    }
    const input={source:source instanceof Blob?source:source instanceof Uint8Array?new Uint8Array(source):new URL(source,document.baseURI).href,
      request:structuredClone(request),take:take instanceof Uint8Array?new Uint8Array(take):take,timeUs,maxTakeBytes,limits,work,trace}
    if(worker){
      signal?.addEventListener('abort',abort,{once:true})
      // A browser may accept the constructor and later refuse the
      // module. Wait for startup before handing it media or a canvas.
      const startup=new Promise((resolve,reject)=>pending.set(0,{resolve,reject}))
      function unavailable(error){
        const job=pending.get(0)
        if(!job)return fail(error)
        pending.delete(0)
        job.reject(error)
      }
      worker.onerror=e=>{
        e.preventDefault()
        unavailable(Error(e.message||'Playback worker unavailable'))
      }
      worker.onmessageerror=()=>unavailable(Error('Invalid playback reply'))
      worker.onmessage=({data})=>{
        if(data.fatal)return fail(Error(data.fatal))
        const job=pending.get(data.id)
        if(!job)return
        pending.delete(data.id)
        if(data.error)job.reject(Object.assign(Error(data.error),{code:data.code}))
        else{
          if(job.sent!==undefined){
            const {received,serviceMs}=data.result.timing
            const dispatchMs=Math.max(0,received-(performance.timeOrigin+job.sent))
            const roundTripMs=performance.now()-job.sent
            const replyMs=Math.max(0,roundTripMs-dispatchMs-serviceMs)
            data.result.timing={dispatchMs,serviceMs,replyMs,roundTripMs}
          }
          job.resolve(data.result)
        }
      }
      try{await startup}
      catch(error){
        if(closed||thread==='worker')throw error
        worker.terminate()
        worker=null
      }
    }
    if(worker){
      if(trace)input.sent=performance.timeOrigin+performance.now()
      info=await call('open',input)
      await call('attach',canvas.transferControlToOffscreen())
    }else{
      if(thread==='worker')throw Error('Worker canvas unavailable')
      local=await session(input,fail,signal)
      signal?.throwIfAborted()
      info=local.info
      await local.attach(canvas,document.hidden)
      signal?.throwIfAborted()
      signal?.addEventListener('abort',abort,{once:true})
    }
    document.addEventListener('visibilitychange',visibility)
    await call('hidden',document.hidden)
    ready=true
    return Object.freeze({info,lane:pool?worker.lane:undefined,thread:worker?'worker':'main',play:()=>call('play'),
      playAt:async (at,{follow=false}={})=>{
        if(!Number.isFinite(at)||at<0)throw RangeError('Invalid playback start')
        if(typeof follow!=='boolean')throw TypeError('Invalid playback follow option')
        const epoch=performance.timeOrigin+at
        return follow?call('followAt',{epoch,page:at}):call('playAt',epoch)
      },
      pauseAt:async at=>{
        if(!Number.isFinite(at)||at<0||at>performance.now())throw RangeError('Invalid playback pause')
        return call('pauseAt',at)
      },
      pause:()=>call('pause'),set:next=>call('set',next),preview:next=>preview(next),
      seekTime:us=>call('seekTime',us),previewTime:us=>preview(us,'seekTime'),
      snapshot:({pixels=false}={})=>call('snapshot',pixels),close:()=>close()})
  }catch(error){await close();throw error}
}
