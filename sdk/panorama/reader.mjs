// Fixed dependency for the offline archive reader. Only region() supplies
// media here, always a raw PN01 snapshot reconstructed from selected pages.
import {openPanorama} from './index.mjs'
import {crc} from '../media/index.mjs'
export {checkGrid} from '../media/index.mjs'

export function openIdentified(input,{limits={}}={}){
  if(!(input instanceof Uint8Array)||input.length>3*1024*1024||
    String.fromCharCode(...input.subarray(0,4))!=='PN01')throw RangeError('Expected a PN01 region')
  const bytes=new Uint8Array(input)
  return {scene:openPanorama(bytes,limits),id:crc(bytes),size:bytes.length}
}
