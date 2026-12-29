import {ensemble} from './ensemble.mjs'
const limit=64*1024**2
const check=value=>{if(!value)throw RangeError('Invalid SPG1 directory')}
export function packGroup(inputs,{groups=inputs.map((_,i)=>i),periods=[],events=[]}={}){
  const options={groups,periods,events}
  ensemble(inputs,options) // validate contents and binding before export
  const n=inputs.length,g=new Set(groups).size
  let at=16+4*g+20*events.length+8*n
  const size=inputs.reduce((s,b)=>s+b.length,at)
  check(size<=limit)
  const out=new Uint8Array(size),v=new DataView(out.buffer)
  let pos=0
  function word(value){v.setUint32(pos,Number(value),true);pos+=4}
  function stamp(value){v.setBigUint64(pos,BigInt(value),true);pos+=8}
  ;[0x31475053,n,g,events.length].forEach(word)
  for(let i=0;i<g;i++)word(periods[i]??0)
  for(const e of events){word(e.group);stamp(e.start);stamp(e.end)}
  inputs.forEach((b,i)=>{
    out.set(b,at);at+=b.length
    word(groups[i]);word(at)
  })
  return out
}

export function openGroup(bytes,limits={}){
  check(bytes instanceof Uint8Array&&bytes.length>=16&&bytes.length%4===0&&bytes.length<=limit&&bytes.length<=(limits.maxBytes??limit))
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let pos=0
  function word(){pos+=4;return v.getUint32(pos-4,true)}
  function stamp(){pos+=8;return v.getBigUint64(pos-8,true)}
  check(word()===0x31475053)
  const n=word(),g=word(),e=word()
  let at=16+4*g+20*e+8*n
  check(n>0&&n<=64&&g>0&&g<=n&&e<=64&&at<=bytes.length)
  const periods=Array.from({length:g},word)
  const events=Array.from({length:e},()=>({group:word(),start:stamp(),end:stamp()}))
  const groups=[],inputs=[]
  for(let i=0;i<n;i++){
    const id=word(),end=word()
    check(id<g&&end>at&&end%4===0&&end<=bytes.length)
    groups.push(id);inputs.push(bytes.subarray(at,end));at=end
  }
  check(at===bytes.length)
  return ensemble(inputs,{...limits,groups,periods,events})
}
