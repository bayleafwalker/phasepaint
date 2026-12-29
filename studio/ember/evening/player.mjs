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
  const reserve=map+area*16+print.decoded+9*(129*8+8)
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
  let previous=-1,current=bed,pending=next,rows=0
  function fill(destination,seconds,start,finish){
    if(!e.hearth_band(base,area,fuel,map,destination,area,seconds,start,finish))
      throw Error('Lighting failed')
  }
  return {
    bytes:buffer.byteLength,
    draw(sample){
      if(!Number.isSafeInteger(sample)||sample<0||sample>end)throw RangeError('Outside the evening')
      const seconds=Math.floor(sample/60)
      if(seconds!==previous){
        if(seconds===previous+1&&rows){
          if(rows<4320)fill(pending,seconds,rows,4320)
          ;[pending,current]=[current,pending]
        }else fill(current,seconds,0,4320)
        rows=0
        previous=seconds
      }else if(seconds<6600&&rows<4320){
        // Finish within 24 playback opportunities. A dropped or reordered
        // request never exposes a partially lit bed.
        fill(pending,seconds+1,rows,rows+180)
        rows+=180
      }
      const offset=(current-bed)/4
      store.copyWithin(area,offset,offset+area)
      if(seconds<6600)for(const [i,args] of plates.entries()){
        if(!e.hearth_flame(...args,frame,area,i,BigInt(sample),seconds))throw Error('Flame failed')
      }
      return pixels
    }
  }
}
