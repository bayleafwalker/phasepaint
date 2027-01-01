import {isDeepStrictEqual} from 'node:util'
import sharp from 'sharp'
import {starter} from '../../experiments/applications/tasks/briefs.mjs'
import {owners} from '../../experiments/living/direction.mjs'
import {activeEvents, adjacentPose, poseCount, sample} from '../../experiments/living/drivers.mjs'
import {boundaryInputs} from '../../experiments/living/phase-proof.mjs'
import {prepare, renderValidated as draw} from '../../experiments/living/render.mjs'
import {validate as validateScene} from '../../experiments/living/validate.mjs'

// The watch brief with the starter's incorrect clock binding.
export function example() {
  const scene = structuredClone(starter)
  scene.layers[1].path = Array.from({length:8}, (_,i) => [i-i%2,0])
  return scene
}

export function validate(scene) {
  if (validateScene(scene).version !== 2) throw Error('Expected living v2 source')
  return scene
}

function limit(n, max, name) {
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw RangeError(name+' must be in 1..'+max)
  return n
}

function checkWork(scenes, frames) {
  const work = scenes.reduce((n,s) => n+s.width*s.height*Math.max(1,s.layers.length),0)
  limit(work*frames,64_000_000,'Layer pixel work')
}

function rectangle(scene, rect) {
  if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isSafeInteger))
    throw Error('Expected [x,y,width,height]')
  const [x,y,w,h] = rect
  if (x<0 || y<0 || w<1 || h<1 || x+w>scene.width || y+h>scene.height)
    throw Error('Rectangle outside painting')
  return rect
}

function layer(scene,id) {
  const entry = scene.layers.find(l => l.id===id)
  if (!entry) throw Error('Unknown layer '+id)
  return entry
}

const fields = ['color','clock','path','rect','coverage','seed','poses']
function editable(l) {
  return fields.filter(key => Object.hasOwn(l,key) || (key==='coverage' && l.kind==='pose'))
}

const zero = scene => Object.fromEntries(scene.clocks.map(({id}) => [id,[0,1]]))

export function inspect(scene, {phases, pixel}={}) {
  validate(scene)
  checkWork([scene],1)
  prepare(scene)
  phases ??= zero(scene)
  draw(scene,phases)
  const {id,width,height,clocks,events} = scene
  const layers = scene.layers.map(l => ({
    id:l.id, kind:l.kind, color:l.color, rect:l.rect, clock:l.clock, poses:poseCount(l),
    editable:editable(l),
    next:l.clock && adjacentPose(scene,phases,l.clock,1)[l.clock].map(Number)
  }))
  const result = {id,width,height,clocks,layers,phases,events,activeEvents:activeEvents(scene,phases)}
  if (pixel!==undefined) {
    if (!Array.isArray(pixel) || pixel.length!==2) throw Error('Expected pixel [x,y]')
    result.owners = owners(scene,phases,...pixel)
    result.visible = result.owners[0]?.id ?? null
  }
  return structuredClone(result)
}

// Union the axes before forming their product. Unioning whole frames misses
// combinations when the same layer changes drivers between revisions.
function grid(scenes) {
  const base = validate(scenes[0])
  const axes = new Map(base.clocks.map(c => [c.id,new Map()]))
  for (const scene of scenes) {
    validate(scene)
    if (scene.width!==base.width || scene.height!==base.height ||
        scene.clocks.length!==axes.size || scene.clocks.some(c => !axes.has(c.id)))
      throw Error('Comparisons need matching dimensions and clock names')
    for (const phases of boundaryInputs(scene,4096)) {
      for (const [id,[n,d]] of Object.entries(phases)) {
        let a=n,b=d
        while (b) [a,b]=[b,a%b]
        axes.get(id).set(String(n/a)+'/'+String(d/a),[Number(n),Number(d)])
      }
    }
  }
  let frames=[{}]
  for (const [id,axis] of axes) {
    limit(frames.length*axis.size,4096,'Joint phase cells')
    frames = frames.flatMap(p => Array.from(axis.values(),value => ({...p,[id]:value})))
  }
  checkWork(scenes,frames.length)
  scenes.forEach(prepare)
  return frames
}

