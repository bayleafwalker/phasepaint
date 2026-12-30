// PR01. A request preserves a moment and which clocks still follow time.
import {openIdentified} from './core.mjs'
import {crc} from './media/index.mjs'
import {requestCodec} from './media/record.mjs'

export async function openEdition(input,options={}){
  if(input instanceof ArrayBuffer)input=new Uint8Array(input)
  if(!(input instanceof Uint8Array && input.length<=36*1024*1024 &&
    input.length<=(options.limits?.maxBytes??Infinity) && options.ground===undefined))throw RangeError('Invalid or incompatible PR01 request')
  const {scene,id,size}=await openIdentified(input,options)
  const {format,width,height,clocks}=scene.info
  // Only hosts supplying a reviewed graphics backend can bind SP01.
  const spatial=format==='SP01'&&typeof options.backend==='function'&&size<=65536
  if(!spatial&&!['LFB1','LFD1','PN01','QFP1','QFP2'].includes(format)){
    scene.close()
    throw RangeError('Unsupported request profile')
  }
  return Object.freeze({...scene,...requestCodec({id,size,width,height,clocks},crc)})
}
