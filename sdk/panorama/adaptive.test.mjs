import {outputGrid} from './quality.mjs'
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
  assert.equal(await run(14),0)
  parallel=12
  assert.equal(await run(112),2)
})

test('stable wide playback avoids cold direct probes until load shifts',async()=>{
  let t=0,parallel=18,serialDraws=0
  const pool={info:{hz:24},draw(){t+=parallel}}
  const direct={draw(){serialDraws++;t+=29}}
  const view=adaptiveView(direct,pool,()=>t,true)
  for(let i=0;i<350;i++)await view.draw()
  assert.equal(serialDraws,0)
  parallel=36
  for(let i=0;i<21;i++)await view.draw()
  assert.equal(view.workers,0)
  parallel=18
  for(let i=0;i<112;i++)await view.draw()
  assert.equal(view.workers,2)
})

test('cold direct allocation does not lock a slow worker pool in place',async()=>{
  let t=0,parallel=18,cold=7
  const pool={info:{hz:24},draw(){t+=parallel}}
  const direct={draw(){t+=cold-- > 0?52:26}}
  const view=adaptiveView(direct,pool,()=>t,true)
  for(let i=0;i<35;i++)await view.draw()
  parallel=35
  for(let i=0;i<28;i++)await view.draw()
  assert.equal(view.workers,0)
})

test('quality responds to missed deadlines with bounded changes and gradual recovery',()=>{
  const grid=outputGrid(3440,1440,25)
  function window(late,cost=8){
    for(let i=0;i<24;i++)grid.observe(i<late?40:32,cost)
    return Object.values(grid.dimensions)
  }
  assert.deepEqual(window(5),[3440,1440])
  assert.deepEqual(window(6),[2580,1080])
  assert.deepEqual(window(24),[1720,720])
  assert.deepEqual(window(24),[1720,720])
  for(let i=0;i<5;i++)assert.deepEqual(window(0,20),[1720,720])
  for(let i=0;i<3;i++)assert.deepEqual(window(0,14),[1720,720])
  assert.deepEqual(window(0),[2580,1080])
  for(let i=0;i<4;i++)window(0)
  assert.deepEqual(window(0),[3440,1440])
})

test('adaptive output skips uncertified grids in both directions',()=>{
  const grid=outputGrid(400,200,25,q=>q.outputWidth!==300)
  for(let i=0;i<24;i++)grid.observe(50,20)
  assert.equal(grid.dimensions.outputWidth,200)
  for(let i=0;i<96;i++)grid.observe(10,4)
  assert.equal(grid.dimensions.outputWidth,400)
  const small=outputGrid(400,200,25,q=>q.outputWidth<400)
  assert.equal(small.dimensions.outputWidth,300)
  assert.throws(()=>outputGrid(400,200,25,()=>false),/No playback grid/)
})
