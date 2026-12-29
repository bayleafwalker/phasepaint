// Merge the active SPT1 pages into a single ordered Blood program. The
// selected address on each track is a phase, so seek order is immaterial.
import {timeline} from './timeline.mjs'
import {openTrack,PoseLimit} from './schedule.mjs'
import {open} from '../core.mjs'
const MiB=1024**2
function check(value,message){if(!value)throw RangeError(message)}
export function ensemble(inputs,options={}){
  const {maxBytes=64*MiB,maxWrites=64000000,pageKeys=4096,maxResidentBytes=32*MiB}=options
  check(Number.isSafeInteger(maxResidentBytes)&&maxResidentBytes>0&&maxResidentBytes<=32*MiB,'resident limit')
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
  function fit(keys,bytes,writes){
    const indexed=inputs.map(a=>openTrack(a,{pageKeys:keys,pageBytes:bytes,maxWrites:writes}))
    let total=32,work=0
    for(const t of indexed){
      total+=t.info.largestPageBytes-32
      work+=t.info.busiestPageWrites
    }
    check(total<=32*MiB&&work<=maxWrites,'aggregate pose budget')
    return indexed
  }
  let tracks
  try{
    tracks=fit(pageKeys,Math.floor(32*MiB/count),Math.max(1,Math.floor(maxWrites/count)))
  }catch(error){
    if(!(error instanceof PoseLimit))throw error
    // Keep dense poses intact even if one exceeds a uniform share.
    tracks=fit(1,32*MiB,maxWrites)
  }
  const {width,height,hz}=tracks[0].info
  const background=new DataView(inputs[0].buffer,inputs[0].byteOffset).getUint32(16,true)
  for(const [i,t] of tracks.entries()){
    const b=inputs[i]
    check(t.info.width===width&&t.info.height===height&&t.info.hz===hz&&
      new DataView(b.buffer,b.byteOffset).getUint32(16,true)===background,'inconsistent track')
  }
  const resolve=timeline(tracks,options)
  let resident=0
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
    let held=0
    function release(){
      active?.close();active=null;current=[]
      resident-=held;held=0
    }
    return {
      async draw(sample,target,phases=[]){
        if(closed||busy)throw Error(closed?'closed':'busy')
        busy=true
        try{
          const {slots}=resolve(sample,phases)
          if(slots.some((s,i)=>s.page!==current[i])){
            const pages=slots.map(s=>s.page)
            const bytes=pages.reduce((v,p,i)=>v+tracks[i].pageSize(p)-32,32)
            check(resident-held+bytes<=maxResidentBytes,'resident page budget')
            release()
            held=bytes;resident+=bytes
            let program
            try{
              program=compile(pages)
              const scene=await open(program,{life})
              try{active=await scene.createRenderer()}finally{scene.close()}
              if(closed)throw Error('closed')
            }catch(e){release();throw e}
            lengths=pages.map((_,i)=>new DataView(program.buffer).getUint32(32+12*i,true))
            current=pages
          }
          // Page clocks map a slot to its exact held pose.
          const local={}
          for(const [i,s] of slots.entries()){
            const n=lengths[i]
            local['clock-'+i]=[s.slot,n]
          }
          return active.draw({phases:local},target)
        }finally{busy=false}
      },
      close(){closed=true;if(!busy)release()}
    }
  }
  return Object.freeze({renderer,inspect:resolve,get residentBytes(){return resident},
    nextChange(t,phases){return resolve(t,phases).next}
  })
}
