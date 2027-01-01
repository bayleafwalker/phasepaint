import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {packMedia} from './media/index.mjs'
import {openEdition} from './request.mjs'
import {compileTake,openTake} from './take.mjs'

const read=name=>readFileSync(new URL('../experiments/living/lifeblood/'+name,import.meta.url))
const scene=await openEdition(await packMedia(read('programs/north-mole.qfp.gz'),
  {clocks:['turn','swell']}),{life:read('life.wasm')})
const max=2n**64n-1n

test('1001 edits preserve continuous sample time, phase release and late seeks',()=>{
  const keys=Array.from({length:1001},(_,i)=>({us:i*1000,request:i===0?{sample:10n}:
    i%2?{phases:{turn:[2,5]}}:{}}))
  const wire=compileTake(scene,keys)
  const take=openTake(scene,wire)
  wire.fill(0)
  assert.equal(take.at(1000000).sample,154n)
  assert.equal(take.at(6944).sample,10n)
  assert.equal(take.at(6945).sample,11n)
  assert.deepEqual(take.at(1000).phases.turn,[2,5])
  assert.equal(take.at(2000).phases.turn,undefined)
  take.at(1000).phases.turn[0]=0
  assert.deepEqual(take.at(1000).phases.turn,[2,5])
  assert.equal(take.at(max).sample,10n+max*144n/1000000n)
  for(const us of [-1,0.5,max+1n,Number.MAX_SAFE_INTEGER+1,'0'])assert.throws(()=>take.at(us))
})

test('key limits, rate bounds and invalid authorship reject',()=>{
  const k={us:0,request:{}}
  for(const keys of [[],[k,k],[{...k,us:1}],[k,{...k,us:max+1n}],Array(65537).fill(k),
    [{us:0,request:{sample:-1}}],[{us:0,request:{phases:{bad:[0,1]}}}]]){
    assert.throws(()=>compileTake(scene,keys))
  }
  for(const hz of [0,1e6+1,1.5])assert.throws(()=>compileTake({...scene,info:{hz}},[k]))
  assert.throws(()=>openTake(scene,new Uint8Array(8*1024*1024+1)))
})

test('deadlines preserve sub-sample credit, respect key boundaries, and end at u64',()=>{
  const take=openTake(scene,compileTake(scene,[{us:0,request:{}},{us:5000,request:{}},
    {us:11000,request:{sample:max-1n}},{us:max,request:{sample:0n}}]))
  const next={nextChange:(q,events)=>events&&q.sample<max?q.sample+1n:null}
  assert.equal(take.nextChange(next,0),5000n)
  assert.equal(take.nextChange(next,5001),6945n)
  assert.equal(take.nextChange(next,5001,false),11000n)
  assert.equal(take.nextChange(next,6945),11000n)
  assert.equal(take.nextChange(next,11000),17945n)
  assert.equal(take.nextChange(next,17945),max)
  assert.equal(take.nextChange(next,max),null)
  assert.equal(take.at(max-1n).sample,max)
  assert.equal(take.at(max).sample,0n)
})

import {compilePerformance} from './take.mjs'
import {performanceSource} from '../experiments/living/performance.mjs'
import {initial,encode} from '../experiments/living/treetuber/driver.mjs'

test('recorded holds leave other clocks free for an hour at the target rate',()=>{
  const source=performanceSource(JSON.stringify({version:1,scene:'stage',hash:'a'.repeat(64),
    clocks:['voice'],frames:[[0,1,3],[7,1,3],[11,2,5],[3600000,2,5]]}))
  const wire=compilePerformance(scene,source,{turn:'voice'},{sample:8,outputWidth:32})
  const take=openTake(scene,wire)
  assert.equal(wire.length,256)
  assert.equal(take.count,2)
  assert.deepEqual(take.at(10999).phases.turn,[1,3])
  assert.deepEqual(take.at(11000).phases.turn,[2,5])
  assert.equal(take.at(11000).phases.swell,undefined)
  assert.equal(take.at(13889).sample,10n)
  assert.equal(take.at(3600000000).sample,518408n)
  assert.equal(take.at(3600000000).outputWidth,32)
  for(const map of [{},{turn:'bad'},{bad:'voice'},[]])
    assert.throws(()=>compilePerformance(scene,source,map))
  assert.throws(()=>compilePerformance(scene,source,{turn:'voice'},{phases:{turn:[1,5]}}))
  assert.throws(()=>compilePerformance(scene,{...source,frames:source.frames.toReversed()},{turn:'voice'}))
})

test('TreeTuber capture keeps the last rounded signal and a separate pinned clock',()=>{
  const source=performanceSource(encode([0,.0001,.02].map((t,i)=>({...initial(),time:1+t,voice:i/2}))))
  const take=openTake(scene,compilePerformance(scene,source,{swell:'voice'},{phases:{turn:[1,3]}}))
  assert.deepEqual(take.at(19999).phases.swell,[32768,65536])
  assert.deepEqual(take.at(20000).phases.swell,[65535,65536])
  assert.deepEqual(take.at(20000).phases.turn,[1,3])
})
