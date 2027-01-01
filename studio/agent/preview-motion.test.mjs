import test from 'node:test'
import assert from 'node:assert/strict'
import {performanceReader} from './preview-motion.mjs'
import {canPlayInPreview,performanceAt} from './performance.mjs'
import {nightTrain} from './night-train.mjs'
import {lastReach} from './last-reach.mjs'
import {example} from './painting.mjs'
import {living} from './composition.mjs'
import {activeEvents} from '../../experiments/living/drivers.mjs'
import {renderValidated} from '../../experiments/living/render.mjs'

const info=scene=>({width:scene.width,height:scene.height,clocks:scene.clocks.map(c=>c.id)})
const free=new Set()

function compare(scene,phases,sample) {
  assert.deepEqual(sample.events,activeEvents(scene,phases))
  for(const [id,[n,d]] of Object.entries(phases)) {
    const [x,y]=sample.phases[id]
    assert.equal(x*d,n*y,id)
  }
  if(sample.rgba) assert.deepEqual(sample.rgba,renderValidated(scene,phases))
}

for(const [title,create,frames,axes] of [
  ['Aava',nightTrain,32,{weather:4,train:12}],
  ['The Last Reach',lastReach,24,{boat:8,current:12}]
]) test(title+' preview agrees at all independent turns, timed samples and the seam',()=>{
  const scene=living(create())
  const reader=performanceReader(scene,info(scene))
  const [[a,n],[b,m]]=Object.entries(axes)
  for(let i=0;i<n;++i) for(let j=0;j<m;++j) {
    const p={[a]:[i,n],[b]:[j,m]}
    reader.start(p,free)
    const result=reader.sample(0,free)
    assert.ok(result.rgba)
    compare(scene,p,result)
  }
  const step=frames===32?250:125
  reader.start(performanceAt(scene,0),free)
  let pixels
  for(let i=0;i<=frames;i++) {
    const now=performanceAt(scene,i*step)
    const frame=reader.sample(i?step:0,free)
    pixels=frame.rgba??pixels
    compare(scene,now,{...frame,rgba:pixels})
  }
})

test('an exact hold survives a long skipped interval, a release and a pause',()=>{
  const scene=example(),reader=performanceReader(scene,info(scene))
  const pinned=new Set(['tide'])
  const initial={tide:[10,26],watch:[0,8]}
  reader.start(initial,pinned)
  assert.deepEqual(reader.sample(0,pinned).phases.tide,[10,26])
  const late=reader.sample(10250,pinned)
  compare(scene,{tide:[10,26],watch:[1,4]},late)
  const next=reader.sample(250,free)
  compare(scene,{tide:[33,52],watch:[1,2]},next)
  reader.start(next.phases,free)
  compare(scene,next.phases,reader.sample(0,free))
  compare(scene,{tide:[46,52],watch:[3,4]},reader.sample(250,free))
})

test('playback keeps event-only clocks, updates at exact boundaries and preserves empty paint',()=>{
  const scene=example()
  scene.layers=scene.layers.filter(l=>l.id==='lamp')
  scene.events=[{id:'arrival',clock:'watch',start:[1,4],end:[1,2]}]
  const reader=performanceReader(scene,info(scene))
  const pinned=new Set(['tide'])
  reader.start({tide:[0,1],watch:[0,1]},pinned)
  const start=reader.sample(0,pinned)
  assert.equal(start.rgba[3],0)
  assert.deepEqual(start.events,[])
  assert.equal(reader.sample(249,pinned).rgba,undefined)
  assert.deepEqual(reader.sample(1,pinned).events,['arrival'])
  assert.deepEqual(reader.sample(250,pinned).events,[])
})

test('refuse unsafe intervals, incompatible scenes, large preview transfers and unshareable turns',()=>{
  const source=example(),header=info(source)
  for(const scene of [{...source,width:2048,height:2048},{...source,version:1},
    {...source,width:512,height:512,layers:Array(17).fill(source.layers[0])},
    {...source,layers:[{...source.layers[1],coverage:'A'.repeat(524288)}]}]) {
    assert.equal(canPlayInPreview(scene),false)
    assert.throws(()=>performanceReader(scene,info(scene)),/cannot play/)
  }
  for(const mismatch of [{width:1},{height:1},{clocks:['unknown']},{clocks:header.clocks.toReversed()}])
    assert.throws(()=>performanceReader(source,{...header,...mismatch}),/cannot play/)
  const reader=performanceReader(source,header)
  reader.start({tide:[1,Number.MAX_SAFE_INTEGER],watch:[0,1]},free)
  for(const delta of [-1,Infinity,NaN]) assert.throws(()=>reader.sample(delta,free),/interval/)
  assert.throws(()=>reader.sample(250,free),/denominator/)
  assert.deepEqual(reader.sample(250,new Set(['tide'])).phases.tide,[1,Number.MAX_SAFE_INTEGER])
})
