import {crc,edition} from './edition.mjs'
import {openMedia} from './media/index.mjs'

const area=3840*2160, map=960*540*4
export const end=648000

async function unpack(input){
  const reader=new Blob([input]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const out=new Uint8Array(136+map)
  let pos=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if(value.length>out.length-pos)throw Error('Oversized fuel map')
      out.set(value,pos)
      pos+=value.length
    }
  }finally{await reader.cancel()}
  const words=new DataView(out.buffer)
  if(pos!==out.length||words.getUint32(0,true)!==0x31304346||
    words.getUint32(out.length-4,true)!==crc(out.subarray(0,-4)))throw Error('Damaged fuel map')
  return out
}

// The host supplies a trusted Blood module, the original PT01 and its
// bound fuel map. Allocate the Wasm arena once before creating any views.
export async function hearth(wasm,wire,compressed,readPlate){
  const print=edition(wire,96*1024*1024)
  if(print.ground||compressed.length>3*1024*1024)throw Error('Unexpected hearth edition')
  const score=await unpack(compressed)
  if(!wire.every((v,i)=>score[4+i]===v))throw Error('Fuel belongs to another painting')
  const {instance}=await WebAssembly.instantiate(wasm)
  const e=instance.exports
  e.__wasm_call_ctors?.()
  const reserve=72+map+area*16+print.decoded+9*(129*8+8)
  const fuel=e.memory.grow(Math.ceil(reserve/65536))*65536
  const buffer=e.memory.buffer
  new Uint8Array(buffer,fuel,map).set(score.subarray(132,-4))
  const base=fuel+map,bed=base+area*4,frame=bed+area*4
  const next=frame+area*4
  const store=new Uint32Array(buffer,bed,area*3)
  const pixels=new Uint8ClampedArray(buffer,frame,area*4)
  const plates=[]
  let pos=next+area*4
  for(const [i,tile] of print.tiles.entries()){
    const data=await readPlate(i)
    if(crc(data)!==tile.packed)throw Error('Mixed plate '+i)
    const media=await openMedia(data,{maxDecodedBytes:tile.size,maxWidth:1280,maxHeight:720})
    if(media.profile!=='layers'||media.bytes.length!==tile.size)throw Error('Incorrect plate '+i)
    const table=pos
    pos+=129*8
    const args=[pos,tile.size/4,table,129]
    const body=new Uint8Array(buffer,pos,tile.size)
    body.set(media.bytes)
    if(!e.program_index(...args)||crc(body)!==tile.raw||
       !e.hearth_plate(...args,base,area,i))throw Error('Unusable plate '+i)
    plates.push(args)
    pos+=Math.ceil(tile.size/8)*8
  }
  const sum=new DataView(score.buffer).getUint32(score.length-4,true)
  const editionId=sum.toString(16).padStart(8,'0')
  const request=new Uint8Array(buffer,pos,48),values=new Uint32Array(buffer,pos+48,6)
  let previous=-1,current=bed,pending=next,rows=0,grade=-1
  let drop=100,ember=100,glow=100
  function fill(destination,seconds,start,finish){
    if(!e.hearth_band(base,area,fuel,map,destination,area,seconds,start,finish,drop,ember,glow))
      throw Error('Lighting failed')
  }
  function validate(sample,controls){
    const {age=null,drop=100,ember=100,glow=100,sparks=100}=controls
    if(!Number.isSafeInteger(sample)||sample<0||sample>end)throw RangeError('Outside the evening')
    if(age!==null&&(!Number.isInteger(age)||age<0||age>10800))throw RangeError('Invalid fuel age')
    if(Object.keys(controls).some(k=>!['age','drop','ember','glow','sparks'].includes(k))||
       ![drop,ember,glow,sparks].every(v=>Number.isInteger(v)&&v>=0&&v<=100))
      throw RangeError('Invalid hearth control')
    return {age,drop,ember,glow,sparks}
  }
  return {
    bytes:buffer.byteLength,editionId,
    bookmark(sample,controls={}){
      const {age,drop,ember,glow,sparks}=validate(sample,controls)
      return '#v1.'+editionId+'.'+[sample,age??'-',drop,ember,glow,sparks].join(',')
    },
    restore(fragment){
      if(typeof fragment!=='string'||fragment.length>41||!fragment.startsWith('#'))
        throw RangeError('Invalid bookmark')
      const data=new TextEncoder().encode(fragment)
      if(data.length>41)throw RangeError('Invalid bookmark')
      request.set(data)
      if(!e.hearth_request(pos,data.length,sum,pos+48,6))
        throw RangeError('Invalid bookmark or different edition')
      const [sample,age,drop,ember,glow,sparks]=values
      return {sample,controls:{age:age===10801?null:age,drop,ember,glow,sparks}}
    },
    draw(sample,controls={}){
      const state=validate(sample,controls)
      const seconds=state.age??Math.floor(sample/60)
      const key=(state.drop*101+state.ember)*101+state.glow
      if(key!==grade){
        // No part of a bed staged under another grade may reach the canvas.
        grade=key
        drop=state.drop;ember=state.ember;glow=state.glow
        previous=-1
        rows=0
      }
      if(seconds!==previous){
        if(seconds===previous+1&&rows){
          if(rows<4320)fill(pending,seconds,rows,4320)
          ;[pending,current]=[current,pending]
        }else fill(current,seconds,0,4320)
        rows=0
        previous=seconds
      }else if(state.age===null&&seconds<6600&&rows<4320){
        fill(pending,seconds+1,rows,rows+180)
        rows+=180
      }
      const offset=(current-bed)/4
      store.copyWithin(area,offset,offset+area)
      if(seconds<6600)for(const [i,args] of plates.entries()){
        if(!e.hearth_flame(...args,frame,area,i,BigInt(sample),seconds,state.sparks))throw Error('Flame failed')
      }
      return pixels
    }
  }
}
