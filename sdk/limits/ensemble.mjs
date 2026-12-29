// Merge the active SPT1 pages into a single ordered Blood program. The
// selected address on each track is a phase, so seek order is immaterial.
import {openTrack} from './schedule.mjs'
import {open} from '../core.mjs'
const MiB=1024**2
function check(value,message){if(!value)throw RangeError(message)}
export function ensemble(inputs,{maxBytes=64*MiB,maxWrites=64000000,pageKeys=4096}={}){
  check(Array.isArray(inputs)&&inputs.length>0&&inputs.length<=64,'layer count')
  check(Number.isSafeInteger(maxBytes)&&maxBytes>0&&maxBytes<=64*MiB,'storage')
  check(Number.isSafeInteger(maxWrites)&&maxWrites>0&&maxWrites<=64000000,'work')
  const count=inputs.length
  let size=0
  for(const a of inputs){
    check(a instanceof Uint8Array,'track bytes')
    size+=a.length
    check(size<=maxBytes,'aggregate bytes')
  }
  const tracks=inputs.map(a=>openTrack(a,{pageKeys,pageBytes:Math.floor(32*MiB/count),maxWrites:Math.floor(maxWrites/count)}))
  const {width,height,hz}=tracks[0].info
  const background=new DataView(inputs[0].buffer,inputs[0].byteOffset).getUint32(16,true)
  for(const [i,t] of tracks.entries()){
    const b=inputs[i]
    check(t.info.width===width&&t.info.height===height&&t.info.hz===hz&&
      new DataView(b.buffer,b.byteOffset).getUint32(16,true)===background,'inconsistent track')
  }
  function compile(pages){
    const src=pages.map((page,i)=>tracks[i].program(page))
    // Each input page has an 8-word header, one clock and one layer.
    const length=8+src.reduce((n,p)=>n+p.length/4-8,0)
    const out=new Uint8Array(length*4),d=new DataView(out.buffer)
    const set=(i,v)=>d.setUint32(i*4,v,true)
    ;[0x3142464c,width,height,hz,count,count,0,background].forEach((v,i)=>set(i,v))
    let pos=8+3*count
    for(const [i,p] of src.entries()){
      const input=new DataView(p.buffer)
      const n=input.getUint32(13*4,true)
      out.set(p.subarray(32,44),32+i*12)
      out.set(p.subarray(44),pos*4)
      set(pos+1,i)
      for(let j=0;j<=n;j++)set(pos+3+j,input.getUint32((14+j)*4,true)+pos-11)
      pos+=p.length/4-11
    }
    return out
  }
  function renderer(life){
    let current=[],lengths=[],active=null,closed=false,busy=false
    return {
      async draw(sample,target){
        if(closed||busy)throw Error(closed?'closed':'busy')
        busy=true
        try{
          const slots=tracks.map(t=>t.locate(sample))
          if(slots.some((s,i)=>s.page!==current[i])){
            const pages=slots.map(s=>s.page)
            const program=compile(pages)
            active?.close();active=null;current=[]
            const scene=await open(program,{life})
            try{active=await scene.createRenderer()}finally{scene.close()}
            if(closed){active.close();active=null;throw Error('closed')}
            lengths=pages.map((_,i)=>new DataView(program.buffer).getUint32(32+12*i,true))
            current=pages
          }
          // Page clocks map a slot to its exact held pose.
          const phases={}
          for(const [i,s] of slots.entries()){
            const n=lengths[i]
            phases['clock-'+i]=[s.slot,n]
          }
          return active.draw({phases},target)
        }finally{busy=false}
      },
      close(){closed=true;active?.close();active=null}
    }
  }
  return Object.freeze({renderer,nextChange(t){
    let earliest=null
    for(const track of tracks){
      const edge=track.nextChange(t)
      if(edge!==null&&(earliest===null||edge<earliest))earliest=edge
    }
    return earliest
  }})
}
