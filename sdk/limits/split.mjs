// Re-express a validated unit-step plate as sparse scheduled inks. The
// underlying phase of the original clock includes its authored offset.
import {open} from '../core.mjs'
import {encodeTrack} from './schedule.mjs'

export async function splitPlate(bytes,life){
  if(!(bytes instanceof Uint8Array)||bytes.length%4||bytes.length>33554432)throw Error('LFB1 size')
  const snapshot=new Uint8Array(bytes)
  const w=new Uint32Array(snapshot.buffer)
  if(w[0]!==0x3142464c)throw Error('Expected uncompressed LFB1')
  const scene=await open(snapshot,{life})
  scene.close()
  const [,width,height,hz,clocks,layers,events,background]=w
  if(events||!layers)throw Error('Expected a painted plate without events')
  const groups=[],periods=[],inputs=[],groupFor=new Map()
  let at=8+clocks*3,size=0
  for(let i=0;i<layers;i++){
    const [ink,k,n]=w.subarray(at,at+3)
    const [period,step,offset]=k===64?[1,0,0]:w.subarray(8+3*k,11+3*k)
    if(step>1)throw Error('Expected a held or unit-step clock')
    const group=step?k:64
    if(!groupFor.has(group)){
      groupFor.set(group,periods.length)
      periods.push(step?period:0)
    }
    groups.push(groupFor.get(group))
    // At P poses and D samples, the first sample in pose j is ceil(jD/P).
    // Only keep reachable boundaries. Shift them by O before sorting.
    const keys=new Set([0])
    if(step)for(let j=0;j<n;j++){
      const start=Math.floor((j*period+n-1)/n)
      if(start<period)keys.add((start+period-offset)%period)
    }
    const poses=[]
    for(const t of [...keys].sort((a,b)=>a-b)){
      const j=Math.floor(((t+offset)%period)*n/period)
      const spans=w.subarray(w[at+3+j],w[at+4+j])
      size+=12+spans.byteLength
      if(size+32*layers>64*1024**2)throw Error('Aggregate track budget')
      poses.push([t,spans])
    }
    inputs.push(encodeTrack({width,height,hz,background,ink},poses))
    at=w[at+3+n]
  }
  return {groups,periods,inputs}
}
