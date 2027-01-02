import {prepare,rippleFrame} from '../render.mjs'
import {articulatedAddresses} from '../articulated.mjs'
import {poseCount} from '../drivers.mjs'
import {rgba} from '../materials.mjs'
import {decodeCoverage} from '../masks.mjs'

// Match the native player's bound on painted samples. Runs cost eight bytes
// each once compiled, so this also keeps a program under 32 MiB.
export const MAX_BAKE_PIXELS=64_000_000
export const MAX_RUN_WORDS=8_000_000

// Hosts that render whole frames budget every sample of the canvas. Binary
// mask layers and translated cutouts already contain exact cropped coverage.
export function paintingBakeWork(scene){
  const area=scene.width*scene.height
  const work=scene.layers.reduce((n,l)=>{
    const samples=l.coverage?l.rect[2]*l.rect[3]:area
    return n+samples*(poseCount(l)??1)
  },0)
  return Math.max(area,work)
}

// Baking itself reads only each layer's own rectangle, never the canvas area.
export function bakeSamples(scene){
  return scene.layers.reduce((n,l)=>{
    const [,,w,h]=l.rect
    const samples=l.coverage||l.kind==='ripple'?w*h:
      l.kind==='articulated'?l.parts.reduce((m,p)=>m+p.rect[2]*p.rect[3],0):h
    return n+samples*(poseCount(l)??1)
  },0)
}

// Runs never cross a row, so a compiled program can address them directly.
function appendRows(runs,coverage,x,y,w,h,stride){
  for(let row=0;row<h;row++){
    const base=(y+row)*stride+x
    let col=0
    while(col<w){
      if(coverage&&!coverage[row*w+col]){col++;continue}
      const start=col
      if(coverage)while(col<w&&coverage[row*w+col])col++
      else col=w
      if(runs.length>=MAX_RUN_WORDS)return false
      runs.push(base+start,base+col)
    }
  }
  return true
}
function appendAddresses(runs,addresses,stride){
  addresses.sort()
  let row,end
  for(const at of addresses){
    if(at<end)continue
    if(at===end&&Math.floor(at/stride)===row)runs[runs.length-1]=end=at+1
    else{
      if(runs.length>=MAX_RUN_WORDS)return false
      row=Math.floor(at/stride)
      runs.push(at,end=at+1)
    }
  }
  return true
}

function layerRuns(scene,layer){
  const count=poseCount(layer)??1,[x,y,w,h]=layer.rect
  const crop=layer.coverage&&decodeCoverage(layer.coverage,w,h)
  const ends=[],runs=[]
  for(let i=0;i<count;i++){
    let fits
    if(layer.kind==='articulated')
      fits=appendAddresses(runs,articulatedAddresses(scene,layer,i),scene.width)
    else{
      const [dx,dy]=layer.path?.[i]??[0,0]
      const coverage=layer.kind==='ripple'?rippleFrame(layer,i):crop
      fits=appendRows(runs,coverage,x+dx,y+dy,w,h,scene.width)
    }
    if(!fits)return null
    ends.push(runs.length/2)
  }
  return {ends,runs}
}

// Lower each layer independently. The product of its neighbours' poses
// never enters this representation. Keep editing and recipe baking offline.
// An editor whose layers are immutable can pass a WeakMap to bake only the
// layer that changed. Returns null when the painting exceeds a budget.
export function bakePainting(scene,cache){
  prepare(scene)
  if(scene.version!==2||bakeSamples(scene)>MAX_BAKE_PIXELS)return null
  const size=scene.width+'x'+scene.height,layers=[]
  let words=0
  for(const layer of scene.layers){
    let baked=cache?.get(layer)
    if(baked?.size!==size){
      baked=layerRuns(scene,layer)
      if(!baked)return null
      baked.size=size
      cache?.set(layer,baked)
    }
    words+=baked.runs.length
    if(words>MAX_RUN_WORDS)return null
    const [r,g,b]=rgba(layer.color)
    layers.push({ink:(r|g<<8|b<<16|0xff000000)>>>0,clock:scene.clocks.findIndex(c=>c.id===layer.clock),...baked})
  }
  return layers
}

// A whole editable frame for the Studio preview, through the Blood painter.
export function compilePainting(scene,module,cache){
  // The Blood painter holds the whole canvas.
  if(scene.width*scene.height>4194304||paintingBakeWork(scene)>MAX_BAKE_PIXELS)return null
  const baked=bakePainting(scene,cache)
  if(!baked)return null
  const area=scene.width*scene.height
  const headers=[],offsets=[0],lists=[]
  let total=0
  for(const {ink,clock,ends,runs} of baked){
    headers.push(ink,offsets.length-1,ends.length,1+clock)
    for(const end of ends)offsets.push(total/2+end)
    lists.push(runs)
    total+=runs.length
  }
  const e=new WebAssembly.Instance(module).exports
  e.__wasm_call_ctors?.()
  const inputWords=2+2*scene.clocks.length
  const size=area+headers.length+offsets.length+total+inputWords
  let cursor=e.memory.grow(Math.ceil(size/16384))*65536
  function take(n,src){
    const view=new Uint32Array(e.memory.buffer,cursor,n)
    cursor+=4*n
    if(src)view.set(src)
    return view
  }
  const pixels=take(area),layers=take(headers.length,headers),index=take(offsets.length,offsets)
  const spans=take(total),input=take(inputWords)
  let filled=0
  for(const list of lists){spans.set(list,filled);filled+=list.length}
  input[1]=1
  const bytes=new Uint8ClampedArray(e.memory.buffer,pixels.byteOffset,area*4)
  // The returned view remains valid until the next call on this painting.
  return function paint(phases,solo=null){
    if(Object.keys(phases).length!==scene.clocks.length)throw Error('Phase count mismatch')
    scene.clocks.forEach(({id},i)=>{
      const turn=phases[id]
      if(!Array.isArray(turn)||turn.length!==2)throw Error('Missing phase '+id)
      const [n,d]=turn.map(v=>typeof v==='bigint'?Number(v):v)
      if(!Number.isInteger(n)||!Number.isInteger(d)||n<0||n>=d||d>0xffffffff)throw Error('Invalid phase '+id)
      input[2*i+2]=n
      input[2*i+3]=d
    })
    const selected=solo===null?0:1+scene.layers.findIndex(l=>l.id===solo)
    if(solo!==null&&!selected)throw Error('Unknown layer')
    if(!e.paint(pixels.byteOffset,area,layers.byteOffset,layers.length,index.byteOffset,index.length,
      spans.byteOffset,spans.length,input.byteOffset,input.length,selected))throw Error('Invalid Lifeblood program')
    return bytes
  }
}
