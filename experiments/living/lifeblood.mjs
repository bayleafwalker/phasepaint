import {phasesAt} from './phases.mjs'
import {driversFor,hostHz} from './drivers.mjs'

const gcd=(a,b)=>b?gcd(b,a%b):a
const maximum=0xffff_ffffn

// Compile rational periods and offsets once. Preserve the driver's modulus
// where possible so inspecting the input still displays the original ratio.
export function lifeProfile(scene,drivers=driversFor(scene),hz=scene.hz??hostHz){
  if(!Array.isArray(drivers)||drivers.length!==scene.clocks.length||
      scene.clocks.some(c=>!drivers.some(d=>d?.id===c.id)))throw Error('Expected exactly one driver per clock')
  if(!Number.isSafeInteger(hz)||hz<1||hz>1000)throw Error('Lifeblood rate must be 1..1000 Hz')
  const origin=phasesAt(drivers,0,hz),next=phasesAt(drivers,1,hz)
  let loop=1n
  const clocks=scene.clocks.map(({id})=>{
    let [offset,modulus]=origin[id]
    let step=(next[id][0]-offset+modulus)%modulus
    if(modulus>maximum){
      const factor=gcd(gcd(modulus,step),offset)
      modulus/=factor
      step/=factor
      offset/=factor
    }
    if(modulus>maximum)throw Error('Exact phase modulus exceeds u32 for '+id)
    const period=modulus/gcd(modulus,step)
    loop=loop/gcd(loop,period)*period
    return {id,modulus:Number(modulus),step:Number(step),offset:Number(offset),period:Number(period)}
  })
  return {exact:true,hz,clocks,loop:String(loop),errors:clocks.map(({id})=>({id,speedError:['0','1']}))}
}
