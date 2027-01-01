import {sample} from '../../experiments/living/drivers.mjs'

// Host direction only. The source keeps independent phases. At Aava, leave
// the train out of sight for five seconds, then let its light arrive first.
function aava(scene) {
  return scene.id==='night-train' && scene.clocks.some(c=>c.id==='train')
}

export function performanceAt(scene,elapsedMs) {
  if(!Number.isFinite(elapsedMs)||elapsedMs<0) throw RangeError('Expected nonnegative elapsed milliseconds')
  const tick=Math.floor(elapsedMs*144/1000)
  const phases=Object.fromEntries(Object.entries(sample(scene,tick,undefined,144))
    .map(([id,fraction])=>[id,fraction.map(Number)]))
  if(aava(scene)) {
    const beat=Math.floor(tick/36)%32
    phases.train=[beat<20?0:Math.min(11,beat-15),12]
  }
  return phases
}

export function previewTiming(scene) {
  if(aava(scene)) return {frames:32,delay:250}
  if(scene.id==='last-reach') return {frames:24,delay:125}
  return {frames:8,delay:125}
}

// Keep the interactive iframe lightweight. Inspecting one still does not
// transfer the scene. The browser requests it only when Play is pressed.
export function canPlayInPreview(scene) {
  const area=scene.width*scene.height
  return scene.version===2&&area<=262144&&area*scene.layers.length<=4_194_304&&
    new TextEncoder().encode(JSON.stringify(scene)).byteLength<=524288
}
