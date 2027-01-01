// The pool meters declared ceilings, including views still opening or
// closing. A physical worker can own multiple isolated ports.
const MiB=1024*1024
const maxima={maxPixels:3440*1440,maxBytes:36*MiB,maxDecodedBytes:35*MiB}
const keys=Object.keys(maxima)
function positive(value){
  if(!Number.isSafeInteger(value)||value<1)throw RangeError('Invalid playback pool budget')
  return value
}
export function channels({workers=2,maxViews=16,maxPixels=3440*1440,
  maxBytes=36*MiB,maxDecodedBytes=70*MiB,maxReadbackBytes=Math.min(4*maxPixels,Number.MAX_SAFE_INTEGER)}={}){
  if(!Number.isSafeInteger(maxReadbackBytes)||maxReadbackBytes<0)
    throw RangeError('Invalid playback pool budget')
  let readbackBytes=0
  positive(workers)
  positive(maxViews)
  const budget={maxPixels,maxBytes,maxDecodedBytes}
  const used={maxPixels:0,maxBytes:0,maxDecodedBytes:0}
  for(const key of keys)positive(budget[key])
  const lanes=new Set()
  let views=0,closed=false
  function retire(lane,error){
    if(!lanes.delete(lane))return
    lane.worker.terminate()
    const entries=[...lane.entries]
    for(const entry of entries)entry.release()
    for(const entry of entries)entry.notify(error)
  }
  function start(){
    const worker=new Worker(new URL('./playback-worker.mjs',import.meta.url),{type:'module'})
    const lane={worker,entries:new Set(),pixels:0}
    lanes.add(lane)
    worker.onerror=e=>{
      e.preventDefault()
      retire(lane,Error(e.message||'Playback worker unavailable'))
    }
    worker.onmessageerror=()=>retire(lane,Error('Invalid worker message'))
    return lane
  }
  function reserve(limits,shutdown){
    if(closed)throw Error('Playback pool closed')
    if(views>=maxViews)throw RangeError('Playback pool view limit')
    const charge={}
    for(const key of keys){
      charge[key]=positive(limits[key]??maxima[key])
      if(charge[key]>maxima[key]||charge[key]>budget[key]-used[key])
        throw RangeError('Playback pool exceeds '+key)
    }
    const {port1,port2}=new MessageChannel()
    const lane=lanes.size<workers?start():[...lanes].sort((a,b)=>
      a.pixels-b.pixels||a.entries.size-b.entries.size)[0]
    let resolve
    const promise=new Promise(done=>{resolve=done})
    let closing=false
    const readbacks=new Set()
    // A queued resize may change the output before a snapshot runs.
    const bytes=4*charge.maxPixels
    const endpoint={
      postMessage(message,transfer){
        if(closing||!lane.entries.has(entry))throw Error('Playback view closed')
        const pixels=message.op==='snapshot'&&message.value
        if(pixels&&bytes>maxReadbackBytes-readbackBytes)throw RangeError('Playback pool readback limit')
        port1.postMessage(message,transfer)
        if(pixels){
          readbacks.add(message.id)
          readbackBytes+=bytes
        }
      },
      terminate(){
        if(!closing&&lane.entries.has(entry)){
          closing=true
          if(lane.entries.size===1){
            lane.worker.terminate()
            lanes.delete(lane)
            entry.release()
          }else port1.postMessage({op:'close'})
        }
        return promise
      }
    }
    const entry={notify(error){
      if(closing)return
      if(!error)shutdown?.(Error('Playback pool closed'))
      else endpoint.onerror?.({message:error.message,preventDefault(){}})
    },release(){
      if(!lane.entries.delete(entry))return
      readbackBytes-=readbacks.size*bytes
      readbacks.clear()
      port1.close()
      views--
      lane.pixels-=charge.maxPixels
      for(const key of keys)used[key]-=charge[key]
      resolve()
    }}
    lane.entries.add(entry)
    views++
    lane.pixels+=charge.maxPixels
    for(const key of keys)used[key]+=charge[key]
    port1.onmessage=event=>{
      if(readbacks.delete(event.data.id))readbackBytes-=bytes
      if(event.data.released){
        entry.release()
        if(!lane.entries.size)retire(lane)
      }else if(!closing)endpoint.onmessage(event)
    }
    port1.onmessageerror=()=>retire(lane,Error('Invalid playback reply'))
    try{lane.worker.postMessage({op:'connect',value:port2},[port2])}
    catch(error){
      entry.release()
      if(!lane.entries.size)retire(lane)
      throw error
    }
    return endpoint
  }
  return {
    reserve,
    stats:()=>({workers:lanes.size,views,readbackBytes,...used}),
    close(){
      closed=true
      for(const lane of [...lanes])retire(lane)
    }
  }
}

export function sharedRuntime(get){
  // The host supplies fixed SDK asset URLs. Share only the runtime bytes.
  // Each decoder still takes its own copy and instantiates private memory.
  const assets=new Map()
  return function runtime(url,signal){
    signal.throwIfAborted()
    const key=url.href
    let asset=assets.get(key)
    if(asset?.bytes)return asset.bytes
    if(!asset){
      asset={controller:new AbortController(),waiters:new Set()}
      assets.set(key,asset)
      get(url,asset.controller.signal,1024*1024).then(bytes=>{
        asset.bytes=bytes
        for(const waiter of asset.waiters)waiter.done(bytes)
      },error=>{
        if(assets.get(key)===asset)assets.delete(key)
        for(const waiter of asset.waiters)waiter.fail(error)
      })
    }
    return new Promise((resolve,reject)=>{
      const waiter={
        done(bytes){detach();resolve(bytes)},
        fail(error){detach();reject(error)}
      }
      function detach(){
        signal.removeEventListener('abort',cancel)
        asset.waiters.delete(waiter)
      }
      function cancel(){
        waiter.fail(signal.reason)
        if(!asset.waiters.size){
          assets.delete(key)
          asset.controller.abort()
        }
      }
      asset.waiters.add(waiter)
      signal.addEventListener('abort',cancel,{once:true})
    })
  }
}
