import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compilePainting,bakePainting,bakeSamples,paintingBakeWork,MAX_BAKE_PIXELS,MAX_RUN_WORDS} from './painting.mjs'
import {beacon} from '../beacon.mjs'
import {enumerateBoundaryFrames} from '../phase-proof.mjs'
import {render} from '../render.mjs'
import reed from '../scene.json' with {type:'json'}

const module=new WebAssembly.Module(readFileSync(new URL('life.wasm',import.meta.url)))
for(const scene of [reed,beacon()]){
  test(scene.id+' matches every held phase cell and isolated layer',()=>{
    const paint=compilePainting(scene,module)
    const {frames}=enumerateBoundaryFrames(scene)
    for(const f of frames)assert.deepEqual(paint(f.phases),f.pixels)
    for(const {id} of scene.layers){
      const p=frames.at(-1).phases
      assert.deepEqual(paint(p,id),render(scene,p,id))
    }
    const p=frames[0].phases
    assert.throws(()=>paint(p,'missing'),/Unknown layer/)
    assert.throws(()=>paint({}),/count/)
    for(const bad of [[1,1],[0,0],[1,2**32],[0.25,1],[-1,2],null])
      assert.throws(()=>paint({...p,[scene.clocks[0].id]:bad}),/phase/)
    assert.deepEqual(paint(p),frames[0].pixels)
  })
}
test('over-budget baking leaves the scalar preview available',()=>{
  const s={...reed,width:256,height:256}
  assert.ok(paintingBakeWork(s)<=MAX_BAKE_PIXELS)
  assert.ok(compilePainting(s,module))
  const wide={...reed,width:1720,height:720}
  assert.ok(paintingBakeWork(wide)>MAX_BAKE_PIXELS)
  assert.equal(compilePainting(wide,module),null)
})

test('bake small translated masks at the canvas edges without scanning their whole canvas per pose',()=>{
  const layer={id:'wake',kind:'pose',rect:[0,0,3,2],clock:'boat',color:'#ffad41',
    path:Array.from({length:160},(_,i)=>[i%2?221:0,i%3?124:0]),
    coverage:Buffer.from([255,0,255,255,255,0]).toString('base64')}
  const s={version:2,id:'river',width:224,height:126,clocks:[{id:'boat'}],events:[],layers:[
    {kind:'plate',id:'water',rect:[0,0,224,126],color:'#192c59'},layer,
    {kind:'mask',id:'bank',rect:[221,124,3,2],color:'#12192b',coverage:layer.coverage}]}
  const paint=compilePainting(s,module)
  assert.ok(paint)
  for(const i of [0,1,2,3,159]) {
    const p={boat:[i,160]}
    for(const id of [null,'wake','bank'])assert.deepEqual(paint(p,id),render(s,p,id))
  }
})

test('the cropped compiler still refuses excessive coverage and span counts',()=>{
  const layer={id:'cloud',kind:'pose',rect:[0,0,200,200],clock:'wind',color:'#abcdef',
    path:Array(MAX_BAKE_PIXELS/40000).fill([0,0]),coverage:Buffer.alloc(40000,255).toString('base64')}
  const s={version:2,id:'sky',width:200,height:200,clocks:[{id:'wind'}],events:[],layers:[layer]}
  const paint=compilePainting(s,module)
  assert.ok(paint)
  const phases={wind:[1599,1600]}
  assert.deepEqual(paint(phases),render(s,phases))
  layer.path.push([0,0])
  assert.equal(compilePainting(s,module),null)
  // 20,000 single-pixel runs per pose.
  layer.path=layer.path.slice(0,MAX_RUN_WORDS/40000+1)
  layer.coverage=Buffer.from(Array.from({length:40000},(_,i)=>i%2*255)).toString('base64')
  assert.equal(compilePainting(s,module),null)
})
test('raw span interpreter rejects malformed runs, clock indices, and pose tables',()=>{
  const e=new WebAssembly.Instance(module).exports
  const p=e.memory.grow(1)*65536
  const v=new Uint32Array(e.memory.buffer,p,16)
  const draw=()=>e.paint(p,2,p+8,4,p+24,2,p+32,4,p+48,2,0)
  const ok=[0,0,42,0,1,0,0,2,0,1,1,2,0,1]
  v.set(ok)
  assert.equal(draw(),1)
  assert.deepEqual([...v.slice(0,2)],[42,42])
  for(const [i,x] of [[3,1],[4,0],[5,1],[6,3],[7,3],[8,1],[10,0],[11,3],[13,0]]){
    v.set(ok)
    v[i]=x
    assert.equal(draw(),0)
  }
})
test('raw span interpreter validates all selected layers before changing pixels',()=>{
  const e=new WebAssembly.Instance(module).exports
  const p=e.memory.grow(1)*65536
  const pixels=new Uint32Array(e.memory.buffer,p,8)
  const layers=new Uint32Array(e.memory.buffer,p+32,8)
  const offsets=new Uint32Array(e.memory.buffer,p+64,4)
  const runs=new Uint32Array(e.memory.buffer,p+96,4)
  const inputs=new Uint32Array(e.memory.buffer,p+128,2)
  layers.set([42,0,1,0,99,2,1,0])
  offsets.set([0,1,1,2])
  runs.set([0,1,6,9])
  inputs.set([0,1])
  pixels.fill(77)
  assert.equal(e.paint(p,8,p+32,8,p+64,4,p+96,4,p+128,2,0),0)
  assert.deepEqual([...pixels],[77,77,77,77,77,77,77,77])

  runs[3]=7
  assert.equal(e.paint(p,8,p+32,8,p+64,4,p+96,4,p+128,2,0),1)
  assert.deepEqual([...pixels],[42,0,0,0,0,0,99,0])
  assert.equal(e.paint(p,8,p+32,8,p+64,4,p+96,4,p+128,2,2),1)
  assert.deepEqual([...pixels],[0,0,0,0,0,0,99,0])
})

test('compiling reads layer rectangles, never the canvas area',()=>{
  const sky={version:2,id:'sky',width:65537,height:65535,clocks:[],events:[],
    layers:[{kind:'plate',id:'ground',rect:[0,0,65537,65535],color:'#192c59'}]}
  assert.equal(bakeSamples(sky),65535)
  assert.equal(bakePainting(sky)[0].runs.length,2*65535)
  assert.equal(compilePainting(sky,module),null,'the Blood painter holds the whole canvas')
})
