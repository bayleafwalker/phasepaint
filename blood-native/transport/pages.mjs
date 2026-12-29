// Fetch only groups of poses needed for a requested viewing window. Never
// expose the partially populated Blood program without its residency guard.
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {bounded,fetchAsset,hash} from './delivery.mjs'

const LIMIT=32*1024*1024
const require=(ok,msg)=>{if(!ok)throw Error(msg)}
const pin=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const uint=(n,max)=>Number.isInteger(n) && n>=0 && n<=max
function validate(m){
  require(m?.schema==='LifePages1' && uint(m.step,384) && m.step &&
    pin(m.raw?.sha256) && uint(m.raw.bytes,LIMIT) && !(m.raw.bytes%4) &&
    uint(m.index,Math.min(m.raw.bytes,4*(8+3*64+54*64+64*(4+4096)))) && m.index>=32 && !(m.index%4) &&
    Array.isArray(m.groups) && m.groups.length>0 && m.groups.length<=Math.min(384,Math.ceil(4096/m.step)) &&
    m.groups.every(g=>pin(g?.sha256) && uint(g.rawBytes,LIMIT) && !(g.rawBytes%4) &&
      uint(g.bytes,g.rawBytes+65536) && g.bytes>=18) &&
    m.groups.reduce((n,g)=>n+g.rawBytes,0)===m.raw.bytes && m.groups[0].rawBytes>=m.index,
    'Invalid pages manifest')
}

function layout(m,first){
  const words=new Uint32Array(first.buffer,0,m.index/4)
  const clocks=words[4], count=words[5]
  require((words[0]===0x3142464c || words[0]===0x3144464c) &&
    clocks<=64 && count && count<=64 && words[6]<=64,'Invalid program header')
  const head=8+3*clocks+54*words[6]
  require(head<=words.length,'Truncated clock data')
  for(let i=8;i<8+3*clocks;i+=3)
    require(words[i+1]<words[i] && words[i+2]<words[i],'Invalid clock')
  const layers=[], offsets=m.groups.map((_,i)=>i?0:m.index)
  let at=head, original=head, max=0
  for(let layer=0;layer<count;layer++){
    const clock=words[at+1],poses=words[at+2]
    require(poses>0 && poses<=4096 && at+4+poses<=words.length &&
      (clock<clocks || (clock===64 && poses===1)),'Invalid layer')
    original+=4+poses
    require(words[at+3]===original,'Invalid pose index')
    const parts=[]
    for(let i=0;i<poses;i++){
      const group=Math.floor(i/m.step),end=original+words[at+4+i]
      const length=(end-original)*4
      require(length%8===0 &&
        group<m.groups.length && offsets[group]+length<=m.groups[group].rawBytes,'Invalid pose index')
      parts.push({group,from:offsets[group],length})
      offsets[group]+=length
      original=end
    }
    layers.push({clock,poses,at,parts})
    at+=4+poses
    max=Math.max(max,poses)
  }
  require(at===words.length && 4*original===m.raw.bytes &&
    Math.ceil(max/m.step)===m.groups.length &&
    offsets.every((offset,i)=>offset===m.groups[i].rawBytes),'Inconsistent group sizes')

  function needed(tick,phases){
    let t
    if(phases===undefined){
      require(typeof tick==='bigint'||Number.isSafeInteger(tick),'Expected integer tick')
      t=BigInt(tick)
      require(t>=0n && t<=0xffffffffffffffffn,'Tick out of range')
    }else require(Array.isArray(phases) && phases.length===clocks,'Invalid phases')
    const groups=new Set([0])
    for(const {clock,poses,parts} of layers){
      if(clock===64)continue
      let n,d
      if(phases===undefined){
        const c=8+3*clock
        d=BigInt(words[c])
        n=(t*BigInt(words[c+1])+BigInt(words[c+2]))%d
      }else{
        const pair=phases[clock]
        require(Array.isArray(pair) && pair.length===2 &&
          pair.every(x=>typeof x==='bigint'||Number.isSafeInteger(x)),'Invalid phase pair')
        d=BigInt(pair[1])
        require(d>0n,'Invalid denominator')
        n=BigInt(pair[0])%d
        if(n<0n)n+=d
      }
      const part=parts[Number(n*BigInt(poses)/d)]
      if(part.length)groups.add(part.group)
    }
    return groups
  }

  function assemble(chunks){
    const data=new Uint32Array([...chunks.values()].reduce((s,c)=>s+c.length,0)/4)
    const raw=new Uint8Array(data.buffer)
    data.set(words.subarray(0,head))
    let out=head
    for(const {parts,at} of layers){
      data.set(words.subarray(at,at+3),out)
      let pos=out+3
      out+=4+parts.length
      data[pos++]=out
      for(const {group,from,length} of parts){
        const chunk=chunks.get(group)
        if(chunk){
          raw.set(chunk.subarray(from,from+length),4*out)
          out+=length/4
        }
        data[pos++]=out
      }
    }
    require(out===data.length,'Incomplete assembly')
    return raw
  }
  const drivers=Object.freeze(Array.from({length:clocks},(_,i)=>
    Object.freeze({period:words[8+3*i],step:words[9+3*i],offset:words[10+3*i]})))
  return {assemble,needed,drivers,hz:words[3]}
}

