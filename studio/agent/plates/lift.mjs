import {decodeCoverage} from '../../../experiments/living/masks.mjs'
import {MAX_MASK_BYTES} from '../../../experiments/living/render.mjs'
import {validate} from '../../../experiments/living/validate.mjs'

const fields=['rgb','width','height','id','clock','rect','coverage','path','baseLayers']
const ink=(rgb,p)=>(rgb[3*p]<<16)|(rgb[3*p+1]<<8)|rgb[3*p+2]
const hex=color=>color.toString(16).padStart(6,'0')

function packed(rgb,pixels) {
  if(!(rgb instanceof Uint8Array) || rgb.length!==3*pixels)
    throw Error('Expected tightly packed full-frame RGB8 bytes')
}

// Keep the author's ID on the largest ink. Leave one spare character in
// generated names in case the supplied ID already looks like a suffix.
function group(points,rgb,id,role,limit) {
  const inks=new Map()
  for(const p of points) {
    const color=ink(rgb,p)
    if(!inks.has(color)) {
      if(inks.size>=limit) throw Error('Lift exceeds the layer or render budget. Select fewer inks or a smaller canvas.')
      inks.set(color,[])
    }
    inks.get(color).push(p)
  }
  const ordered=[...inks].sort(([a,p],[b,q])=>q.length-p.length || a-b)
  return ordered.map(([key,points],i)=>{
    const name=id.slice(0,37)+'-'+role+'-'+hex(key)
    return {points,color:'#'+hex(key),id:role==='fg' && !i?id:name===id?name+'x':name}
  })
}

function select(options,fromOrigin) {
  if(!options || typeof options!=='object' || Array.isArray(options) ||
    ![Object.prototype,null].includes(Object.getPrototypeOf(options)) ||
    Reflect.ownKeys(options).some(k=>!fields.includes(k) && !(fromOrigin && k==='replacement')))
    throw Error('Unexpected lift options')
  const {rgb,width,height,id,clock,rect,coverage,path,baseLayers=1}=options
  if(!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || width*height>262144)
    throw Error('Expected a positive canvas of at most 262144 pixels')
  const pixels=width*height
  packed(rgb,pixels)
  if(options.replacement!==undefined) packed(options.replacement,pixels)
  if(!Number.isInteger(baseLayers) || baseLayers<1 || baseLayers>63) throw Error('Expected 1–63 base layers')
  if(!Array.isArray(path) || path.length<2 || path.length>384 || [...path].some(pair=>!Array.isArray(pair)))
    throw Error('Expected a path of 2–384 offset pairs')
  // Validate the entire supplied rectangle at every hold, even when the
  // selected pixels inside it could be cropped more closely.
  const scene={version:2,id:'lift',width,height,clocks:[{id:clock}],events:[]}
  validate({...scene,layers:[{id,kind:'pose',color:'#000000',rect,clock,path}]})
  if(fromOrigin && (path[0][0] || path[0][1])) throw Error('Lift must start at [0,0]')
  const shifts=new Set(path.map(([dx,dy])=>dy*width+dx))
  if(shifts.size<2) throw Error('Expected a moving path')
  shifts.delete(0)
  const [left,top,w,h]=rect
  const mask=coverage===undefined?null:decodeCoverage(coverage,w,h)
  const points=[]
  for(let y=0;y<h;y++) for(let x=0;x<w;x++)
    if(!mask || mask[y*w+x]) points.push((top+y)*width+left+x)
  const work=points.length*shifts.size
  if(work>16_000_000) throw Error('Lift exceeds 16000000 selected-pixel visits')
  const limit=Math.min(64,Math.floor(MAX_MASK_BYTES/pixels))-baseLayers
  const foreground=group(points,rgb,id,'fg',limit)
  return {scene,baseLayers,pixels,points,foreground,shifts,work,limit}
}

function cut({id,color,points},width,clock,path) {
  let left=width,right=0
  for(const p of points) {
    left=Math.min(left,p%width)
    right=Math.max(right,p%width)
  }
  const top=Math.floor(points[0]/width), bottom=Math.floor(points.at(-1)/width)
  const w=right-left+1, h=bottom-top+1
  const layer={id,color,kind:path?'pose':'mask',rect:[left,top,w,h]}
  if(path) {
    layer.clock=clock
    layer.path=path.map(([dx,dy])=>[dx,dy])
    if(points.length===w*h) return layer
  }
  const mask=Buffer.alloc(w*h)
  for(const p of points) mask[(Math.floor(p/width)-top)*w+p%width-left]=255
  layer.coverage=mask.toString('base64')
  return layer
}

/** Split selected RGB at its supplied anchor into exact per-ink poses. */
export function poseLayers(options) {
  const {scene,foreground}=select(options,false)
  const layers=foreground.map(item=>cut(item,scene.width,options.clock,options.path))
  return validate({...scene,layers}).layers
}

/** Request the exposed backing, or cut it and the moving paint into addLayer operations. */
export function lift(options) {
  const {scene,baseLayers,pixels,points,foreground,shifts,work,limit}=select(options,true)
  const {rgb,width,id,clock,path,replacement}=options
  // Integer translation is injective, so each shifted selection contributes
  // at most one hit per pixel. A missing hit means some pose exposes it.
  const hits=new Uint16Array(pixels)
  let visible=false
  for(const delta of shifts) for(const p of points) {
    hits[p+delta]++
    if(replacement && !visible && ink(rgb,p)!==ink(rgb,p+delta)) visible=true
  }
  const coverage=Buffer.alloc(pixels), changed=[]
  let exposedPixels=0
  for(const p of points) if(hits[p]<shifts.size) {
    coverage[p]=255
    exposedPixels++
    // Nothing outside this set is ever read from the provider.
    if(replacement && ink(replacement,p)!==ink(rgb,p)) changed.push(p)
  }
  const report={selectedPixels:points.length,exposedPixels,poses:path.length,work,
    foregroundLayers:foreground.map(item=>item.id),backingLayers:null,
    operationCount:null,operationBytes:null,maskBytes:null,renderBytes:null}
  if(!replacement) return {coverage,report}
  if(!visible && !changed.length) throw Error('Lift has no visible RGB change at any pose')
  const backing=group(changed,replacement,id,'bg',limit-foreground.length)
  const layers=[...backing.map(item=>cut(item,width)),...foreground.map(item=>cut(item,width,clock,path))]
  validate({...scene,layers})
  const operations=layers.map(layer=>({op:'addLayer',layer}))
  report.backingLayers=backing.map(item=>item.id)
  report.operationCount=operations.length
  // Count both brackets and the separators without duplicating all the
  // encoded masks in one large JSON string.
  report.operationBytes=operations.reduce((n,op)=>n+Buffer.byteLength(JSON.stringify(op)),operations.length+1)
  report.maskBytes=layers.reduce((n,l)=>n+(l.coverage?l.rect[2]*l.rect[3]:0),0)
  report.renderBytes=pixels*(baseLayers+layers.length)
  return {coverage,report,operations}
}
