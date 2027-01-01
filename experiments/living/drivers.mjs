import {phasesAt,exportProfile,activeAt,phaseIndex} from './phases.mjs'

// Host defaults. New clocks can be driven by an explicit period or scrubbed
// independently. A portable scene carries no frame rate or default loop.
export const hostHz=12
const defaults=new Map([
  ['glasswater/boat',[[9,1],[0,1]]],
  ['glasswater/flight',[[3,1],[1,2]]],
  ['glasswater/glint',[[4,3],[0,1]]],
  ['last-ferry/crossing',[[8,1],[0,1]]],
  ['last-ferry/current',[[5,3],[0,1]]],
  ['last-ferry/wind',[[3,1],[0,1]]],
  ['last-reach/current',[[3,2],[0,1]]],
  ['last-reach/boat',[[3,1],[0,1]]],
  ['reed-light/sway',[[97,12],[0,1]]],
  ['reed-light/glow',[[163,12],[11,163]]],
  ['north-mole/turn',[[5,1],[0,1]]],
  ['north-mole/swell',[[4,3],[3,16]]]
])
export function driversFor(scene){
  return scene.clocks.map(c=>{
    const [seconds,offset]=scene.version===1?[[c.period,scene.hz],[c.offset,c.period]]:
      defaults.get(scene.id+'/'+c.id)??[[1,1],[0,1]]
    return {id:c.id,seconds:[...seconds],offset:[...offset]}
  })
}
export function profileFor(scene,drivers=driversFor(scene),hz=scene.hz??hostHz){
  if(drivers.length!==scene.clocks.length||scene.clocks.some(c=>!drivers.some(d=>d.id===c.id)))
    throw Error('Profile must drive every clock exactly once')
  return exportProfile(drivers,hz)
}
export function sample(scene,t,drivers=driversFor(scene),hz=scene.hz??hostHz){
  return phasesAt(drivers,t,hz)
}
export function activeEvents(scene,phases){
  return scene.events.filter(e=>{
    if(scene.version===2)return activeAt(phases[e.clock],e.start,e.end)
    return phaseIndex(phases[e.clock],scene.clocks.find(c=>c.id===e.clock).period)===e.tick
  }).map(e=>e.id)
}
// Journal events mark entry into a span, including a span crossing phase zero.
export function entriesAt(scene,t,drivers=driversFor(scene),hz=scene.hz??hostHz){
  const before=new Set(t>0?activeEvents(scene,sample(scene,typeof t==='bigint'?t-1n:t-1,drivers,hz)):[])
  return activeEvents(scene,sample(scene,t,drivers,hz)).filter(id=>!before.has(id)).map(id=>({id,tick:t}))
}
export function poseCount(layer){
  return layer.path?.length??layer.joints?.[0].path.length??layer.poses
}
// Exact next or previous authored pose boundary on one phase input.
export function adjacentPose(scene,phases,id,direction){
  if(![1,-1].includes(direction)||!Object.hasOwn(phases,id))throw Error('Unknown clock or direction')
  const [raw,d]=phases[id].map(BigInt)
  const n=((raw%d)+d)%d
  const boundaries=scene.layers.filter(l=>l.clock===id).map(l=>BigInt(poseCount(l)??scene.clocks.find(c=>c.id===id).period))
  if(!boundaries.length)throw Error('Clock has no poses')
  let best
  for(const size of boundaries){
    const j=direction===1?n*size/d+1n:(n*size+d-1n)/d-1n
    if(!best||BigInt(direction)*(j*best[1]-best[0]*size)<0n)best=[j,size]
  }
  return {...phases,[id]:[(best[0]+best[1])%best[1],best[1]]}
}
