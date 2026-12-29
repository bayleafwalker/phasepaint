// The host maps recorded signals to named inputs. Lifeblood chooses every pose.
import {identity,readTake,recorder,MAX_TAKE_BYTES} from './direction.mjs'
import {decode} from './treetuber/driver.mjs'
import {sample} from './drivers.mjs'

const signed=new Set(['yaw','tilt','sway','breath'])
const signals=['shimmer','wind','voice','sway','yaw','tilt','breath','glow','mood','bloom','shock','drop','landing']
export function performanceSource(text){
  if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_TAKE_BYTES)
    throw Error('Performance exceeds 8 MiB')
  const t=JSON.parse(text)
  if(t?.rows){
    const frames=decode(text)
    const start=frames[0].time
    return {name:'TreeTuber',channels:signals.slice(),frames:frames.map(p=>({
      ms:Math.round((p.time-start)*1000),
      value(id){
        const x=p[id]
        if(id==='wind')return [BigInt(Math.floor((x%1)*65536)),65536n]
        // A maximum held expression belongs to the last pose, not the first.
        return [BigInt(Math.round((signed.has(id)?(x+1)/2:x)*65535)),65536n]
      }
    }))}
  }
  if(!Array.isArray(t?.clocks)||t.clocks.length>64||new Set(t.clocks).size!==t.clocks.length||
    ![t.scene,...t.clocks].every(s=>typeof s==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(s))||
    typeof t.hash!=='string'||!/^[0-9a-f]{64}$/.test(t.hash))throw Error('Invalid source performance')
  readTake(text,{id:t.scene,clocks:t.clocks.map(id=>({id}))},t.hash)
  const offsets=new Map(t.clocks.map((name,i)=>[name,1+2*i]))
  return {name:t.scene,channels:t.clocks,frames:t.frames.map(row=>({
    ms:row[0],value(id){const i=offsets.get(id);return [BigInt(row[i]),BigInt(row[i+1])]}
  }))}
}

export async function adapt(source,scene,bindings){
  const ids=scene.clocks.map(c=>c.id)
  if(!Array.isArray(bindings)||bindings.length!==ids.length||
    !Array.from(bindings).every(id=>id===null||source.channels.includes(id))||
    !bindings.some(id=>id!==null))throw Error('Select at least one valid signal')
  const result=recorder(scene,await identity(scene))
  const free=bindings.includes(null)
  function append(ms,frame){
    const phases=sample(scene,ms,undefined,1000)
    bindings.forEach((name,i)=>{if(name!==null)phases[ids[i]]=frame.value(name)})
    result.append(ms,phases)
  }
  for(const [i,frame] of source.frames.entries()){
    append(frame.ms,frame)
    if(!free)continue
    // Keep source edges exactly. During a hold, drive free clocks at 60 Hz.
    const end=source.frames[i+1]?.ms??frame.ms
    for(let j=1; ;j++){
      const ms=frame.ms+Math.round(j*1000/60)
      if(ms>=end)break
      append(ms,frame)
    }
  }
  return result.finish()
}

// Encode one record per authored sample. Timing stays in the take.
export function phaseRecords(take){
  const width=take.clocks.length*2
  const bytes=new Uint8Array(width*4*take.frames.length)
  const words=new DataView(bytes.buffer)
  for(const [i,row] of take.frames.entries())
    for(let j=0;j<width;j++)words.setUint32((i*width+j)*4,row[j+1],true)
  return bytes
}
