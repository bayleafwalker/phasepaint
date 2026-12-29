import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compilePainting} from './painting.mjs'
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
