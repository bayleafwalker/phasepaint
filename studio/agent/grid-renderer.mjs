import {renderValidated as draw} from '../../experiments/living/render.mjs'
import {maskCoverage} from '../../experiments/living/masks.mjs'
import {material,rgba} from '../../experiments/living/materials.mjs'
import {poseCount} from '../../experiments/living/drivers.mjs'
import {phaseIndex} from '../../experiments/living/phases.mjs'

// A reusable plane stores the topmost one-based layer ID per pixel, zero
// for untouched. Only Living v2's binary masks and opaque colours permit
// this exact source-over reduction. Never collapse across a moving layer.
export function gridPlan(scene, frames) {
  const {layers,width,height}=scene
  const area=width*height
  const runs=[]
  let work=0
  for (let i=0;i<layers.length;) {
    let end=i+1
    if (!layers[i].clock) while (end<layers.length && !layers[end].clock) end++
    const count=end-i
    if (count+frames<count*frames) {
      // Draw the static layers once; stamp their result once per cell.
      runs.push({start:i,end})
      work+=area*(count+frames)
    } else {
      for (let j=i;j<end;j++) runs.push({start:j,end:j+1})
      work+=area*count*frames
    }
    i=end
  }
  return {runs,work:work || area*frames}
}

function overlay(ids,plane) {
  for (let k=0;k<ids.length;k++) if (plane[k]) ids[k]=plane[k]
}

// Use Living's validated coverage operations. A pose is an integral
// translation of its entire crop, and validation rules out clipping.
// Keep ripple and joint sampling with the reference renderer.
// Retain just the latest pose. Each cached byte costs >=4 charged units
// (one static run or at least four dynamic cells), hence <=16 MB per batch.
export function gridRenderer(scene, plan, frames) {
  const area=scene.width*scene.height
  const runs=plan.runs.map(({start,end})=>({start,end}))
  const colors=new Uint32Array(Uint8Array.from([0,0,0,0,...scene.layers.flatMap(l=>rgba(l.color))]).buffer)
  function stamp(ids,index,phases,pose) {
    let layer=scene.layers[index]
    if (layer.kind==='ripple' || layer.kind==='articulated') {
      const bytes=draw(scene,phases,layer.id)
      for (let k=0;k<area;k++) if (bytes[4*k+3]) ids[k]=index+1
      return
    }
    if (layer.kind==='pose') {
      const [x,y,w,h]=layer.rect, [dx,dy]=layer.path[pose]
      layer={...layer,rect:[x+dx,y+dy,w,h]}
    }
    const mask=layer.coverage ? maskCoverage(scene,layer) : material(scene,layer)
    for (let k=0;k<area;k++) if (mask[k]) ids[k]=index+1
  }
  function owners(phases) {
    const ids=new Uint8Array(area)
    for (const run of runs) {
      const {start,end}=run
      const first=scene.layers[start]
      const pose=first.clock ? phaseIndex(phases[first.clock],poseCount(first)) : 0
      if (end===start+1 && frames<4) {
        stamp(ids,start,phases,pose)
        continue
      }
      if (run.pose!==pose) {
        run.plane ??= new Uint8Array(area)
        run.plane.fill(0)
        for (let j=start;j<end;j++) stamp(run.plane,j,phases,pose)
        run.pose=pose
      }
      overlay(ids,run.plane)
    }
    return ids
  }
  function composite(phases) {
    const ids=owners(phases)
    const pixels=new Uint32Array(area)
    for (let k=0;k<area;k++) pixels[k]=colors[ids[k]]
    return new Uint8ClampedArray(pixels.buffer)
  }
  return {owners,composite}
}
