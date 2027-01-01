import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { exampleCases } from '../../../experiments/materials/event/cases.mjs'
import { openEvents } from '../../../experiments/materials/event/ledger.mjs'
import { openProgram } from '../../../experiments/living/lifeblood/program.mjs'
import { compilePainting } from '../compile.mjs'
import { painting } from './scene.mjs'

const file = name => new URL(name,import.meta.url)

export function binding({data} = exampleCases().find(c=>c.data.focus===357)) {
  const {tickHz,focus,initial,branches} = data
  const trails = branches.map(({events,edits}) =>
    openEvents(Buffer.from(events,'base64'),initial,edits).trail(focus))
  const [early,late] = trails
  const {tick:decisionTick,index,attempt} = early.at(-1)
  if (focus!==357 || tickHz!==3600 || branches.length!==2 ||
      early.map(e=>e.kind).join()!=='arrive,start,delay,rejoin,start,delay,rejoin,start,ack' ||
      late.at(-1).kind!=='dead' || late.at(-1).tick!==decisionTick ||
      late.at(-1).index!==index || late.at(-1).attempt!==attempt ||
      JSON.stringify(early.slice(0,-1))!==JSON.stringify(late.slice(0,-1)))
    throw Error('Expected the same letter until its last attempt')
  return {
    focus,tickHz,decisionTick,ordinal:index+1,attempt,poses:32,splitPose:21,
    branches:branches.map(({edits},i)=>{
      if (edits.length!==1 || edits[0].patch.outage!==false || edits[0].tick!==decisionTick+i)
        throw Error('Expected adjacent recoveries at the decision')
      return {clock:i?'late':'early',recoveryTick:edits[0].tick,outcome:trails[i].at(-1).kind}
    }),
    approach:early.slice(0,-1).map(({tick,index,kind},i)=>({
      pose:[0,4,5,7,12,13,15,19][i],tick,ordinal:index+1,kind
    }))
  }
}

export const compile = record => compilePainting(painting(record))

if (import.meta.main) {
  const record = binding()
  const pack = compile(record)
  const program = await openProgram(readFileSync(file('../../../experiments/living/lifeblood/life.wasm')),gunzipSync(pack))
  console.log(program.width,program.height,pack.length,program.events(800))
  writeFileSync(file('letter-357.json'),JSON.stringify(record,null,2)+'\n')
  writeFileSync(file('letter-357.qfp.gz'),pack)
}
