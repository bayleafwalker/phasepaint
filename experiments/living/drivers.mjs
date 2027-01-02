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
// Speeds chosen in this session, by painting id. They replace the defaults.
const chosen=new Map()
const whole=(n,low,high)=>Number.isSafeInteger(n)&&n>=low&&n<=high
/** Order and check loop lengths for a version 2 scene. Returns a private copy. */
export function checkDrivers(scene,drivers){
  if(scene.version!==2)throw Error('Only version 2 scenes have clock speeds.')
  if(!Array.isArray(drivers)||drivers.length!==scene.clocks.length)throw Error('Every clock needs one loop length.')
  return scene.clocks.map(({id})=>{
    const {seconds,offset}=drivers.find(d=>d?.id===id)??{}
    if(!Array.isArray(seconds)||seconds.length!==2||!seconds.every(n=>whole(n,1,1e9)))
      throw Error('Clock '+id+' needs a loop length above zero.')
    if(!Array.isArray(offset)||offset.length!==2||!whole(offset[1],1,1e9)||!whole(offset[0],0,offset[1]-1))
      throw Error('Clock '+id+' must start at zero or later and below one full loop.')
    return {id,seconds:[...seconds],offset:[...offset]}
  })
}
/** Drive a painting at these speeds until told otherwise. null restores its own. */
export function chooseDrivers(scene,drivers){
  const next=drivers&&checkDrivers(scene,drivers)
  if(!next||JSON.stringify(next)===JSON.stringify(defaultDrivers(scene)))chosen.delete(scene.id)
  else chosen.set(scene.id,next)
}
export function hasOwnSpeeds(scene){
  const own=scene.version===2&&chosen.get(scene.id)
  return !!own&&own.length===scene.clocks.length&&own.every((d,i)=>d.id===scene.clocks[i].id)
}
/** Read 8, 1.25 or 4/3 as an exact fraction. */
export function readFraction(text){
  const t=text.trim()
  let n,d
  if(/^\d{1,6}\/\d{1,6}$/.test(t))[n,d]=t.split('/').map(Number)
  else if(/^(\d{1,5}(\.\d{1,4})?|\.\d{1,4})$/.test(t)){
    d=10**(t.split('.')[1]?.length??0)
    n=Math.round(Number(t)*d)
  }
  if(!d)throw Error('Use a number such as 8, 1.25 or 4/3.')
  let a=n,b=d
  while(b)[a,b]=[b,a%b]
  return [n/a,d/a]
}
export function driversFor(scene){
  return hasOwnSpeeds(scene)?checkDrivers(scene,chosen.get(scene.id)):defaultDrivers(scene)
}
function defaultDrivers(scene){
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
