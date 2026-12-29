import {validate} from '../validate.mjs'
import {decodeCoverage} from '../masks.mjs'

export function encode(bytes){
  let s=''
  for(let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(s)
}
export const rotate=(q,x,y)=>[[x,y],[-y,x],[-x,-y],[y,-x]][q&3]
const plus=([x,y],[a,b])=>[x+a,y+b]
const minus=([x,y],[a,b])=>[x-a,y-b]

// Each frame maps rest pixels to canvas pixels, including the layer origin.
export function frames(layer,i){
  const tree=new Map([[null,{point:([x,y])=>plus(layer.rect,[x,y]),turn:0}]])
  for(const {id,parent,pivot,path} of layer.joints){
    const base=tree.get(parent), [x,y,q]=path[i]
    const anchor=base.point(pivot), pin=base.point(plus(pivot,[x,y]))
    const turn=(base.turn+q)&3
    tree.set(id,{pin,anchor,turn,parentTurn:base.turn,
      point:p=>plus(pin,rotate(turn,...minus(p,pivot))),
      local:p=>plus(pivot,rotate(-turn,...minus(p,pin))),
      offset:p=>rotate(-base.turn,...minus(p,anchor))})
  }
  return tree
}

export function contacts(layer){
  const masks=layer.parts.map(({rect,coverage,joint})=>{
    const [x,y,w,h]=rect, bytes=decodeCoverage(coverage,w,h)
    return {joint,contains:([a,b])=>a>=x&&a<x+w&&b>=y&&b<y+h&&!!bytes[(b-y)*w+a-x]}
  })
  // Both surfaces must carry ink at the rest socket for an exact welded pin.
  return layer.joints.slice(1).map(j=>{
    const bare=[j.parent,j.id].filter(id=>!masks.some(m=>m.joint===id&&m.contains(j.pivot)))
    return {id:j.id,bare,gaps:j.path.map(([x,y])=>Math.hypot(x,y))}
  })
}

export function linked(layer,{target,color,mode,dx,dy}){
  if(!['reflection','shadow'].includes(mode)||![dx,dy].every(Number.isSafeInteger))
    throw Error('Expected reflection or shadow with integer offsets')
  const [x,y,w,h]=layer.rect
  const copy={...structuredClone(layer),id:target,color,rect:[x+dx,y+dy,w,h]}
  if(mode==='reflection'){
    for(const j of copy.joints){
      j.pivot[1]=h-1-j.pivot[1]
      j.path=j.path.map(([x,y,q])=>[x,-y||0,(-q)&3])
    }
    for(const p of copy.parts){
      const [,top,width,height]=p.rect
      p.rect[1]=h-top-height
      const bytes=decodeCoverage(p.coverage,width,height), out=new Uint8Array(bytes.length)
      for(let i=0;i<height;i++)
        out.set(bytes.subarray(i*width,(i+1)*width),(height-1-i)*width)
      p.coverage=encode(out)
    }
  }
  return copy
}

export function project(data,refresh=false){
  const doc=data?.rig===1?data:{rig:1,scene:data,links:[]}
  const {scene,links}=doc
  validate(scene)
  if(!Array.isArray(links)||links.length>64) throw Error('Invalid link list')
  const targets=new Set(links.map(l=>l.target))
  if(targets.size!==links.length) throw Error('Duplicate link target')
  for(const link of links){
    const source=scene.layers.find(l=>l.id===link.source)
    const index=scene.layers.findIndex(l=>l.id===link.target)
    if(source?.kind!=='articulated'||targets.has(link.source)||index<0)
      throw Error('Link must join a source rig to a separate layer')
    const copy=linked(source,link)
    if(!refresh&&JSON.stringify(copy)!==JSON.stringify(scene.layers[index]))
      throw Error('Stale linked layer '+link.target)
    scene.layers[index]=copy
  }
  if(links.length) validate(scene)
  return doc
}

export function convert(scene,l){
  if(!['pose','mask','plate'].includes(l.kind)) throw Error('Choose a pose, mask or plate')
  const [,,w,h]=l.rect
  if(!scene.clocks.length)scene.clocks.push(scene.version===2?{id:'motion'}:{id:'motion',period:12,offset:0})
  const path=l.path?.map(([x,y])=>[x,y,0])??Array.from({length:12},()=>[0,0,0])
  l.kind='articulated'
  l.clock??=scene.clocks[0].id
  l.joints=[{id:'root',parent:null,pivot:[w>>1,h>>1],path}]
  l.parts=[{id:'paint',joint:'root',rect:[0,0,w,h],coverage:l.coverage??encode(new Uint8Array(w*h).fill(255))}]
  delete l.path
  delete l.coverage
}

// Missing/occluded landmarks preserve authored keys. Mix in parent space.
export function track(l,j,points,weight){
  if(!Array.isArray(points)||points.length!==j.path.length||!(weight>=0&&weight<=1))
    throw Error('Supply one [canvas x, canvas y] or null per pose and a weight from 0 to 1')
  return points.map((p,i)=>{
    const old=j.path[i]
    if(p===null)return [...old]
    if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))throw Error('Invalid track at pose '+(i+1))
    const [x,y]=frames(l,i).get(j.id).offset(p)
    return [Math.round(old[0]+(x-old[0])*weight),Math.round(old[1]+(y-old[1])*weight),old[2]]
  })
}
