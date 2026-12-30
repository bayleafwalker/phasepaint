import test from 'node:test'
import assert from 'node:assert/strict'
import {openPanorama} from './index.mjs'
import {painting} from './painting.mjs'

const moving=[0,0,[0,0,20,3],[[0,0,2,1,6,3]]]
const cover=[-1,0,[0,0],[[1,0,0,0,24,16]]]
function fixture(alpha,amp=0){
  return openPanorama(new TextEncoder().encode('PN01'+JSON.stringify(['Moves',24,16,24,
    [['travel',12],['tint',27],['tide',13]],
    [[0xff0000,0x0000ff,0,0,255,1,0],[0xffff00,0x222222,0,16,alpha||255,-1,0]],
    [moving],[8,2,amp,1],alpha?[cover]:[]])))
}
test('moving out of a crop erases both old footprints unless covered',async()=>{
  for(const alpha of [0,254,255]){
    const s=fixture(alpha),v=await s.createRenderer(),ref=await s.createRenderer()
    const q={viewport:{x:0,y:0,width:8,height:16},outputWidth:8,outputHeight:16}
    for(const [sample,expected] of [[0,16],[6,4],[6,0],[0,4],[0,0]]){
      const req={...q,sample}
      const {pixels,rowsDrawn}=v.updatePanorama(req)
      assert.equal(rowsDrawn,alpha===255&&expected===4?0:expected)
      assert.deepEqual(pixels,ref.draw(req))
    }
    v.invalidate()
    assert.equal(v.updatePanorama(q).rowsDrawn,16)
    v.draw(q).fill(13)
    assert.deepEqual(v.updatePanorama(q).pixels,ref.draw(q))
    assert.throws(()=>v.updatePanorama({...q,sample:-1}))
    assert.equal(v.updatePanorama(q).rowsDrawn,0)
    v.close()
    assert.throws(()=>v.updatePanorama(q),/closed/)
  }
})
test('retained reflections and tint match uncached seeks, holds and camera changes',async()=>{
  for(const s of [fixture(254,4),openPanorama(painting())]){
    const ref=await s.createRenderer({spanCacheBytes:0}),v=await s.createRenderer()
    const {width,height,clocks}=s.info
    const holds=Object.fromEntries(clocks.filter(c=>c!=='tide').map(c=>[c,[1,7]]))
    for(let i=0;i<64;i++){
      const q={sample:i%9===0?(1n<<64n)-1n:BigInt(i),phases:i%16<10?holds:{},
        outputWidth:i<32?300:303,outputHeight:131,
        viewport:i<48?undefined:{x:0,y:height/2,width:width/2,height:height/2}}
      const {pixels}=v.updatePanorama(q)
      assert.deepEqual(pixels,ref.draw(q))
    }
  }
})

test('dense fallback retries after 15 frames and cancels on holds or seeks',async()=>{
  // The repeated knots leave a long still interval after one full-height move.
  const path=[0,0,...Array(23).fill([1,0]).flat()]
  const s=openPanorama(new TextEncoder().encode('PN01'+JSON.stringify(['Shift',8,8,24,
    [['move',24]],[[0xffffff,0xffffff,0,0,255,-1,0]],
    [[0,0,path,[[0,0,0,0,2,8]]]],null,[]])))
  const r=await s.createRenderer(),ref=await s.createRenderer()
  function frame(sample,expected,phases){
    const q={sample,phases}
    const {pixels,rowsDrawn}=r.updatePanorama(q)
    assert.equal(rowsDrawn,expected)
    assert.deepEqual(pixels,ref.draw(q))
  }
  frame(0,8)
  frame(1,8)
  for(let i=2;i<=16;i++)frame(i,8)
  frame(17,0)
  frame(0,8)
  frame(1,8)
  frame(2,0,{move:[1,24]})
  frame(0,8)
  frame(1,8)
  frame(12,0)
})
