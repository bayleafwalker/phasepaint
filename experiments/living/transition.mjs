import {prepare} from './render.mjs'
import {owners} from './direction.mjs'
import {sample} from './drivers.mjs'

export function transition(scene,program,tick,drivers){
  if(!Number.isSafeInteger(tick)||tick<1)throw Error('Choose a positive sample')
  prepare(scene)
  const before=program.draw(tick-1).slice(),after=program.draw(tick)
  const pixels=[]
  for(let i=0;i<before.length;i+=4)
    if(before[i]!==after[i]||before[i+1]!==after[i+1]||before[i+2]!==after[i+2]||before[i+3]!==after[i+3])
      pixels.push(i/4)
  const states=[tick-1,tick].map(t=>sample(scene,t,drivers,program.hz))
  return {count:pixels.length,at(index){
    const pixel=pixels[index]
    if(!Number.isInteger(pixel))throw Error('No changed pixel at this index')
    const x=pixel%scene.width,y=Math.floor(pixel/scene.width)
    return {x,y,layers:states.map(p=>owners(scene,p,x,y))}
  }}
}
