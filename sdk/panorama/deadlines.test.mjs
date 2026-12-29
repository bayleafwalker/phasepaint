import test from 'node:test'
import assert from 'node:assert/strict'
import {open} from '../core.mjs'
import {openPanorama} from './index.mjs'

const sample=(x,y,width=1,height=1)=>({viewport:{x,y,width,height},outputWidth:width,outputHeight:height})
function media({period=96,amp=0,path=[0,0,4,0],offset=0,paint=-1,overlay=false}={}){
  const layers=[[0,offset,path,[[0,0,2,2,4,4]]]]
  return new TextEncoder().encode('PN01'+JSON.stringify(['Deadline',24,16,30,
    [['travel',period],['tint',1023],['ripples',13]],
    [[0xff0000,0x0000ff,0,0,255,paint,0]],
    overlay?[]:layers,[8,2,amp,1],overlay?layers:[]]))
}

async function verify(renderer,view,n,start=0n){
  let wake=start,held,count=0
  for(let i=0;i<n;i++){
    const sample=start+BigInt(i),q={...view,sample}
    const frame=renderer.draw(q)
    if(sample===wake){
      count++
      held=frame.slice()
      wake=renderer.nextChange(q)
      if(wake!==null)assert(wake>sample&&wake<1n<<64n)
    }else assert.deepEqual(frame,held,'missed change at '+sample)
  }
  return count
}
test('off-view source enters a reflection while the empty crop sleeps',async()=>{
  const scene=await open(media()),r=await scene.createRenderer()
  const dry=sample(18,12),wet=sample(4,12)
  assert.equal(r.nextChange(dry),null)
  assert.equal(r.nextChange(wet),12n)
  assert.equal(r.nextChange({...wet,phases:{travel:[1,3]}}),null)
  assert.equal(await verify(r,wet,96),9)
  assert.equal(await verify(r,dry,96),1)
  assert.equal(r.nextChange({...wet,sample:(1n<<64n)-2n,phases:{travel:[1,2]}}),null)
  const overlay=await openPanorama(media({overlay:true})).createRenderer()
  assert.equal(overlay.nextChange(wet),null)
  assert.equal(overlay.nextChange(sample(4,3)),12n)
  assert.throws(()=>r.nextChange({...wet,phases:{nope:[1,2]}}))
  assert.throws(()=>r.nextChange(sample(30,0)))
  r.close()
  assert.throws(()=>r.nextChange(wet))
})
test('unseen reflected material, changing displacement and viewport lattice',async()=>{
  const r=await openPanorama(media({path:[0,0],amp:4,paint:1})).createRenderer()
  const held={tint:[0,1]},flat={ripples:[0,1]}
  assert.equal(r.nextChange({...sample(2,2),phases:held}),null)
  assert.equal(r.nextChange({...sample(2,12),phases:flat}),3n)
  assert.equal(r.nextChange({...sample(7,12),phases:held}),1n)
  const wide=sample(0,0,24,8)
  assert.equal(r.nextChange({...wide,outputWidth:1}),null)
  assert.equal(r.nextChange(wide),3n)
  assert.equal(r.nextChange({...wide,outputHeight:1}),null)
  assert.equal(r.nextChange({...wide,outputWidth:1,outputHeight:1}),null)
  await verify(r,{...sample(0,12,10,2),phases:flat},2046)
  await verify(r,{...sample(0,12,10,2),phases:held},130)
})
test('odd periods, skipped path knots, signed interpolation and the last u64 sample',async()=>{
  for(const period of [1,2,3,7,37,240,10000000]){
    const r=await openPanorama(media({period,path:[0,0,8,2,4,-1,4,-1,-1,0],offset:23})).createRenderer()
    const v={...sample(0,0,20,16),outputWidth:13,outputHeight:11}
    await verify(r,v,500)
    await verify(r,v,500,(1n<<64n)-500n)
  }
})
