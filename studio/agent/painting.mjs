import {isDeepStrictEqual} from 'node:util'
import sharp from 'sharp'
import {starter} from '../../experiments/applications/tasks/briefs.mjs'
import {gridPlan,gridRenderer,checkTurns} from './grid-renderer.mjs'
import {clockSteps,compareTurns} from './clocks.mjs'
import {pixelCrop} from './focus.mjs'
import {articulatedSources} from '../../experiments/living/articulated.mjs'
import {ownerStacks} from '../../experiments/living/direction.mjs'
import {activeEvents, adjacentPose, poseCount} from '../../experiments/living/drivers.mjs'
import {performanceAt,previewTiming} from './performance.mjs'
import {prepare,renderValidated as draw,MAX_MASK_BYTES} from '../../experiments/living/render.mjs'
import {paintingBakeWork,MAX_BAKE_PIXELS} from '../../experiments/living/lifeblood/painting.mjs'
import {validate as validateScene} from '../../experiments/living/validate.mjs'

export const MAX_GRID_WORK=64_000_000
export const MAX_CELLS=4096

// The watch brief with the starter's incorrect clock binding.
export function example() {
  const scene = structuredClone(starter)
  scene.layers[1].path = Array.from({length:8}, (_,i) => [i-i%2,0])
  return scene
}

export function validate(scene) {
  if (validateScene(scene).version !== 2) throw Error('Expected living v2 source')
  // These tools draw whole canvases. Larger ones are for players, which draw views.
  if (scene.width*scene.height>4194304) throw RangeError('canvas may contain at most 4194304 pixels')
  return scene
}

function limit(n, max, name) {
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw RangeError(name+' must be in 1..'+max)
  return n
}

export function checkWork(scenes,frames) {
  return checkBatch(scenes,frames)
}

// Raw callers visit full canvases. Only a reader executing the grid plan
// may charge its cached runs and translated crops at the reduced rate.
function charge(scene,frames,plan) {
  let work=plan?.work ?? scene.width*scene.height*Math.max(1,scene.layers.length)*frames
  // Keep the full overlap cost even for articulated poses held across cells.
  for (const layer of scene.layers) if (layer.kind==='articulated')
    work+=frames*layer.parts.reduce((n,{rect})=>n+rect[2]*rect[3],0)
  return work
}

// Pure estimate for one validated, lowered Living scene. A comparison sums
// the cost of each input on its common grid, then checks the aggregate.
export function gridWork(scene,frames) {
  if (!Number.isSafeInteger(frames) || frames<1) throw Error('Expected a positive frame count')
  const work=charge(scene,frames,gridPlan(scene,frames))
  if (!Number.isSafeInteger(work)) throw RangeError('Layer pixel work overflow')
  return work
}

