import {crc,edition,openTiles} from './edition.mjs'

export const baseLimit=8*1024*1024+4
export function splitBase(data,parent){
  if(!(data instanceof Uint8Array)||data.length<308||data.length>baseLimit)
    throw Error('Bad base size')
  const view=new DataView(data.buffer,data.byteOffset,data.length)
  const word=i=>view.getUint32(i,true)
  const scale=word(4)
  if(word(0)!==0x31304250||![4,8,16].includes(scale)||
     crc(data.subarray(0,-4))!==word(data.length-4))throw Error('Invalid moving base')
  const expected=edition(parent)
  if(!parent.every((b,i)=>b===data[48+i]))throw Error('Different parent edition')
  const wire=data.slice(176,304),print=edition(wire,96*1024*1024)
  if(print.ground!==expected.ground||print.ground!==!!word(8))throw Error('Different ground')
  let pos=304
  const files=new Map()
  for(let i=0;i<10;i++){
    const length=word(8+i*4)
    if(pos+length>data.length-4||(i&&!length))throw Error('Invalid base extent')
    files.set(i?(i-1)+'.pp':'ground.png',data.subarray(pos,pos+length))
    pos+=length
  }
  if(pos!==data.length-4)throw Error('Trailing base data')
  return {wire,scale,files}
}

export async function openBase(data,parent,{get,open,signal,pool}){
  const {wire,scale,files}=splitBase(data,parent)
  const canvas=new OffscreenCanvas(3840/scale,2160/scale)
  return openTiles(wire,{canvas,open,signal,pool,scale,get(name,signal,max){
    signal?.throwIfAborted()
    if(name==='life.wasm')return get(name,signal,max)
    const file=files.get(name)
    if(!file||file.length>max)throw Error('Missing base asset')
    return file
  }})
}
