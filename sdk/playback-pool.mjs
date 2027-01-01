// The pool meters declared ceilings, including views still opening or
// closing. A physical worker can own multiple isolated ports.
const MiB=1024*1024
const takeCap=8*MiB
const maxima={maxPixels:3440*1440,maxBytes:36*MiB,maxDecodedBytes:35*MiB}
const keys=Object.keys(maxima)
function positive(value){
  if(!Number.isSafeInteger(value)||value<1)throw RangeError('Invalid playback pool budget')
  return value
}
export function channels({workers=2,maxViews=16,responseTimeoutMs=0,maxPixels=3440*1440,
  maxBytes=36*MiB,maxDecodedBytes=70*MiB,maxTakeBytes=takeCap,
  maxReadbackBytes=Math.min(4*maxPixels,Number.MAX_SAFE_INTEGER)}={}){
  if(!Number.isSafeInteger(maxReadbackBytes)||maxReadbackBytes<0||
    !Number.isSafeInteger(maxTakeBytes)||maxTakeBytes<0)
    throw RangeError('Invalid playback pool budget')
  if(!Number.isInteger(responseTimeoutMs)||responseTimeoutMs<0||responseTimeoutMs>2147483647)
    throw RangeError('Invalid playback worker timeout')
  let readbackBytes=0,retained=0
  positive(workers)
  positive(maxViews)
  const budget={maxPixels,maxBytes,maxDecodedBytes}
  const used={maxPixels:0,maxBytes:0,maxDecodedBytes:0}
  for(const key of keys)positive(budget[key])
  const lanes=new Set()
  let serial=0,views=0,closed=false,knownPixels=0,knownCost=0
  function select(exclusive){
    if(lanes.size<workers)return start(exclusive)
    const available=exclusive?[]:[...lanes].filter(lane=>!lane.exclusive)
    if(!available.length)throw RangeError('Playback pool worker limit')
    // Estimate unknown work from the current gallery's cost per pixel.
    const perPixel=knownPixels?knownCost/knownPixels:1
    const load=lane=>lane.cost+lane.unknown*perPixel
    return available.sort((a,b)=>load(a)-load(b)||a.pixels-b.pixels||
      a.entries.size-b.entries.size)[0]
  }
  function retire(lane,error){
    if(!lanes.delete(lane))return
    lane.worker.terminate()
    const entries=[...lane.entries]
    for(const entry of entries)entry.release()
    for(const entry of entries)entry.notify(error)
  }
  function start(exclusive){
    const worker=new Worker(new URL('./playback-worker.mjs',import.meta.url),{type:'module'})
    const lane={worker,exclusive,id:++serial,entries:new Set(),pixels:0,cost:0,unknown:0}
    lanes.add(lane)
    worker.onerror=e=>{
      e.preventDefault()
      retire(lane,Error(e.message||'Playback worker unavailable'))
    }
    worker.onmessageerror=()=>retire(lane,Error('Invalid worker message'))
    return lane
  }
  function reserve(limits,shutdown,demand,exclusive=false,takeBytes=0){
    if(typeof exclusive!=='boolean')throw TypeError('Invalid exclusive reservation')
    if(closed)throw Error('Playback pool closed')
    if(views>=maxViews)throw RangeError('Playback pool view limit')
    if(!Number.isSafeInteger(takeBytes)||takeBytes<0||takeBytes>takeCap)
      throw RangeError('Invalid take size')
    if(takeBytes>maxTakeBytes-retained)throw RangeError('Playback pool exceeds maxTakeBytes')
    const charge={}
    for(const key of keys){
      charge[key]=positive(limits[key]??maxima[key])
      if(charge[key]>maxima[key]||charge[key]>budget[key]-used[key])
        throw RangeError('Playback pool exceeds '+key)
    }
    let cost=0
    if(demand!==undefined){
      const {drawUs,drawHz}=demand??{}
      if(!Number.isFinite(drawUs)||drawUs<=0||!Number.isFinite(drawHz)||drawHz<=0||
        drawUs*drawHz>Number.MAX_SAFE_INTEGER-knownCost)
        throw RangeError('Invalid playback demand')
      cost=Math.max(1,Math.ceil(drawUs*drawHz))
    }
    const lane=select(exclusive)
    let ports
    try{ports=new MessageChannel()}
    catch(error){
      if(!lane.entries.size)retire(lane)
      throw error
    }
    const {port1,port2}=ports
    function account(sign){
      retained+=sign*takeBytes
      const pixels=sign*charge.maxPixels
      lane.pixels+=pixels
      if(exclusive)return
      if(cost){
        lane.cost+=sign*cost
        knownPixels+=pixels
        knownCost+=sign*cost
      }else lane.unknown+=pixels
    }
    let resolve
    const promise=new Promise(done=>{resolve=done})
    // No heartbeat while idle. Start a deadline only for an outstanding
    // operation. A new command cannot postpone an older reply's deadline.
    const outstanding=responseTimeoutMs?new Map():null
    let timer
    function arm(){
      if(!outstanding.size)return
      const end=outstanding.values().next().value
      timer=setTimeout(()=>{
        if(!lane.entries.has(entry))return
        retire(lane,Error('Playback worker response timed out'))
      },Math.max(1,Math.ceil(end-performance.now())))
    }
    function expect(id){
      if(!outstanding)return
      outstanding.set(id,performance.now()+responseTimeoutMs)
      if(outstanding.size===1)arm()
    }
    function received(id){
      if(!outstanding?.has(id))return
      const first=outstanding.keys().next().value===id
      outstanding.delete(id)
      if(first){clearTimeout(timer);arm()}
    }
    let closing=false
    const readbacks=new Set()
    // A queued resize may change the output before a snapshot runs.
    const bytes=4*charge.maxPixels
    const endpoint={
      lane:lane.id,
      postMessage(message,transfer){
        if(closing||!lane.entries.has(entry))throw Error('Playback view closed')
        const pixels=message.op==='snapshot'&&message.value
        if(pixels&&bytes>maxReadbackBytes-readbackBytes)throw RangeError('Playback pool readback limit')
        port1.postMessage(message,transfer)
        expect(message.id)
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
          }else{port1.postMessage({op:'close'});expect('release')}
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
      clearTimeout(timer)
      outstanding?.clear()
      port1.close()
      views--
      account(-1)
      for(const key of keys)used[key]-=charge[key]
      resolve()
    }}
    lane.entries.add(entry)
    views++
    account(1)
    for(const key of keys)used[key]+=charge[key]
    port1.onmessage=event=>{
      received(event.data.id)
      if(readbacks.delete(event.data.id))readbackBytes-=bytes
      if(event.data.released){
        entry.release()
        if(!lane.entries.size)retire(lane)
      }else if(!closing)endpoint.onmessage(event)
    }
    port1.onmessageerror=()=>retire(lane,Error('Invalid playback reply'))
    try{lane.worker.postMessage({op:'connect',value:port2},[port2]);expect(0)}
    catch(error){
      entry.release()
      if(!lane.entries.size)retire(lane)
      throw error
    }
    return endpoint
  }
  return {
    reserve,
    // Keep the untimed stats record compatible with existing hosts.
    stats:()=>({workers:lanes.size,views,readbackBytes,...used,...(retained?{takeBytes:retained}:{})}),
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
