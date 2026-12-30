import test from 'node:test'
import assert from 'node:assert/strict'
import {adaptiveView} from './parallel.mjs'

test('adaptive playback responds to contention and leaves cheap views alone',async()=>{
  let t=0,serial=5,parallel=10,count=0,closed=0
  const path=cost=>({
    info:{hz:25},
    draw(r,target){assert.equal(r.sample,count++);t+=cost();target[0]=r.sample},
    close(){closed++},nextChange:r=>r.sample+1
  })
  const view=adaptiveView(path(()=>serial),path(()=>parallel),()=>t)
  const target=new Uint8Array(4)
  async function frames(n){
    const modes=[]
    while(n--){
      const sample=count
      assert.equal(await view.draw({sample},target),target)
      assert.equal(target[0],sample%256)
      assert.equal(view.nextChange({sample}),sample+1)
      modes.push(view.workers)
    }
    return modes
  }
  assert.ok((await frames(112)).every(n=>!n))
  serial=30
  assert.deepEqual(await frames(21),[...Array(7).fill(0),...Array(14).fill(2)])
  parallel=44
  assert.deepEqual(await frames(21),[...Array(7).fill(2),...Array(14).fill(0)])
  parallel=14
  assert.equal((await frames(112)).at(-1),2)
  const pending=view.draw({sample:count},target)
  await assert.rejects(view.draw({},target),/in flight/)
  await pending
  view.close()
  view.close()
  assert.equal(closed,2)
  await assert.rejects(view.draw({}),/closed/)
})

test('wide playback leaves a congested worker pool and can return',async()=>{
  let t=0,parallel=42
  const path=cost=>({info:{hz:24},draw(){t+=cost()}})
  const view=adaptiveView(path(()=>28),path(()=>parallel),()=>t,true)
  const run=async n=>{while(n--)await view.draw();return view.workers}
  assert.equal(await run(14),2)
  assert.equal(await run(7),0)
  parallel=12
  assert.equal(await run(112),2)
})
