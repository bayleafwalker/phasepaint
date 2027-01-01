import {prepare} from '../../experiments/living/render.mjs'
import {director} from '../../experiments/living/direction.mjs'
import {activeEvents} from '../../experiments/living/drivers.mjs'
import {gridPlan,gridRenderer} from './grid-renderer.mjs'
import {canPlayInPreview,performanceAt} from './performance.mjs'
import {clockSteps,compareTurns} from './clocks.mjs'

// The standalone Player and the preview share a performance and an exact
// phase director. Only the visible sample is needed here. Manual holds keep
// the author's fraction, even when it lies strictly inside a pose.
export function performanceReader(source,{width,height,clocks}) {
  if(!canPlayInPreview(source)||source.width!==width||source.height!==height||
     source.clocks.length!==clocks.length||source.clocks.some(({id},i)=>id!==clocks[i]))
    throw Error('This painting cannot play in the preview. Use Step or export the player.')
  const scene=prepare(source)
  const reader=gridRenderer(scene,gridPlan(scene,4),4)
  const controls=director()
  const axes=clockSteps(scene)
  const baseAt=ms=>Object.fromEntries(Object.entries(performanceAt(scene,Math.floor(ms)))
    .map(([id,f])=>[id,f.map(BigInt)]))
  let elapsed=0,base=baseAt(0),phases,previous

  function start(at,held) {
    controls.reset()
    previous=undefined
    phases=at
    for (const id of clocks) controls.set(id,at[id].map(BigInt),base,held.has(id))
  }
  function sample(delta,held) {
    if(!Number.isFinite(delta)||delta<0) throw Error('Invalid playback interval')
    for (const id of clocks) {
      if((controls.mode(id)==='Pinned')!==held.has(id))
        controls.set(id,phases[id].map(BigInt),base,held.has(id))
    }
    const next=baseAt(elapsed+delta)
    const directed=controls.at(next)
    const turns=Object.fromEntries(clocks.map(id=>{
      if(held.has(id)) return [id,phases[id]]
      const pair=directed[id].map(Number)
      if(!pair.every(Number.isSafeInteger))
        throw Error('Hold '+id+' or enter a smaller denominator to keep the shared phase exact.')
      return [id,pair]
    }))
    const stops=clocks.map(id=>axes[id].findLastIndex(stop=>compareTurns(stop,directed[id])<=0))
    const changed=!previous||stops.some((stop,i)=>stop!==previous[i])
    const rgba=changed?reader.composite(turns):undefined
    const events=activeEvents(scene,turns)
    previous=stops
    phases=turns
    base=next
    elapsed+=delta
    return {phases,rgba,events}
  }
  return {start,sample}
}
