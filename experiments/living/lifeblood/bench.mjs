import {readFileSync} from 'node:fs'
import {beacon} from '../beacon.mjs'
import {prepare,renderValidated} from '../render.mjs'
import {sample,driversFor} from '../drivers.mjs'
import {lifeProfile} from '../lifeblood.mjs'
import {createRuntime} from './runtime.mjs'
import {compilePainting} from './painting.mjs'
import reed from '../scene.json' with {type:'json'}

const life=await createRuntime(readFileSync(new URL('life.wasm',import.meta.url)))
for(const scene of [reed,beacon()]){
  const hz=144,drivers=driversFor(scene)
  const {clocks}=lifeProfile(scene,drivers,hz)
  prepare(scene)
  const start=performance.now()
  const paint=compilePainting(scene,life.module)
  const setup=performance.now()-start
  const paths=[
    t=>renderValidated(scene,sample(scene,t,drivers,hz)),
    t=>paint(life.sample(clocks,t))
  ]
  const runs=[[],[]]
  let checksum=0
  for(let round=0;round<6;round++){
    for(const i of round%2?[1,0]:[0,1]){
      const draw=paths[i]
      const before=performance.now()
      let sum=0
      for(let t=0;t<480;t++){
        const frame=draw(t)
        sum+=frame[(t*997%frame.length)&~3]
      }
      if(round===0&&i===0)checksum=sum
      if(sum!==checksum)throw Error('Sample mismatch')
      if(round)runs[i].push((performance.now()-before)*1000/480)
    }
  }
  const [reference,wasm]=runs.map(a=>a.sort((a,b)=>a-b)[2])
  console.log(scene.id,{setupMs:setup,referenceUs:reference,wasmUs:wasm})
}
