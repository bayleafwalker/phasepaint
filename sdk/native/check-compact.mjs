import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {open} from '../core.mjs'
const read=path=>readFileSync(new URL(path,import.meta.url))
const indexed=read('../../web/runtime.wasm')
for(const file of ['../../blood-native/packs/demo.qfp.gz','../../experiments/living/lifeblood/packs/north-mole.qfp.gz']){
  const input=read(file)
  const maxPixels=137*55
  const normal=await open(input,{indexed})
  const oracle=await normal.createRenderer()
  const scene=await open(input,{indexed,limits:{maxPixels}})
  const memory=scene.info.memory
  const views=[await scene.createRenderer()]
  const first=memory.linearBytes
  const q={sample:331n,outputWidth:137,outputHeight:55}
  const before=views[0].draw(q)
  for(let i=1;i<16;i++)views.push(await scene.createRenderer())
  const peak=memory.linearBytes
  assert.equal(memory.slots,16)
  if(scene.info.format==='QFP1')assert.ok(peak>first)
  else assert.equal(peak,first)
  assert.ok(peak-first<=15*(12*maxPixels+1024+64)+65536)
  assert.deepEqual(views[0].draw(q),before)
  for(let pass=0;pass<4;pass++){
    for(let i=0;i<16;i++){
      const request={...q,sample:BigInt(pass*67+i),viewport:{x:i*15,y:pass*8,width:1351,height:511}}
      const expected=oracle.draw(request)
      const actual=views[i].draw(request)
      assert.deepEqual(actual,expected)
    }
    for(let i=0;i<16;i+=2){
      views[i].close()
      views[i].close()
      assert.throws(()=>views[i].draw(q))
    }
    for(let i=0;i<16;i+=2)views[i]=await scene.createRenderer()
    assert.equal(memory.slots,16)
    assert.equal(memory.linearBytes,peak)
  }
  scene.close()
  await assert.rejects(scene.createRenderer())
  for(const view of views){
    assert.deepEqual(view.draw(q),before)
    view.close()
  }
  console.log({first,peak,views:memory.slots,full:normal.info.memory.linearBytes})
  oracle.close()
  normal.close()
}