function checkBatch(scenes,frames,plans) {
  const work=scenes.reduce((n,scene,i)=>n+charge(scene,frames,plans?.[i]),0)
  if (!Number.isSafeInteger(work) || work<1 || work>MAX_GRID_WORK)
    throw RangeError('Layer pixel work estimate '+work+' for '+frames+' frames, limit '+MAX_GRID_WORK+
      '. Reduce the number of alternatives, canvas size or phase boundaries.')
  return work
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

function sources(layer,pose,[x,y]) {
  if (layer.kind==='articulated') return articulatedSources(layer,pose,x,y)
  const [dx,dy]=layer.kind==='pose' ? layer.path[pose] : [0,0]
  const pixel=[x-dx,y-dy]
  const local=[pixel[0]-layer.rect[0],pixel[1]-layer.rect[1]]
  return [layer.coverage ? {pixel,local,coveragePixel:local} : {pixel,local}]
}

function firstChange(width,[x,y,w,h],before,after) {
  const a=new Uint32Array(before.buffer), b=new Uint32Array(after.buffer)
  for (let row=y;row<y+h;row++) for (let col=x;col<x+w;col++) {
    const i=row*width+col
    if (a[i]!==b[i]) return {
      pixel:[col,row],
      before:Array.from(before.subarray(4*i,4*i+4)),
      after:Array.from(after.subarray(4*i,4*i+4))
    }
  }
  return null
}

// Each axis runs at most once around its circle with every other clock
// frozen. Repeated poses, event-only edges and occluded motion can all
// preserve the same composite. Only an RGBA difference ends the search.
function nextVisible(scene,phases,base,region,clock) {
  rectangle(scene,region)
  const steps=clockSteps(scene)
  if (clock!==undefined && (typeof clock!=='string' || !Object.hasOwn(steps,clock)))
    throw Error('Unknown clock')
  let frames=1
  const clocks={}
  for (const id of clock===undefined ? Object.keys(steps) : [clock]) {
    const [n,d]=phases[id].map(BigInt)
    const start=[((n%d)+d)%d,d]
    const axis=steps[id]
    const pivot=axis.findIndex(p => compareTurns(p,start)>0)
    const entry=clocks[id]={checked:0,change:null}
    for (let j=0;j<axis.length;j++) {
      const turn=axis[((pivot<0 ? 0 : pivot)+j)%axis.length]
      const order=compareTurns(turn,start)
      if (!order) continue
      checkWork([scene],++frames)
      const next={...phases,[id]:turn}
      const change=firstChange(scene.width,region,base,draw(scene,next))
      entry.checked++
      if (change) {
        entry.change={phases:next,wrapped:order<0,...change}
        break
      }
    }
  }
  return {region,clocks}
}

export function inspect(scene, {phases, pixel, pixels, nextChange=false, region, clock}={}) {
  validate(scene)
  checkWork([scene],1)
  prepare(scene)
  phases ??= zero(scene)
  const base=draw(scene,phases)
  const {id,width,height,clocks,events} = scene
  const layers = scene.layers.map(l => ({
    id:l.id, kind:l.kind, color:l.color, rect:l.rect, clock:l.clock, poses:poseCount(l),
    editable:editable(l),
    next:l.clock && adjacentPose(scene,phases,l.clock,1)[l.clock].map(Number)
  }))
  const dependencies=Object.fromEntries(clocks.map(({id}) => [id,{
    layers:layers.filter(l => l.clock===id).map(l => l.id),
    events:events.filter(e => e.clock===id).map(e => e.id)
  }]))
  const result = {id,width,height,clocks,layers,phases,events,dependencies,activeEvents:activeEvents(scene,phases)}
  if (pixel!==undefined && pixels!==undefined) throw Error('Choose pixel or pixels')
  if (pixel!==undefined || pixels!==undefined) {
    const points=pixels??[pixel]
    const samples=ownerStacks(scene,phases,points).map((stack,i)=>({
      pixel:points[i],visible:stack[0]?.id??null,
      owners:stack.map(owner=>({...owner,sources:sources(layer(scene,owner.id),owner.pose,points[i])}))
    }))
    if(pixels) result.samples=samples
    else Object.assign(result,{visible:samples[0].visible,owners:samples[0].owners})
  }
  if (nextChange) {
    region ??= pixel ? [...pixel,1,1] : [0,0,width,height]
    result.nextChange=nextVisible(scene,phases,base,region,clock)
  }
  return structuredClone(result)
}

// Union the axes before forming their product. Unioning whole frames misses
// combinations when the same layer changes drivers between revisions.
function jointAxes(scenes,witness) {
  const base = validate(scenes[0])
  const axes = new Map(base.clocks.map(c => [c.id,[]]))
  for (const scene of scenes) {
    validate(scene)
    if (scene.width!==base.width || scene.height!==base.height ||
        scene.clocks.length!==axes.size || scene.clocks.some(c => !axes.has(c.id)))
      throw Error('Comparisons need matching dimensions and clock names')
    if(!witness) for(const [id,steps] of Object.entries(clockSteps(scene))) axes.get(id).push(...steps)
  }
  if (!witness) for(const [id,axis] of axes) {
    axis.sort(compareTurns)
    axes.set(id,axis.filter((p,i)=>!i||compareTurns(p,axis[i-1])!==0))
  }
  return axes
}

function grid(scenes,witness,coverageTarget,extra=0) {
  const axes=jointAxes(scenes,witness)
  let frames=witness ? [witness] : [{}]
  if (!witness) for(const [id,turns] of axes) {
    limit(frames.length*turns.length,MAX_CELLS,'Joint phase cells (boundary product)')
    frames=frames.flatMap(p=>turns.map(value=>({...p,[id]:value})))
  }
  return {cells:frames,readers:batchReaders(scenes,frames.length+extra,coverageTarget)}
}

function batchPlans(scenes,frames,coverageTarget) {
  const base=scenes[0]
  const plans=scenes.map(scene=>gridPlan(scene,frames))
  // A coverage report needs both the isolated target and the owner map.
  // Charge the extra baseline draw, including all of its articulated parts.
  const target=base.layers.find(l=>l.id===coverageTarget)
  if (target) {
    const parts=target.parts?.reduce((n,p)=>n+p.rect[2]*p.rect[3],0) ?? 0
    plans[0].work+=frames*(base.width*base.height+parts)
  }
  return plans
}

// Count exact unioned boundaries without allocating the Cartesian product.
// Bake cost is separate. Its span count is known only after compilation.
export function estimate(scenes,target) {
  const axes=Object.fromEntries([...jointAxes(scenes)].map(([id,turns])=>[id,turns.length]))
  const count=Object.values(axes).reduce((n,size)=>n*BigInt(size),1n)
  const cells=count<=Number.MAX_SAFE_INTEGER?Number(count):String(count)
  const plans=count<=MAX_CELLS?batchPlans(scenes,cells,target):null
  const inputs=scenes.map((scene,i)=>({
    id:scene.id,layerPixels:plans?charge(scene,cells,plans[i]):null,
    maskBytes:scene.width*scene.height*scene.layers.length,
    bakePixels:paintingBakeWork(scene)
  }))
  const layerPixels=plans?inputs.reduce((n,item)=>n+item.layerPixels,0):null
  const over=[]
  if(!plans) over.push('cells')
  if(layerPixels>MAX_GRID_WORK) over.push('layerPixels')
  if(inputs.some(item=>item.maskBytes>MAX_MASK_BYTES)) over.push('maskBytes')
  return {axes,cells,layerPixels,inputs,withinGridBudget:!over.length,over,
    limits:{cells:MAX_CELLS,layerPixels:MAX_GRID_WORK,maskBytes:MAX_MASK_BYTES,bakePixels:MAX_BAKE_PIXELS}}
}

export function batchReaders(scenes,frames,coverageTarget) {
  const plans=batchPlans(scenes,frames,coverageTarget)
  checkBatch(scenes,frames,plans)
  return scenes.map((scene,i)=>{
    checkWork([scene],1)
    prepare(scene)
    const plan=plans[i]
    if (!plan.cropped && plan.runs.length===scene.layers.length)
      return {composite:p=>draw(scene,p),owners:p=>ownership(scene,p)}
    // Retain the single-frame mask ceiling even on the cached path.
    if (scene.width*scene.height*scene.layers.length>MAX_MASK_BYTES)
      throw RangeError('render exceeds the 16 MiB coverage-mask budget')
    return gridRenderer(scene,plan,frames)
  })
}

// Apply to a private draft. The caller validates the whole batch and checks
// protections once all mutually dependent changes have been applied.
export function setField(scene,change) {
  const {op,id,field,value}=change
  const l=layer(scene,id)
  if (op!=='set' || !editable(l).includes(field) || Object.keys(change).sort().join()!=='field,id,op,value')
    throw Error('Expected set on an editable layer field')
  l[field]=structuredClone(value)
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
    else regions.push(item)
  }
  for (const change of operations) {
    if (protect.includes(change.id)) throw Error('Protected layer '+change.id)
    setField(next,change)
  }
  validate(next)
  // Layer locks preserve intrinsic paint, even if another layer covers it.
  // Rectangle locks preserve composited pixels across every independent cell.
  verifyRegions(scene,next,regions)
  return next
}

