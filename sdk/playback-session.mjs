import {bindSession} from './playback-core.mjs'
import {load,get} from './host.mjs'
export {bindSession}

export async function session({source,request,take,timeUs,maxTakeBytes,limits,work,trace,sent},fail,signal,runtimeLoader){
  const received=trace?performance.now():0
  if(typeof take==='string')take=await get(take,signal,maxTakeBytes)
  let decoding
  const scene=await load(source,{portable:true,
    reserveSource:trace?()=>{decoding=performance.now()}:undefined,
    patches:limits?.maxPixels?'auto':false,privateRenderer:true,limits,signal,runtimeLoader})
  const startup=trace?{
    dispatchMs:sent===undefined?0:Math.max(0,performance.timeOrigin+received-sent),
    sourceMs:decoding-received,decodeMs:performance.now()-decoding
  }:undefined
  return bindSession(scene,{request,take,timeUs,work,trace,startup},fail)
}
