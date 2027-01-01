import assert from 'node:assert/strict'
import {observations} from '../../../experiments/materials/event/posix/study.mjs'
import {capture} from '../../../experiments/materials/event/posix/replay.mjs'

export function bind({early,priority}=observations()){
  assert.deepEqual(capture(early),capture(priority),'The two counter files must match')
  assert.equal(early.samples.length,171)
  const runs=[early,priority].map(({events},i)=>{
    const pickups=events.map((e,j)=>({...e,record:j+1})).filter(e=>e.id<0&&e.kind==='start')
    const order=pickups.map(e=>-e.id)
    assert.equal(pickups[0].record,21)
    assert.equal(order[0],i?8:1)
    return {clock:i?'priority':'ordinary',order}
  })
  return runs
}
