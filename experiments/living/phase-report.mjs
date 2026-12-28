import {validate} from './validate.mjs'
import {enumerateBoundaryFrames,sampleLoop} from './phase-proof.mjs'
import {driversFor,hostHz,poseCount,activeEvents} from './drivers.mjs'
import {phaseIndex,phasesAt} from './phases.mjs'


// Index the finite cells once. For the rate-specific pass, look up each
// sample's cell instead of retaining a full movie or re-rendering every tick.
export function phaseReport(scene,drivers=driversFor(scene),hz=scene.hz??hostHz){
  validate(scene)
  const loop=sampleLoop(scene,drivers,hz)
  const area=scene.width*scene.height
  if(loop>1000000n||loop*BigInt(area)>64000000n)throw Error('Profile exceeds comparison budget')
  const {frames,combinations,boundaryCounts}=enumerateBoundaryFrames(scene)
  const tracks=scene.layers.filter(l=>l.clock).map(l=>[l.clock,
    poseCount(l)??scene.clocks.find(c=>c.id===l.clock).period])
  const key=p=>JSON.stringify([tracks.map(([clock,count])=>phaseIndex(p[clock],count)),activeEvents(scene,p)])
  const byCell=new Map()
  const variable=new Uint8Array(area)
  const first=new Uint32Array(frames[0].pixels.buffer)
  for(const f of frames){
    const pixels=new Uint32Array(f.pixels.buffer)
    byCell.set(key(f.phases),pixels)
    for(let i=0;i<area;i++)if(first[i]!==pixels[i])variable[i]=1
  }
  // The union of variable pixels can overstate any simultaneous change.
  // Compare every pair when the reduced problem fits the offline budget.
  const indices=[]
  variable.forEach((v,i)=>{if(v)indices.push(i)})
  let scrub=null
  if(indices.length*combinations*(combinations-1)/2<=160000000){
    const rows=frames.map(f=>{
      const rgba=new Uint32Array(f.pixels.buffer)
      return Uint32Array.from(indices,i=>rgba[i])
    })
    let peak=0,pair=[0,0]
    for(let i=1;i<rows.length;i++)for(let j=0;j<i;j++){
      let changed=0
      const a=rows[i],b=rows[j]
      for(let k=0;k<a.length;k++)if(a[k]!==b[k])changed++
      if(changed>peak){peak=changed;pair=[j,i]}
    }
    scrub={peak,phases:pair.map(i=>Object.fromEntries(
      Object.entries(frames[i].phases).map(([id,f])=>[id,f.map(Number)])))}
  }
  const at=t=>{
    const pixels=byCell.get(key(phasesAt(drivers,t,hz)))
    if(!pixels)throw Error('Sample outside boundary coverage')
    return pixels
  }
  let previous=at(loop-1n),peak=-1,witness=0
  for(let t=0;t<Number(loop);t++){
    const current=at(t)
    let changed=0
    for(let i=0;i<area;i++)if(previous[i]!==current[i])changed++
    if(changed>peak){peak=changed;witness=t}
    previous=current
  }
  return {boundaryCounts,combinations,variablePixels:indices.length,scrub,
    profile:{drivers,hz,samples:Number(loop),peak,witness}}
}