export function verifyRegions(before,after,regions=[]) {
  if (!Array.isArray(regions) || regions.length>64) throw Error('Expected up to 64 protected regions')
  if (!regions.length) return
  for (const rect of regions) rectangle(before,rect)
  const {cells,readers}=grid([before,after])
  limit(cells.length*regions.reduce((sum,[,,w,h]) => sum+w*h,0),64_000_000,'Protected pixels')
  for (const p of cells) {
    const a=Buffer.from(readers[0].composite(p).buffer), b=Buffer.from(readers[1].composite(p).buffer)
    for (const [x,y,w,h] of regions) for (let j=y;j<y+h;j++) {
      const i=4*(j*before.width+x)
      if (!a.subarray(i,i+w*4).equals(b.subarray(i,i+w*4)))
        throw Error('Protected pixels changed at '+JSON.stringify(p))
    }
  }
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

function coverageCounts() {
  return {visiblePixels:0,hiddenPixels:0,occludedFrames:0,firstOcclusion:null,occluders:Object.create(null)}
}

function occlusions(scene,phases,target,frame,stats,ids,tracker) {
  let visible=0,hidden=0,first
  const covered=tracker&&new Map()
  for (let i=0;i<ids.length;i++) {
    if (!frame[i*4+3]) continue
    const front=scene.layers[ids[i]-1].id
    if (front===target) {
      first??=i
      if(tracker?.seen) tracker.seen[i] ||= tracker.cell
      visible++
    }
    else {
      hidden++
      stats.occluders[front]=(stats.occluders[front] ?? 0)+1
      if(covered) {
        if(!covered.has(front)) covered.set(front,{first:i,count:0})
        covered.get(front).count++
      }
    }
  }
  stats.visiblePixels+=visible
  stats.hiddenPixels+=hidden
  if (hidden) {
    stats.occludedFrames++
    stats.firstOcclusion ??= phases
  }
  tracker?.observe(phases,visible,first,covered)
}

// Inspect the selected revision, even when it is a proposal. A change
// comparison measures coverage in its baseline instead. Charge both the
// exhaustive pass and the small set of repeated views before expanding ink.
export function survey(scene,target,{budget=3,dormant=false}={},capture) {
  limit(budget,4,'Visibility budget')
  if(!dormant&&!scene.layers.some(l=>l.id===target)) throw Error('Unknown target '+target)
  const {cells,readers:[reader]}=grid([scene],undefined,target,dormant?0:budget)
  const report={target,frames:cells.length,dormant,visibleFrames:0,fullyCoveredFrames:0,
    emptyFrames:0,...coverageCounts(),clearest:null,blockers:[]}
  const blockers=new Map()
  function sample(phases,index,pixels) {
    return {phases,pixel:[index%scene.width,Math.floor(index/scene.width)],pixels}
  }
  function observe(phases,visible,first,covered) {
    if(visible) {
      report.visibleFrames++
      if(visible>(report.clearest?.pixels??0)) report.clearest=sample(phases,first,visible)
    } else if(covered.size) report.fullyCoveredFrames++
    else report.emptyFrames++
    for(const [id,hit] of covered) {
      if(!blockers.has(id)) blockers.set(id,{id,frames:0,pixels:0,peak:null})
      const b=blockers.get(id)
      b.frames++
      b.pixels+=hit.count
      if(hit.count>(b.peak?.pixels??0)) b.peak=sample(phases,hit.first,hit.count)
    }
  }
  // Store the first visible cell at each pixel. This costs two bytes per
  // pixel only when at least two layers share the 16 MiB mask budget. Cell
  // indices are 1..4096. No frames or complete stacks need to be retained.
  const seen=!dormant&&cells.length>1&&scene.layers.length>1?new Uint16Array(scene.width*scene.height):null
  if(dormant) report.emptyFrames=report.frames
  else for(const [index,phases] of cells.entries())
    occlusions(scene,phases,target,comparisonFrame(scene,phases,target),report,reader.owners(phases),
      {observe,seen,cell:index+1})
  // Totals identify persistent blockers. For the pictures prefer the
  // strongest peak with a same-pixel reveal, changing as few axes as we
  // can among these recorded pairs. Keep all other clocks explicit.
  report.blockers=[...blockers.values()].sort((a,b)=>b.pixels-a.pixels)
  for(const b of report.blockers) {
    const {pixel}=b.peak
    const index=seen?.[pixel[1]*scene.width+pixel[0]]
    if(index) {
      const phases=cells[index-1]
      const changedClocks=scene.clocks.map(c=>c.id).filter(id=>compareTurns(b.peak.phases[id],phases[id])!==0)
      b.reveal={phases,pixel,changedClocks}
    }
  }
  const changes=b=>b.reveal?.changedClocks.length??Infinity
  const ranked=report.blockers.slice().sort((a,b)=>changes(a)-changes(b)||b.peak.pixels-a.peak.pixels)
  const moments=ranked.map(b=>({owner:b.id,...b.peak}))
  const visible=ranked[0]?.reveal??report.clearest
  if(visible) moments.splice(1,0,{owner:target,...visible})
  // Several coloured strips of the same carriage can obscure adjacent
  // pixels in one turn. That crop already shows all their overlaps.
  const selected=[]
  for(const moment of moments) {
    const [x,y]=moment.pixel
    if(selected.some(other=>{
      if(other.phases!==moment.phases) return false
      const {crop:[left,top,w,h]}=pixelCrop(scene,other.pixel)
      return x>=left&&x<left+w&&y>=top&&y<top+h
    })) continue
    selected.push(moment)
    if(selected.length===budget) break
  }
  const views=selected.map(moment=>capture(moment,comparisonFrame(scene,moment.phases,target),
    reader.owners(moment.phases)))
  return {report,views}
}

function recordChanges(before,after,width,diff,phases) {
  const prior=diff.bounds
  let changedPixels=0
  const a=new Uint32Array(before.buffer), b=new Uint32Array(after.buffer)
  let left=Infinity,top=Infinity,right=-1,bottom=-1
  if (prior) {
    left=prior[0]; top=prior[1]
    right=left+prior[2]-1; bottom=top+prior[3]-1
  }
  for (let i=0;i<a.length;i++) if (a[i]!==b[i]) {
    changedPixels++
    const x=i%width, y=Math.floor(i/width)
    left=Math.min(left,x); top=Math.min(top,y)
    right=Math.max(right,x); bottom=Math.max(bottom,y)
  }
  diff.bounds=[left,top,right-left+1,bottom-top+1]
  diff.changedFrames++
  diff.firstMismatch ??= phases
  if (!diff.witness || changedPixels>diff.witness.changedPixels) diff.witness={phases,changedPixels}
}

function split(groups,labels) {
  return groups.flatMap(group => [...Map.groupBy(group,i => labels[i]).values()])
}

// A removed or inserted layer contributes transparent pixels on its absent
// side. Require a real target on at least one side before comparing.
export function comparisonFrame(scene,phases,target) {
  if(target!=null&&!scene.layers.some(l=>l.id===target))
    return new Uint8ClampedArray(scene.width*scene.height*4)
  return draw(scene,phases,target)
}

export function changes(before,after) {
  const prior=new Map(before.layers.map(l=>[l.id,l]))
  const next=new Map(after.layers.map(l=>[l.id,l]))
  const ids=new Set([...prior.keys(),...next.keys()])
  const order=new Map(after.layers.map((l,i)=>[l.id,i]))
  const common=[...prior.keys()].filter(id=>next.has(id))
  const moved=new Set()
  // Only crossing other surviving layers changes relative order.
  for(const [i,id] of common.entries()) for(let j=0;j<i;j++)
    if(order.get(id)<order.get(common[j])) moved.add(id).add(common[j])
  return [...ids].filter(id=>moved.has(id)||!isDeepStrictEqual(prior.get(id),next.get(id)))
}

// Greedily minimise pairs still indistinguishable after the next observation.
// Keep equivalence labels only, so retained evidence is independent of canvas size.
export function review(scene,{candidates=[],target=null,budget=4,knownDormant=false}={}) {
  limit(budget,16,'Observation budget')
  if (!Array.isArray(candidates) || candidates.length>15) throw Error('Expected up to 15 alternatives')
  const scenes=[scene,...candidates]
  const {cells,readers}=grid(scenes,undefined,target)
  if(target!==null&&!knownDormant&&!scenes.some(s=>s.layers.some(l=>l.id===target))) throw Error('Unknown layer '+target)
  const comparisons=candidates.map((candidate,i) => ({
    candidate:i+1,changedFrames:0,firstMismatch:null,witness:null,bounds:null,changedLayers:changes(scene,candidate),
    changedEvents:changes({layers:scene.events},{layers:candidate.events}),eventFrames:0,eventWitness:null
  }))
  const coverage=target===null ? undefined : coverageCounts()
  const evidence=cells.map(phases => {
    const unique=[]
    const active=activeEvents(scene,phases)
    const labels=scenes.map((s,i) => {
      if(i&&comparisons[i-1].changedEvents.length) {
        const events=activeEvents(s,phases)
        if(!isDeepStrictEqual(active,events)) {
          comparisons[i-1].eventFrames++
          comparisons[i-1].eventWitness??={phases,before:active,after:events}
        }
      }
      const frame=Buffer.from((target===null ? readers[i].composite(phases) : comparisonFrame(s,phases,target)).buffer)
      if (coverage && !i) occlusions(scene,phases,target,frame,coverage,readers[i].owners(phases))
      const match=unique.findIndex(other => other.equals(frame))
      if (i && match!==0) recordChanges(unique[0],frame,scene.width,comparisons[i-1],phases)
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
function difference(scene,before,phases,target,knownDormant) {
  const scenes=before ? [scene,before] : [scene]
  const {cells:inputs,readers}=grid(scenes,phases)
  const read=(i,p)=>new Uint32Array((target===null ? readers[i].composite(p) : comparisonFrame(scenes[i],p,target)).buffer)
  if(target!==null&&!knownDormant&&!scene.layers.some(l=>l.id===target)&&!before?.layers.some(l=>l.id===target))
    throw Error('Unknown layer '+target)
  const hits=new Uint16Array(scene.width*scene.height)
  // The enumerated grid starts at zero on every clock.
  let origin=!before && phases ? read(0,zero(scene)) : null
  for (const p of inputs) {
    const b=read(0,p)
    if (!before) origin ??= b
    const a=origin ?? read(1,p)
    for (let i=0;i<hits.length;i++) if (a[i]!==b[i]) hits[i]++
  }
  const pixels=Buffer.alloc(hits.length*4)
  hits.forEach((v,i) => {
    const t=v/inputs.length
    pixels.set(v ? [130+125*t,55+160*t,60,255] : [13,29,44,255],i*4)
  })
  return pixels
}

export async function render(scene,{mode='frame',phases,before,crop,scale=1,target=null,moments,delay,knownDormant=false}={}) {
  validate(scene)
  limit(scale,64,'Scale')
  const [x,y,w,h]=rectangle(scene,crop ?? [0,0,scene.width,scene.height])
  const loop=mode==='loop', sheet=mode==='sheet'
  const timing=previewTiming(scene)
  if(moments && !loop&&!sheet) throw Error('Moments require loop or sheet')
  if(delay!==undefined && !loop) throw Error('Delay requires loop')
  if(phases && (sheet||loop)) throw Error('Use moments for a sheet or loop instead of phases')
  if(moments!==undefined && !Array.isArray(moments)) throw Error('Expected phase vectors')
  const frames=sheet || loop ? limit(moments?.length??timing.frames,64,'Frame count') : 1
  const duration=limit(delay??timing.delay,60_000,'Frame delay')
  const width=w*scale*(sheet ? frames : 1), height=h*scale
  limit(w*h*frames*scale*scale,8_000_000,'Output pixels')
  limit(width,16384,'Output width')
  limit(height,16384,'Output height')
  if (mode==='diff' && !before) throw Error('Diff requires before source')
  if (!['frame','loop','sheet','diff','heatmap','ownership'].includes(mode)) throw Error('Unknown render mode')
  const [reader]=batchReaders([scene],frames)
  const vectors=sheet||loop ? moments??Array.from({length:frames},(_,i)=>performanceAt(scene,i*timing.delay)) : null
  const strips=[]
  for (let i=0;i<frames;i++) {
    const at=vectors ? vectors[i] : phases ?? zero(scene)
    if(knownDormant) checkTurns(scene,at) // Validate supplied turns even for an empty solo.
    const raw=mode==='ownership' ? ownershipMap(scene,phases ?? zero(scene))
      : mode==='diff' || mode==='heatmap'
      ? difference(scene,mode==='diff' ? before : null,phases,target,knownDormant)
      : target===null ? reader.composite(at)
      : knownDormant ? comparisonFrame(scene,at,target) : draw(scene,at,target)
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
      .webp({lossless:true,loop:0,delay:Array(frames).fill(duration)})
  } else {
    image=sharp(strips[0],{raw:{width,height,channels:4}}).png()
  }
  const data=(await image.toBuffer()).toString('base64')
  return {mimeType:loop ? 'image/webp' : 'image/png',data,width,height,
    ...(vectors&&{moments:vectors}),...(loop&&{delay:duration}),
    legend:mode==='ownership' ? palette(scene) : undefined}
}
