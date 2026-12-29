import test from 'node:test'
import assert from 'node:assert/strict'
import {cameraDelivery} from './glide.mjs'

const spec={frames:2,cameras:[-1,0,1],hz:12,width:1,height:1}
const left={slot:0,t:0},mid={slot:1,t:1},right={slot:2,t:0}
function setup(cacheBytes=4){
  const calls=[]
  const pages={cacheBytes,hz:12,clocks:[{period:6},{period:3}],
    requiredBytes:({phases})=>phases.length*2,
    prepare({phases,signal}){
      const {resolve,reject,promise}=Promise.withResolvers()
      calls.push({signal,phases,reject,release:()=>resolve({
        width:1,height:1,coversPhases:p=>phases.some(x=>x[0][0]===p[0][0]),
        drawPhases:p=>[p[0][0],p[1][0],0,255]
      })})
      return promise
    }}
  return {calls,pages,view:cameraDelivery(pages,spec)}
}
test('promote a correct prediction in place and use both phase clocks',async()=>{
  const {view,calls}=setup()
  assert.equal(await view.anticipate(left),false)
  const first=view.seek(left)
  calls[0].release()
  await first
  const hint=view.anticipate(mid)
  assert.deepEqual(calls[1].phases,[[[0,6],[0,3]],[[4,6],[1,3]]])
  const next=view.seek(mid)
  assert.equal(await view.anticipate(right),false)
  assert.equal(calls.length,2)
  calls[1].release()
  assert(await hint)
  assert.deepEqual([...(await next)],[4,1,0,255])
  assert.equal(view.stats.promoted,1)
})
test('scrubbing under a slow abort retains one queued request and rejects stale commits',async()=>{
  const {view,calls}=setup()
  const stale=view.seek(mid)
  for(let i=0;i<1000;i++){
    const queued=view.seek(left)
    const replacement=view.seek(right)
    assert.equal(await queued,null)
    view.cancel()
    assert.equal(await replacement,null)
  }
  assert(calls[0].signal.aborted)
  assert.equal(calls.length,1)
  const final=view.seek(mid)
  calls[0].release()
  assert.equal(await stale,null)
  assert.equal(calls.length,2)
  calls[1].release()
  assert.deepEqual([...(await final)],[4,1,0,255])
  assert.equal(view.stats.presented,1)
})
test('budget and invalid inputs fail before disturbing work',async()=>{
  const {view,calls,pages}=setup(2)
  const first=view.seek(left)
  await assert.rejects(view.seek({slot:1,t:2}),/grid/)
  assert.equal(calls[0].signal.aborted,false)
  calls[0].release()
  await first
  assert.equal(await view.anticipate(mid),false)
  assert.equal(view.stats.skipped,1)
  assert.throws(()=>cameraDelivery(pages,{...spec,hz:11}),/clocks/)
  await assert.rejects(setup(1).view.seek(mid),/budget/)
  const bad=view.anticipate({slot:1.5,t:0})
  await assert.rejects(bad,/grid/)
  assert.equal(calls.length,1)
})
test('last camera cell, unsupported grid and invalid offsets',async()=>{
  const {pages,calls}=setup()
  pages.clocks[0].period=4095
  const view=cameraDelivery(pages,{...spec,frames:1365})
  const last=view.seek({slot:2,t:1364})
  assert.deepEqual(calls[0].phases,[[[4094,4095],[2,3]]])
  calls[0].release()
  await last
  pages.clocks[0].period=4098
  assert.throws(()=>cameraDelivery(pages,{...spec,frames:1366}),/clocks/)
  pages.clocks[0].period=6
  for(const cameras of [[1,0,-1],[-1,0,0],[-1,1,2],[-33,0,1]])
    assert.throws(()=>cameraDelivery(pages,{...spec,cameras}),/clocks/)
})
