// TK01 is a timed sidecar for one edition. Every row points directly
// to its time origin so a seek needs no earlier frames.
import {crc} from './media/index.mjs'

const last=(1n<<64n)-1n,cap=8*1024*1024
function check(value){
  if(!value)throw RangeError('Invalid TK01 take')
}
function time(value){
  check((typeof value==='bigint'||Number.isSafeInteger(value))&&value>=0&&value<=last)
  return BigInt(value)
}
function advance(base,delta,hz){
  const n=base+delta*BigInt(hz)/1000000n
  return n>last?last:n
}
function row(i){return 12+16*i}
function limits(count,hz){
  check(count>0&&count<=65536&&Number.isInteger(hz)&&hz>0&&hz<=1000000)
}

// Each entry is {us,request}. Supplying sample starts a new time origin.
// Omitting it carries the fractional tick across edits to the view.
export function compileTake(scene,keys){
  check(Array.isArray(keys))
  const count=keys.length,hz=scene.info.hz
  limits(count,hz)
  let length=row(count)+4,prior=-1n,anchor=0,start=0n,base=0n
  const records=[]
  for(let i=0;i<count;i++){
    const {us,request}=keys[i]
    const t=time(us)
    check(i?t>prior:t===0n)
    check(request&&typeof request==='object'&&!Array.isArray(request))
    if(i===0||request.sample!==undefined){
      anchor=i
      start=t
      base=time(request.sample===undefined?0n:request.sample)
    }
    const record=scene.save({...request,sample:advance(base,t-start,hz)})
    length+=record.length
    check(length<=cap)
    records.push({t,anchor,record})
    prior=t
  }
  const bytes=new Uint8Array(length),v=new DataView(bytes.buffer)
  bytes.set([84,75,48,49])
  v.setUint32(4,count,true)
  v.setUint32(8,hz,true)
  let pos=row(count)
  for(const [i,{t,anchor,record}] of records.entries()){
    v.setBigUint64(row(i),t,true)
    v.setUint32(row(i)+8,pos,true)
    v.setUint32(row(i)+12,anchor,true)
    bytes.set(record,pos)
    pos+=record.length
  }
  v.setUint32(pos,crc(bytes.subarray(0,pos)),true)
  return bytes
}

export function openTake(scene,input){
  check(input instanceof Uint8Array&&input.length>=80&&input.length<=cap)
  const bytes=new Uint8Array(input),v=new DataView(bytes.buffer)
  const word=i=>v.getUint32(i,true),wide=i=>v.getBigUint64(i,true)
  const count=word(4),hz=word(8),end=bytes.length-4
  limits(count,hz)
  check(word(0)===0x31304b54&&hz===scene.info.hz&&row(count)+48*count<=end&&
    word(end)===crc(bytes.subarray(0,end)))
  const at=i=>wide(row(i))
  const offset=i=>i===count?end:word(row(i)+8)
  const origin=i=>word(row(i)+12)
  const request=i=>scene.restore(bytes.subarray(offset(i),offset(i+1)))
  const sample=(i,t)=>advance(wide(offset(i)+12),t-at(i),hz)
  check(at(0)===0n&&offset(0)===row(count))
  for(let i=0;i<count;i++){
    check((!i||at(i)>at(i-1))&&offset(i+1)<=end&&offset(i+1)>=offset(i)+48)
    const q=request(i)
    if(origin(i)!==i)check(i>0&&origin(i)===origin(i-1)&&q.sample===sample(origin(i),at(i)))
  }
  function locate(us){
    const t=time(us)
    let lo=0,hi=count
    while(lo+1<hi){
      const mid=(lo+hi)>>1
      if(at(mid)<=t)lo=mid
      else hi=mid
    }
    return lo
  }
  function evaluate(us){
    const i=locate(us)
    return {...request(i),sample:sample(origin(i),BigInt(us))}
  }
  return Object.freeze({count,hz,locate,at:evaluate,recordAt:us=>scene.save(evaluate(us)),
    nextChange(renderer,us,includeEvents=true){
      const i=locate(us),a=origin(i)
      const key=i+1<count?at(i+1):null
      const q=evaluate(us)
      const next=renderer.nextChange(q,includeEvents)
      if(next===null)return key
      check(next>q.sample)
      const ticks=BigInt(next)-wide(offset(a)+12)
      const wake=at(a)+(ticks*1000000n+BigInt(hz)-1n)/BigInt(hz)
      return wake>last||(key!==null&&key<wake)?key:wake
    },
    key(i){
      check(Number.isInteger(i)&&i>=0&&i<count)
      const q=request(i)
      if(origin(i)!==i)delete q.sample
      return {us:at(i),request:q}
    }})
}

// Accept the author's decoded performanceSource without shipping tracker
// code in the player. Only the mapped clocks acquire new holds.
export function compilePerformance(scene,source,bindings,request={}){
  const {frames,channels}=source
  check(Array.isArray(frames)&&frames.length>0&&frames.length<=65536&&Array.isArray(channels))
  check(bindings&&[Object.prototype,null].includes(Object.getPrototypeOf(bindings)))
  const map=Object.entries(bindings)
  const {sample,...view}=scene.restore(scene.save(request))
  check(map.length&&map.every(([clock,id])=>scene.info.clocks.includes(clock)&&
    !Object.hasOwn(view.phases,clock)&&typeof id==='string'&&channels.includes(id)))
  const keys=[]
  let previous=-1
  for(const [i,frame] of frames.entries()){
    const {ms}=frame
    check(Number.isSafeInteger(ms)&&ms>=0&&ms>=previous)
    previous=ms
    // Several tracker samples may round to the same millisecond.
    if(frames[i+1]?.ms===ms)continue
    const phases=Object.assign(Object.create(null),view.phases)
    let changed=false
    for(const [clock,id] of map){
      const pair=frame.value(id),old=keys.at(-1)?.request.phases[clock]
      check(Array.isArray(pair)&&pair.length===2)
      phases[clock]=pair.slice()
      if(!old||old[0]!==pair[0]||old[1]!==pair[1])changed=true
    }
    if(!changed)continue
    const us=BigInt(ms-frames[0].ms)*1000n
    const entry={...view,phases}
    if(!keys.length)entry.sample=sample
    check(row(keys.length+1)+(keys.length+1)*(48+56*Object.keys(phases).length)+4<=cap)
    keys.push({us,request:entry})
  }
  return compileTake(scene,keys)
}
