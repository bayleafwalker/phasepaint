import {prepare,renderValidated} from '../render.mjs'
import {poseCount} from '../drivers.mjs'
import {rgba} from '../materials.mjs'

// Lower each layer independently. The product of its neighbours' poses
// never enters this representation. Keep editing and recipe baking offline.
export function compilePainting(scene,module){
  prepare(scene)
  if(scene.version!==2)return null
  const area=scene.width*scene.height
  const work=area*scene.layers.reduce((n,l)=>n+(poseCount(l)??1),0)
  if(work>4_000_000)return null
  const headers=[],offsets=[0],runs=[]
  const phases=Object.fromEntries(scene.clocks.map(({id})=>[id,[0,1]]))
  for(const layer of scene.layers){
    const count=poseCount(layer)??1
    const [r,g,b]=rgba(layer.color)
    headers.push(r|g<<8|b<<16|0xff000000,offsets.length-1,count,
      1+scene.clocks.findIndex(c=>c.id===layer.clock))
    for(let i=0;i<count;i++){
      if(layer.clock)phases[layer.clock]=[i,count]
      const frame=renderValidated(scene,phases,layer.id)
      let start=-1
      for(let j=0;j<=area;j++){
        if(j<area&&frame[4*j+3]){
          if(start===-1)start=j
        }else if(start>=0){
          if(runs.length>=1_000_000)return null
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
