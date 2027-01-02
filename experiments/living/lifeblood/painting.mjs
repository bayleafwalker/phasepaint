import {prepare,renderValidated} from '../render.mjs'
import {poseCount} from '../drivers.mjs'
import {rgba} from '../materials.mjs'
import {decodeCoverage} from '../masks.mjs'

// Match the native player's bound on painted samples. Runs cost eight bytes
// each once compiled, so this also keeps a program under 32 MiB.
export const MAX_BAKE_PIXELS=64_000_000
export const MAX_RUN_WORDS=8_000_000

// Binary mask layers and translated cutouts already contain exact cropped
// coverage. Validation guarantees every translated rect stays on the canvas.
export function paintingBakeWork(scene){
  const area=scene.width*scene.height
  const work=scene.layers.reduce((n,l)=>{
    const samples=l.coverage?l.rect[2]*l.rect[3]:area
    return n+samples*(poseCount(l)??1)
  },0)
  return Math.max(area,work)
}

function appendCropped(runs,coverage,layer,pose,stride){
  const [x,y,w,h]=layer.rect
  const [dx,dy]=layer.path?.[pose]??[0,0]
  const initial=runs.length
  for(let row=0;row<h;row++){
    const base=(y+dy+row)*stride+x+dx
    let col=0
    while(col<w){
      while(col<w&&!coverage[row*w+col])col++
      if(col===w)break
      const start=base+col
      while(col<w&&coverage[row*w+col])col++
      // Join contiguous full-width runs, never across two poses.
      if(runs.length>initial&&runs.at(-1)===start)runs[runs.length-1]=base+col
      else {
        if(runs.length>=MAX_RUN_WORDS)return false
        runs.push(start,base+col)
      }
    }
  }
  return true
}

// Lower each layer independently. The product of its neighbours' poses
// never enters this representation. Keep editing and recipe baking offline.
export function compilePainting(scene,module){
  prepare(scene)
  if(scene.version!==2)return null
  const area=scene.width*scene.height
  if(paintingBakeWork(scene)>MAX_BAKE_PIXELS)return null
  const headers=[],offsets=[0],runs=[]
  const phases=Object.fromEntries(scene.clocks.map(({id})=>[id,[0,1]]))
  for(const layer of scene.layers){
    const count=poseCount(layer)??1
    const crop=layer.coverage&&decodeCoverage(layer.coverage,layer.rect[2],layer.rect[3])
    const [r,g,b]=rgba(layer.color)
    headers.push(r|g<<8|b<<16|0xff000000,offsets.length-1,count,
      1+scene.clocks.findIndex(c=>c.id===layer.clock))
    for(let i=0;i<count;i++){
      if(crop){
        if(!appendCropped(runs,crop,layer,i,scene.width))return null
        offsets.push(runs.length/2)
        continue
      }
      if(layer.clock)phases[layer.clock]=[i,count]
      const frame=renderValidated(scene,phases,layer.id)
      let start=-1
      for(let j=0;j<=area;j++){
        if(j<area&&frame[4*j+3]){
          if(start===-1)start=j
        }else if(start>=0){
          if(runs.length>=MAX_RUN_WORDS)return null
          runs.push(start,j)
          start=-1
        }
      }
      offsets.push(runs.length/2)
    }
  }
  const e=new WebAssembly.Instance(module).exports
  e.__wasm_call_ctors?.()
  const inputWords=2+2*scene.clocks.length
  const size=area+headers.length+offsets.length+runs.length+inputWords
  let cursor=e.memory.grow(Math.ceil(size/16384))*65536
  function take(n,src){
    const view=new Uint32Array(e.memory.buffer,cursor,n)
    cursor+=4*n
    if(src)view.set(src)
    return view
  }
  const pixels=take(area),layers=take(headers.length,headers),index=take(offsets.length,offsets)
  const spans=take(runs.length,runs),input=take(inputWords)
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