export async function openPages(wasm,url,expected,{signal,cacheBytes=LIMIT}={}){
  require(uint(cacheBytes,LIMIT) && cacheBytes>0,'Invalid cache budget')
  const manifest=new URL(url,location.href),requests=[]
  let total=0,attempts=0,refetchBytes=0,evictions=0
  let decodedBytes=0,repeatDecodedBytes=0
  const seen=new Set(),inflated=new Set()
  // Keep the summary exact even on a long-running host. Receipts folded out
  // of the diagnostic tail can still be in flight when a seek supersedes them.
  async function fetchPart(name,id,max,abort){
    const repeat=seen.has(name)
    seen.add(name)
    attempts++
    const log=[]
    const transfer=fetchAsset(manifest,name,id,max,abort,log)
    const receipt=log[0]
    requests.push(receipt)
    if(requests.length>512)requests.shift()
    try{return await transfer}
    finally{
      total+=receipt.bytes
      if(repeat)refetchBytes+=receipt.bytes
    }
  }
  require(manifest.origin===location.origin && pin(expected),'Invalid publication')
  const bytes=await fetchPart('',expected,65536,signal)
  const m=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  validate(m)
  async function load(i,abort){
    const entry=m.groups[i]
    const gzip=await fetchPart(i+'.gz',entry.sha256,entry.bytes,abort)
    require(gzip.length===entry.bytes,'Group size mismatch')
    const raw=await bounded(new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip')),entry.rawBytes)
    require(raw.length===entry.rawBytes,'Group inflation mismatch')
    decodedBytes+=raw.length
    if(inflated.has(i))repeatDecodedBytes+=raw.length
    inflated.add(i)
    return raw
  }
  require(m.groups[0].rawBytes<=cacheBytes,'Index exceeds cache budget')
  const first=await load(0,signal)
  const {assemble,needed,drivers,hz}=layout(m,first)
  let stored=new Map([[0,first]]),current,active

  const size=ids=>Array.from(ids).reduce((n,i)=>n+m.groups[i].rawBytes,0)
  function plan({ticks=[],phases=[],complete=false}={}){
    require(Array.isArray(ticks) && Array.isArray(phases) &&
      ticks.length+phases.length<=4096,'Invalid viewing window')
    const wanted=new Set([0])
    for(const t of ticks)for(const g of needed(t))wanted.add(g)
    for(const p of phases)for(const g of needed(0,p))wanted.add(g)
    if(complete)for(let i=0;i<m.groups.length;i++)wanted.add(i)
    return wanted
  }
  async function prepare(options={}){
    const {signal:stop}=options
    stop?.throwIfAborted()
    const wanted=plan(options)
    require(size(wanted)<=cacheBytes,'Viewing window exceeds cache budget')
    // Hints only affect eviction among unpinned pages. Validate them before
    // superseding any in-flight request. Rank the next use in visible stops.
    const {futureTicks=[],futurePhases=[]}=options
    require(Array.isArray(futureTicks)&&Array.isArray(futurePhases)&&futureTicks.length+futurePhases.length<=128&&!(futureTicks.length&&futurePhases.length),'Invalid lookahead')
    const reuse=futureTicks.length||futurePhases.length?new Map():null
    for(let i=0;i<futureTicks.length;i++)
      for(const id of needed(futureTicks[i]))if(!reuse.has(id))reuse.set(id,i)
    for(let i=0;i<futurePhases.length;i++)
      for(const id of needed(0,futurePhases[i]))if(!reuse.has(id))reuse.set(id,i)
    active?.abort()
    const pending=active=new AbortController()
    const abort=stop?AbortSignal.any([stop,pending.signal]):pending.signal
    const todo=[...wanted].filter(i=>!stored.has(i))
    const next=new Map(stored)
    // Keep group zero and the whole requested window. Reorder hits only
    // on commit, so a failed load cannot disturb the next eviction.
    for(const id of wanted)if(next.has(id)){
      const chunk=next.get(id)
      next.delete(id)
      next.set(id,chunk)
    }
    if(!todo.length && current){stored=next;return current}
    let bytes=size(next.keys())+size(todo),dropped=0
    // Stable sort leaves equally distant groups in least-recently-used order.
    const victims=reuse&&bytes>cacheBytes
      ?[...next.keys()].sort((a,b)=>(reuse.get(b)??128)-(reuse.get(a)??128))
      :next.keys()
    for(const id of victims){
      if(bytes<=cacheBytes)break
      if(wanted.has(id))continue
      bytes-=m.groups[id].rawBytes
      next.delete(id)
      dropped++
    }
    // Four concurrent downloads maximum. Do not retain partial failures.
    for(let start=0;start<todo.length;start+=4){
      const ids=todo.slice(start,start+4)
      abort.throwIfAborted()
      try{
        const chunks=await Promise.all(ids.map(i=>load(i,abort)))
        ids.forEach((id,j)=>next.set(id,chunks[j]))
      }catch(error){
        pending.abort()
        throw error
      }
    }
    abort.throwIfAborted()
    const raw=assemble(next)
    const done=next.size===m.groups.length
    if(done)require(await hash(raw)===m.raw.sha256,'Program digest mismatch')
    const reader=await openProgram(wasm,raw)
    abort.throwIfAborted()
    const covers=(t,p)=>[...needed(t,p)].every(i=>next.has(i))
    const requirePose=(t,p)=>require(covers(t,p),'Pose not loaded')
    current=Object.freeze({
      width:reader.width,height:reader.height,clockCount:reader.clockCount,palette:reader.palette,
      groups:Object.freeze([...next.keys()]),programBytes:raw.length,complete:done,
      covers(t){return covers(t)},
      coversPhases(p){return covers(0,p)},
      draw(t){requirePose(t);return reader.draw(t)},
      drawPhases(p,inks){requirePose(0,p);return reader.drawPhases(p,inks)},
      events:t=>reader.events(t),eventsAtPhases:p=>reader.eventsAtPhases(p),
      copyTransport(){require(done,'Incomplete transport');return assemble(next)},
      async cacheComplete(){
        require(done,'Incomplete transport')
        const cache=await caches.open('phasepaint-life1')
        const key=new URL('/.phasepaint-life1/raw/'+m.raw.sha256,location.origin)
        await cache.put(key,new Response(assemble(next)))
      }
    })
    evictions+=dropped
    stored=next
    return current
  }
  return Object.freeze({prepare,clocks:drivers,hz,step:m.step,groupCount:m.groups.length,
    cacheBytes,requiredBytes:options=>size(plan(options)),
    get residentBytes(){return size(stored.keys())},
    get evictions(){return evictions},
    get decodedBytes(){return decodedBytes},
    get repeatDecodedBytes(){return repeatDecodedBytes},
    get refetchBytes(){return refetchBytes},
    get requestCount(){return attempts},
    get receipts(){return requests.map(r=>({...r}))},
    get bytes(){return total}})
}