export function edit(scene, operations, protect=[]) {
  const next = structuredClone(validate(scene))
  if (!Array.isArray(operations) || !operations.length || !Array.isArray(protect))
    throw Error('Expected operations and protections')
  limit(operations.length,64,'Operations')
  if (protect.length>64) throw Error('Too many protections')
  const regions=[]
  for (const item of protect) {
    if (typeof item==='string') layer(scene,item)
    else regions.push(rectangle(scene,item))
  }
  for (const change of operations) {
    const {op,id,field,value}=change
    const l=layer(next,id)
    if (protect.includes(id)) throw Error('Protected layer '+id)
    if (op!=='set' || !editable(l).includes(field) || Object.keys(change).sort().join()!=='field,id,op,value')
      throw Error('Expected set on an editable layer field')
    l[field]=structuredClone(value)
  }
  validate(next)
  // Layer locks preserve intrinsic paint, even if another layer covers it.
  // Rectangle locks preserve composited pixels across every independent cell.
  if (regions.length) {
    const cells=grid([scene,next])
    limit(cells.length*regions.reduce((sum,[,,w,h]) => sum+w*h,0),64_000_000,'Protected pixels')
    for (const p of cells) {
      const a=Buffer.from(draw(scene,p).buffer), b=Buffer.from(draw(next,p).buffer)
      for (const [x,y,w,h] of regions) for (let j=y;j<y+h;j++) {
        const i=4*(j*scene.width+x)
        if (!a.subarray(i,i+w*4).equals(b.subarray(i,i+w*4)))
          throw Error('Protected pixels changed at '+JSON.stringify(p))
      }
    }
  }
  return next
}

// Living v2 coverage is binary. Zero is unpainted, layers are one-based.
function ownership(scene,phases) {
  const ids=new Uint8Array(scene.width*scene.height)
  scene.layers.forEach(({id},index) => {
    const rgba=draw(scene,phases,id)
    for (let i=0;i<ids.length;i++) if (rgba[4*i+3]) ids[i]=index+1
  })
  return ids
}

function palette(scene) {
  return scene.layers.map(({id},i) => ({
    id,color:'#'+(((i+1)*0x9e3779)&0xffffff).toString(16).padStart(6,'0')
  }))
}

function ownershipMap(scene,phases) {
  const colors=palette(scene).map(({color}) => Buffer.from(color.slice(1)+'ff','hex'))
  const pixels=Buffer.alloc(scene.width*scene.height*4)
  ownership(scene,phases).forEach((id,i) => { if (id) pixels.set(colors[id-1],4*i) })
  return pixels
}

function occlusions(scene,phases,target,frame,stats) {
  const ids=ownership(scene,phases)
  let hidden=false
  for (let i=0;i<ids.length;i++) {
    if (!frame[i*4+3]) continue
    const front=scene.layers[ids[i]-1].id
    if (front===target) stats.visiblePixels++
    else {
      hidden=true
      stats.hiddenPixels++
      stats.occluders[front]=(stats.occluders[front] ?? 0)+1
    }
  }
  if (hidden) {
    stats.occludedFrames++
    stats.firstOcclusion ??= phases
  }
}

function changedBounds(before,after,width,prior) {
  const a=new Uint32Array(before.buffer), b=new Uint32Array(after.buffer)
  let left=Infinity,top=Infinity,right=-1,bottom=-1
  if (prior) {
    left=prior[0]; top=prior[1]
    right=left+prior[2]-1; bottom=top+prior[3]-1
  }
  for (let i=0;i<a.length;i++) if (a[i]!==b[i]) {
    const x=i%width, y=Math.floor(i/width)
    left=Math.min(left,x); top=Math.min(top,y)
    right=Math.max(right,x); bottom=Math.max(bottom,y)
  }
  return [left,top,right-left+1,bottom-top+1]
}

function split(groups,labels) {
  return groups.flatMap(group => [...Map.groupBy(group,i => labels[i]).values()])
}

