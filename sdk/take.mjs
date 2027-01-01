// TK01 is a timed sidecar for one edition. Every row points directly
// to its time origin so a seek needs no earlier frames.
import {crc} from './media/index.mjs'

const last=(1n<<64n)-1n,cap=8*1024*1024
function check(value){
  if(!value)throw RangeError('Invalid timed take')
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
  check(hz===scene.info.hz&&word(end)===crc(bytes.subarray(0,end)))
  if(word(0)===0x31304454){
    const len=word(12),start=16+len
    check(len>=104&&len<=3632&&start<=end)
    const template=scene.restore(bytes.subarray(16,start))
    const names=scene.info.clocks.filter(id=>Object.hasOwn(template.phases,id))
    const stride=8+8*names.length
    check(names.length>0&&start+(count-1)*stride===end)
    const pos=i=>start+(i-1)*stride
    const at=i=>i?wide(pos(i)):0n
    for(let i=1;i<count;i++){
      check(at(i)>at(i-1))
      for(let j=pos(i)+8;j<pos(i)+stride;j+=8)check(word(j)<word(j+4))
    }
    function request(i){
      const phases=Object.create(null)
      for(const [k,id] of names.entries()){
        const j=pos(i)+8+8*k
        phases[id]=i?[word(j),word(j+4)]:template.phases[id].slice()
      }
      return {...template,viewport:{...template.viewport},phases}
    }
    return reader(scene,count,hz,at,()=>0,request,()=>template.sample)
  }
  check(word(0)===0x31304b54&&row(count)+48*count<=end)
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
  return reader(scene,count,hz,at,origin,request,i=>wide(offset(i)+12))
}

function reader(scene,count,hz,at,origin,request,base){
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
    return {...request(i),sample:advance(base(origin(i)),BigInt(us)-at(origin(i)),hz)}
  }
  return Object.freeze({count,hz,locate,at:evaluate,recordAt:us=>scene.save(evaluate(us)),
    nextChange(renderer,us,includeEvents=true){
      const i=locate(us),a=origin(i)
      const key=i+1<count?at(i+1):null
      const q=evaluate(us)
      const next=renderer.nextChange(q,includeEvents)
      if(next===null)return key
      check(next>q.sample)
      const ticks=BigInt(next)-base(a)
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
export function compilePerformance(scene,source,bindings,request={},format='TK01'){
  check(format==='TK01'||format==='TD01')
  const {frames,channels}=source
  check(Array.isArray(frames)&&frames.length>0&&frames.length<=65536&&Array.isArray(channels))
  check(bindings&&[Object.prototype,null].includes(Object.getPrototypeOf(bindings)))
  const map=Object.entries(bindings)
  const {sample,...view}=scene.restore(scene.save(request))
  check(map.length&&map.every(([clock,id])=>scene.info.clocks.includes(clock)&&
    !Object.hasOwn(view.phases,clock)&&typeof id==='string'&&channels.includes(id)))
  const keys=[]
  let previous=-1,prior
  const dense=format==='TD01'
  const names=scene.info.clocks.filter(id=>Object.hasOwn(view.phases,id)||Object.hasOwn(bindings,id))
  const stride=8+8*names.length
  const hz=scene.info.hz
  limits(frames.length,hz)
  let bytes,v,end,count=0
  for(const [i,frame] of frames.entries()){
    const {ms}=frame
    check(Number.isSafeInteger(ms)&&ms>=0&&ms>=previous)
    previous=ms
    // Several tracker samples may round to the same millisecond.
    if(frames[i+1]?.ms===ms)continue
    const phases=Object.assign(Object.create(null),view.phases)
    let changed=false
    for(const [clock,id] of map){
      const pair=frame.value(id),old=prior?.[clock]
      check(Array.isArray(pair)&&pair.length===2)
      phases[clock]=pair.slice()
      if(!old||old[0]!==pair[0]||old[1]!==pair[1])changed=true
    }
    if(!changed)continue
    const us=BigInt(ms-frames[0].ms)*1000n
    prior=phases
    if(dense){
      if(!count){
        const template=scene.save({...view,sample,phases})
        end=16+template.length
        bytes=new Uint8Array(Math.min(cap,end+(frames.length-1)*stride+4))
        v=new DataView(bytes.buffer)
        bytes.set([84,68,48,49])
        v.setUint32(8,hz,true)
        v.setUint32(12,template.length,true)
        bytes.set(template,16)
      }else{
        check(end+stride+4<=cap)
        v.setBigUint64(end,time(us),true)
        end+=8
        for(const id of names){
          const [n,d]=phases[id]
          for(const x of [n,d])check((Number.isSafeInteger(x)||typeof x==='bigint')&&x>=0&&x<=0xffffffff)
          check(n<d)
          v.setUint32(end,Number(n),true)
          v.setUint32(end+4,Number(d),true)
          end+=8
        }
      }
      count++
      continue
    }
    const entry={...view,phases}
    if(!keys.length)entry.sample=sample
    check(row(keys.length+1)+(keys.length+1)*(48+56*Object.keys(phases).length)+4<=cap)
    keys.push({us,request:entry})
  }
  if(dense){
    v.setUint32(4,count,true)
    v.setUint32(end,crc(bytes.subarray(0,end)),true)
    return bytes.length===end+4?bytes:bytes.slice(0,end+4)
  }
  return compileTake(scene,keys)
}
