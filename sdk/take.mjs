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
  if(word(0)===0x31304454||word(0)===0x31304354){
    const len=word(12),start=16+len
    check(len>=104&&len<=3632&&start<=end)
    const template=scene.restore(bytes.subarray(16,start))
    const names=scene.info.clocks.filter(id=>Object.hasOwn(template.phases,id))
    if(word(0)===0x31304354){
      const index=start+8*(count-1),data=index+4*names.length
      check(names.length>0&&data<=end)
      const at=i=>i?wide(start+8*(i-1)):0n
      const limit=k=>k<0?0:word(index+4*k)
      const key=j=>v.getUint16(data+10*j,true)
      check(data+10*limit(names.length-1)===end)
      for(let i=1;i<count;i++)check(at(i)>at(i-1))
      for(let k=0;k<names.length;k++){
        const a=limit(k-1),b=limit(k)
        check(a<=b&&b-a<count&&data+10*b<=end)
        let prev=0
        for(let j=a;j<b;j++){
          const i=key(j),p=data+10*j
          check(i>prev&&i<count&&word(p+2)<word(p+6))
          prev=i
        }
      }
      function column(i){
        const phases=Object.create(null)
        for(const [k,id] of names.entries()){
          const first=limit(k-1)
          let lo=first,hi=limit(k)
          while(lo<hi){
            const m=(lo+hi)>>1
            if(key(m)<=i)lo=m+1
            else hi=m
          }
          const p=data+10*(lo-1)
          phases[id]=lo===first?template.phases[id].slice():[word(p+2),word(p+6)]
        }
        return {...template,viewport:{...template.viewport},phases}
      }
      return reader(scene,count,hz,at,()=>0,column,()=>template.sample,true)
    }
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
    return reader(scene,count,hz,at,()=>0,request,()=>template.sample,true)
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

function reader(scene,count,hz,at,origin,request,base,fixedCamera=false){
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
  return Object.freeze({count,hz,fixedCamera,locate,at:evaluate,recordAt:us=>scene.save(evaluate(us)),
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
  check(typeof format==='function'||['TK01','TD01','TC01','auto'].includes(format))
  const {frames,channels}=source
  check(Array.isArray(frames)&&frames.length>0&&frames.length<=65536&&Array.isArray(channels))
  check(bindings&&[Object.prototype,null].includes(Object.getPrototypeOf(bindings)))
  const map=Object.entries(bindings)
  const {sample,...view}=scene.restore(scene.save(request))
  check(map.length&&map.every(([clock,id])=>scene.info.clocks.includes(clock)&&
    !Object.hasOwn(view.phases,clock)&&typeof id==='string'&&channels.includes(id)))
  const keys=[]
  let previous=-1,prior
  const compact=format!=='TK01'
  const names=scene.info.clocks.filter(id=>Object.hasOwn(view.phases,id)||Object.hasOwn(bindings,id))
  const hz=scene.info.hz
  limits(frames.length,hz)
  const times=compact?new BigUint64Array(frames.length):null
  const columns=names.map(()=>({used:0,v:new DataView(new ArrayBuffer(0))}))
  let template,changes=0,count=0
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
    if(compact){
      times[count]=time(us)
      if(!count)template=scene.save({...view,sample,phases})
      else for(const [k,id] of names.entries()){
        const [n,d]=phases[id]
        if(n===prior[id][0]&&d===prior[id][1])continue
        for(const x of [n,d])check((Number.isSafeInteger(x)||typeof x==='bigint')&&x>=0&&x<=0xffffffff)
        check(n<d)
        changes++
        // Stop once no permitted layout can fit, before retaining another row.
        const base=20+template.length+count*8
        check((format!=='TC01'&&base+8*count*names.length<=cap)||
          (format!=='TD01'&&base+4*names.length+10*changes<=cap))
        const col=columns[k],p=col.used
        if(p===col.v.byteLength){
          const next=new Uint8Array(Math.max(80,p*2))
          next.set(new Uint8Array(col.v.buffer))
          col.v=new DataView(next.buffer)
        }
        col.v.setUint16(p,count,true)
        col.v.setUint32(p+2,Number(n),true)
        col.v.setUint32(p+6,Number(d),true)
        col.used+=10
      }
      count++
      prior=phases
      continue
    }
    prior=phases
    const entry={...view,phases}
    if(!keys.length)entry.sample=sample
    check(row(keys.length+1)+(keys.length+1)*(48+56*Object.keys(phases).length)+4<=cap)
    keys.push({us,request:entry})
  }
  if(!compact)return compileTake(scene,keys)
  const start=16+template.length,index=start+8*(count-1)
  const sparse=index+4*names.length+10*changes
  const dense=index+8*(count-1)*names.length
  // The host may price actual transfer bytes. Never sample a live signal twice.
  if(typeof format==='function'){
    let best,score=Infinity
    for(const useColumns of [false,true]){
      if((useColumns?sparse:dense)+4>cap)continue
      const wire=encode(useColumns)
      const cost=format(wire.slice())
      check(Number.isSafeInteger(cost)&&cost>=0)
      if(cost<score||(cost===score&&wire.length<best.length)){
        best=wire
        score=cost
      }
    }
    check(best)
    return best
  }
  return encode(format==='TC01'||(format==='auto'&&sparse<dense))

  function encode(useColumns){
    const end=useColumns?sparse:dense
    check(end+4<=cap)
    const bytes=new Uint8Array(end+4),v=new DataView(bytes.buffer)
    bytes.set([84,useColumns?67:68,48,49])
    v.setUint32(4,count,true)
    v.setUint32(8,hz,true)
    v.setUint32(12,template.length,true)
    bytes.set(template,16)
    const stride=useColumns?8:8+8*names.length
    for(let i=1;i<count;i++)v.setBigUint64(start+(i-1)*stride,times[i],true)
    let written=0
    for(const [k,col] of columns.entries()){
      if(useColumns){
        bytes.set(new Uint8Array(col.v.buffer,0,col.used),index+4*names.length+written)
        written+=col.used
        v.setUint32(index+4*k,written/10,true)
      }else{
        // The first value lives in the canonical PR01 hold.
        let pair=v.getBigUint64(16+44+56*k+48,true),j=0
        for(let i=1;i<count;i++){
          if(j<col.used&&col.v.getUint16(j,true)===i){
            pair=col.v.getBigUint64(j+2,true)
            j+=10
          }
          v.setBigUint64(start+(i-1)*stride+8+8*k,pair,true)
        }
      }
    }
    v.setUint32(end,crc(bytes.subarray(0,end)),true)
    return bytes
  }
}

// TM01 is a portable cursor. Validate the recording against its edition
// with openTake or playback before using the returned position.
async function identity(wire){
  check(wire instanceof Uint8Array&&wire.length>=80&&wire.length<=cap)
  return new Uint8Array(await crypto.subtle.digest('SHA-256',wire))
}
export async function saveTakeMark(wire,us){
  const bytes=new Uint8Array(48),v=new DataView(bytes.buffer)
  bytes.set([84,77,48,49])
  v.setBigUint64(4,time(us),true)
  bytes.set(await identity(wire),12)
  v.setUint32(44,crc(bytes.subarray(0,44)),true)
  return bytes
}
export async function restoreTakeMark(wire,input){
  check(input instanceof Uint8Array&&input.length===48)
  const bytes=new Uint8Array(input),v=new DataView(bytes.buffer)
  check(v.getUint32(0,true)===0x31304d54&&v.getUint32(44,true)===crc(bytes.subarray(0,44)))
  const digest=await identity(wire)
  if(!digest.every((x,i)=>x===bytes[12+i]))throw RangeError('Position belongs to a different recording')
  return v.getBigUint64(4,true)
}