// Greedily minimise pairs still indistinguishable after the next observation.
// Keep equivalence labels only, so retained evidence is independent of canvas size.
export function review(scene,{candidates=[],target=null,budget=4}={}) {
  limit(budget,16,'Observation budget')
  if (!Array.isArray(candidates) || candidates.length>15) throw Error('Expected up to 15 alternatives')
  const scenes=[scene,...candidates]
  const cells=grid(scenes)
  const layers=new Map(scene.layers.map(l => [l.id,l]))
  const comparisons=candidates.map((candidate,i) => {
    const other=new Map(candidate.layers.map(l => [l.id,l]))
    const ids=new Set([...layers.keys(),...other.keys()])
    const changedLayers=[...ids].filter(id => !isDeepStrictEqual(layers.get(id),other.get(id)) ||
      scene.layers.indexOf(layers.get(id))!==candidate.layers.indexOf(other.get(id)))
    return {candidate:i+1,changedFrames:0,firstMismatch:null,bounds:null,changedLayers}
  })
  const coverage=target===null ? undefined : {
    visiblePixels:0,hiddenPixels:0,occludedFrames:0,firstOcclusion:null,occluders:Object.create(null)
  }
  const evidence=cells.map(phases => {
    const unique=[]
    const labels=scenes.map((s,i) => {
      const frame=Buffer.from(draw(s,phases,target).buffer)
      if (coverage && !i) occlusions(scene,phases,target,frame,coverage)
      const match=unique.findIndex(other => other.equals(frame))
      if (i && match!==0) {
        const diff=comparisons[i-1]
        diff.bounds=changedBounds(unique[0],frame,scene.width,diff.bounds)
        diff.changedFrames++
        diff.firstMismatch ??= phases
      }
      return match<0 ? unique.push(frame)-1 : match
    })
    return {phases,labels}
  })
  let groups=[scenes.map((_,i) => i)]
  const observations=[]
  const pairs = parts => parts.reduce((n,g) => n+g.length*(g.length-1)/2,0)
  while (observations.length<budget && groups.length<scenes.length) {
    let best, remaining=pairs(groups)
    for (const {phases,labels} of evidence) {
      const parts=split(groups,labels)
      const score=pairs(parts)
      if (score<remaining) {
        best={phases,groups:parts}
        remaining=score
        if (!score) break
      }
    }
    if (!best) break
    observations.push(best)
    groups=best.groups
  }
  return {frames:cells.length,target,coverage,comparisons,observations,groups}
}

// Orange intensity counts cells whose RGBA differs from the reference.
// For motion the reference is the zero phase, for edits it is the old frame.
function difference(scene,before,phases,target) {
  const cells=grid(before ? [scene,before] : [scene])
  const inputs=phases ? [phases] : cells
  const hits=new Uint16Array(scene.width*scene.height)
  const origin=before ? null : new Uint32Array(draw(scene,zero(scene),target).buffer)
  for (const p of inputs) {
    const a=origin ?? new Uint32Array(draw(before,p,target).buffer)
    const b=new Uint32Array(draw(scene,p,target).buffer)
    for (let i=0;i<hits.length;i++) if (a[i]!==b[i]) hits[i]++
  }
  const pixels=Buffer.alloc(hits.length*4)
  hits.forEach((v,i) => {
    const t=v/inputs.length
    pixels.set(v ? [130+125*t,55+160*t,60,255] : [13,29,44,255],i*4)
  })
  return pixels
}

export async function render(scene,{mode='frame',phases,before,crop,scale=1,target=null}={}) {
  validate(scene)
  limit(scale,64,'Scale')
  const [x,y,w,h]=rectangle(scene,crop ?? [0,0,scene.width,scene.height])
  const loop=mode==='loop', sheet=mode==='sheet'
  const frames=sheet || loop ? 8 : 1
  const width=w*scale*(sheet ? frames : 1), height=h*scale
  limit(w*h*frames*scale*scale,8_000_000,'Output pixels')
  limit(width,16384,'Output width')
  limit(height,16384,'Output height')
  checkWork([scene],frames)
  if (mode==='diff' && !before) throw Error('Diff requires before source')
  if (!['frame','loop','sheet','diff','heatmap','ownership'].includes(mode)) throw Error('Unknown render mode')
  prepare(scene)
  const strips=[]
  for (let i=0;i<frames;i++) {
    const raw=mode==='ownership' ? ownershipMap(scene,phases ?? zero(scene))
      : mode==='diff' || mode==='heatmap'
      ? difference(scene,mode==='diff' ? before : null,phases,target)
      : draw(scene,frames===1 ? phases ?? zero(scene) : sample(scene,i,undefined,8),target)
    const image=sharp(raw,{raw:{width:scene.width,height:scene.height,channels:4}})
      .extract({left:x,top:y,width:w,height:h})
      .resize(w*scale,h*scale,{kernel:'nearest'})
    strips.push(await image.raw().toBuffer())
  }
  let image
  if (sheet) {
    image=sharp({create:{width,height,channels:4,background:'#00000000'}})
      .composite(strips.map((input,i) => ({
        input,raw:{width:w*scale,height,channels:4},left:i*w*scale,top:0
      }))).png()
  } else if (loop) {
    image=sharp(Buffer.concat(strips),{raw:{width,height:height*frames,channels:4,pageHeight:height}})
      .webp({lossless:true,loop:0,delay:Array(frames).fill(125)})
  } else {
    image=sharp(strips[0],{raw:{width,height,channels:4}}).png()
  }
  const data=(await image.toBuffer()).toString('base64')
  return {mimeType:loop ? 'image/webp' : 'image/png',data,width,height,legend:mode==='ownership' ? palette(scene) : undefined}
}
