// Named overrides belong to the editing session. The source painting, host
// time and delivery journal are never mutated by a performance.
import {pack} from './bundle.mjs'
import {phaseIndex} from './phases.mjs'
import {poseCount} from './drivers.mjs'
import {renderValidated} from './render.mjs'

const limit=0xffffffffn
const gcd=(a,b)=>b?gcd(b,a%b):a
function turn(n,d){
  if(d<=0n)throw RangeError('Expected positive phase denominator')
  n=(n%d+d)%d
  const factor=gcd(n,d)
  return [n/factor,d/factor]
}
function add([x,a],[y,b],sign=1n){return turn(x*b+sign*y*a,a*b)}

export function director(){
  const held=new Map(),offsets=new Map()
  function set(id,phase,base,pin){
    if(!Object.hasOwn(base,id))throw Error('Unknown clock')
    const value=turn(...phase)
    held.delete(id);offsets.delete(id)
    if(pin)held.set(id,value)
    else{
      const shift=add(value,base[id],-1n)
      if(shift[0])offsets.set(id,shift)
    }
  }
  return {
    set,
    reset(){held.clear();offsets.clear()},
    get active(){return !!(held.size+offsets.size)},
    mode(id){return held.has(id)?'Pinned':offsets.has(id)?'Shifted':'Clock'},
    at(base){
      const result={...base}
      for(const [id,value] of held)result[id]=value
      for(const [id,delta] of offsets)result[id]=add(base[id],delta)
      return result
    }
  }
}

// Test real coverage in paint order, including holes, poses and joints.
export function owners(scene,phases,x,y){
  return ownerStacks(scene,phases,[[x,y]])[0]
}

// Draw a given layer once, however many coordinates the reviewer marked.
export function ownerStacks(scene,phases,points){
  if(!Array.isArray(points)||!points.length||points.length>32)
    throw RangeError('Expected 1–32 pixels')
  const indices=points.map(point=>{
    if(!Array.isArray(point)||point.length!==2)throw Error('Expected pixel [x,y]')
    const [x,y]=point
    if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=scene.width||y>=scene.height)
      throw RangeError('Pixel outside painting')
    return (x+y*scene.width)*4+3
  })
  const result=points.map(()=>[])
  for(const layer of scene.layers){
    const rgba=renderValidated(scene,phases,layer.id)
    const count=poseCount(layer)??scene.clocks.find(c=>c.id===layer.clock)?.period
    const pose=layer.clock?phaseIndex(phases[layer.clock],count):null
    for(let i=0;i<indices.length;i++) if(rgba[indices[i]])
      result[i].unshift({id:layer.id,color:layer.color,clock:layer.clock,pose,count})
  }
  return result
}

export const MAX_TAKE_BYTES=8*1024*1024
const MAX_MS=3600000
const maxFrames=n=>Math.min(36000,Math.floor((MAX_TAKE_BYTES-4096)/(20+26*n)))
const order=scene=>scene.clocks.map(c=>c.id)
export async function identity(scene){
  return JSON.parse(new TextDecoder().decode(await pack(scene))).sha256
}
export function recorder(scene,hash){
  const clocks=order(scene),frames=[]
  return {
    get length(){return frames.length},
    append(ms,phases){
      if(!Number.isSafeInteger(ms)||ms<0||ms>MAX_MS||(!frames.length&&ms!==0)||ms<frames.at(-1)?.[0])
        throw RangeError('Recording time out of range')
      const row=[ms]
      for(const key of clocks){
        const [n,d]=turn(...phases[key])
        if(d>limit)throw RangeError('Recording requires 32-bit phase ratios for '+key)
        row.push(Number(n),Number(d))
      }
      if(frames.at(-1)?.[0]===ms)frames.pop()
      if(frames.length>=maxFrames(clocks.length))throw RangeError('Take is full, save before continuing')
      frames.push(row)
    },
    finish(){return {version:1,scene:scene.id,hash,clocks,frames}}
  }
}
export function readTake(text,scene,hash){
  if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_TAKE_BYTES)throw Error('Take exceeds 8 MiB')
  const t=JSON.parse(text)
  if(t?.version!==1||t.scene!==scene.id||t.hash!==hash||
    Object.keys(t).sort().join()!=='clocks,frames,hash,scene,version'||
    JSON.stringify(t.clocks)!==JSON.stringify(order(scene)))throw Error('Open the matching painting revision')
  if(!Array.isArray(t.frames)||!t.frames.length||t.frames.length>maxFrames(t.clocks.length))throw Error('Invalid take length')
  let previous=-1
  for(const row of t.frames){
    if(!Array.isArray(row)||row.length!==1+2*t.clocks.length||!row.every(Number.isSafeInteger)||
       row[0]<=previous||row[0]>MAX_MS||(previous===-1&&row[0]!==0))throw Error('Invalid take timeline')
    previous=row[0]
    for(let i=1;i<row.length;i+=2)
      if(row[i]<0||row[i]>=row[i+1]||row[i+1]>Number(limit))throw Error('Invalid take phase')
  }
  return t
}
export function frameAt(take,ms){
  if(!Number.isFinite(ms)||ms<0)throw RangeError('Expected elapsed milliseconds')
  let lo=0,hi=take.frames.length
  while(lo+1<hi){
    const mid=(lo+hi)>>1
    if(take.frames[mid][0]<=ms)lo=mid
    else hi=mid
  }
  const row=take.frames[lo]
  return Object.fromEntries(take.clocks.map((id,i)=>[id,[BigInt(row[1+2*i]),BigInt(row[2+2*i])]]))
}

// Insert a held phase vector at the playhead. If the cut splits a hold,
// resume that same vector until the next original key. Never overwrite it.
export function insertHold(take,scene,hash,at,duration,ratios){
  const copy=readTake(JSON.stringify(take),scene,hash)
  const {frames,clocks}=copy
  if(!Number.isSafeInteger(at)||at<0||at>frames.at(-1)[0]||
     !Number.isSafeInteger(duration)||duration<1||duration>MAX_MS-frames.at(-1)[0])
    throw RangeError('Choose an integer hold within the one-hour take limit')
  if(!Array.isArray(ratios)||ratios.length!==clocks.length||
    ratios.some(r=>!Array.isArray(r)||r.length!==2||!r.every(Number.isSafeInteger)))
    throw RangeError('Expected one exact ratio per clock')
  const cut=frames.findIndex(([ms])=>ms>=at)
  const keys=[[at,...ratios.flat()]]
  if(frames[cut][0]!==at)keys.push([at+duration,...frames[cut-1].slice(1)])
  for(let i=cut;i<frames.length;i++)frames[i][0]+=duration
  frames.splice(cut,0,...keys)
  return readTake(JSON.stringify(copy),scene,hash)
}
