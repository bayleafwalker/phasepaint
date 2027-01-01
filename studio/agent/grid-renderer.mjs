import {renderValidated as draw} from '../../experiments/living/render.mjs'
import {decodeCoverage,maskCoverage} from '../../experiments/living/masks.mjs'
import {material,rgba} from '../../experiments/living/materials.mjs'
import {poseCount} from '../../experiments/living/drivers.mjs'
import {phaseIndex} from '../../experiments/living/phases.mjs'

// The reference renderer checks every clock, including ones used only by
// events. A cached static plane must never short-circuit these checks.
export function checkTurns(scene,phases) {
  if (!phases || typeof phases!=='object' || Array.isArray(phases)) throw Error('Expected named phases')
  if (Object.keys(phases).length!==scene.clocks.length) throw Error('Phase count mismatch')
  for (const {id} of scene.clocks) {
    if (!Object.hasOwn(phases,id)) throw Error('Missing phase '+id)
    phaseIndex(phases[id],1)
  }
}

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
  // A pose is an integral translation of one crop. For a sequence, decode
  // once and touch just that rectangle per pose. Charge one full output
  // plane per cell as well. Choose this path only if it saves actual work.
  let saved=0
  if (frames>=4) for (const layer of layers) if (layer.kind==='pose')
    saved+=area-layer.rect[2]*layer.rect[3]
  const cropped=saved>area
  if (cropped) work-=(saved-area)*frames
  return {runs,cropped,work:work || area*frames}
}

// Validation proves that every translated rectangle is inside the canvas.
// A transparent source pixel leaves the earlier layer's identity intact.
function stampPose(ids,stride,run,layer,pose) {
  const [x,y,w,h]=layer.rect, [dx,dy]=layer.path[pose]
  if (layer.coverage) run.mask ??= decodeCoverage(layer.coverage,w,h)
  let dst=(y+dy)*stride+x+dx
  const owner=run.start+1
  for (let j=0;j<h;j++,dst+=stride) {
    if (!run.mask) ids.fill(owner,dst,dst+w)
    else for (let i=0;i<w;i++) if (run.mask[j*w+i]) ids[dst+i]=owner
  }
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
    checkTurns(scene,phases)
    const ids=new Uint8Array(area)
    for (const run of runs) {
      const {start,end}=run
      const first=scene.layers[start]
      const pose=first.clock ? phaseIndex(phases[first.clock],poseCount(first)) : 0
      if (plan.cropped && first.kind==='pose') {
        stampPose(ids,scene.width,run,first,pose)
        continue
      }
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
