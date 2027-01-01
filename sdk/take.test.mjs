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

test('dense and full performances return identical requests and deadlines on both sides of edits',()=>{
  const frames=Array.from({length:3600},(_,i)=>({ms:Math.round(i*1000/60),
    value:id=>id==='a'?[i,3600]:[65535-i,65536]}))
  const source={frames,channels:['a','b']}
  const encode=format=>compilePerformance(scene,source,{swell:'b',turn:'a'},
    {sample:27,outputWidth:33},format)
  const dense=encode('TD01'),full=encode('TK01')
  assert.equal(dense.length,86556)
  assert.equal(full.length,633616)
  const one=openTake(scene,dense),two=openTake(scene,full)
  dense.fill(0)
  const r={nextChange:q=>q.sample+9n}
  for(let i=3599;i>=0;i--){
    const us=frames[i].ms*1000
    assert.deepEqual(one.key(i),two.key(i))
    for(const t of [us,us?us-1:max]){
      assert.deepEqual(one.recordAt(t),two.recordAt(t))
      assert.equal(one.nextChange(r,t),two.nextChange(r,t))
    }
  }
  assert.throws(()=>encode('typo'))
})

test('dense two-track capture can exceed the old expanded byte limit',()=>{
  const source={frames:Array.from({length:65536},(_,ms)=>({ms,value:()=>[ms,65536]})),channels:['a']}
  const encode=format=>compilePerformance(scene,source,{turn:'a',swell:'a'},{sample:max-1n},format)
  assert.throws(()=>encode('TK01'))
  const take=openTake(scene,encode('TD01'))
  assert.equal(take.count,65536)
  assert.deepEqual(take.at(max).phases.turn,[65535,65536])
  assert.equal(take.at(max).sample,max)
  assert.equal(take.at(0).sample,max-1n)
})

import {requestCodec} from './media/record.mjs'
import {crc} from './media/index.mjs'

test('sparse 64-clock take fits when row storage exceeds 8 MiB',()=>{
  const clocks=Array.from({length:64},(_,i)=>'clock-'+i)
  const info={clocks,hz:144,width:32,height:32}
  const fixture={info,...requestCodec({...info,id:1,size:2},crc)}
  const phases=Object.fromEntries(clocks.slice(0,-1).map(id=>[id,[1,7]]))
  const source={channels:['signal'],frames:Array.from({length:65536},(_,ms)=>({
    ms,value:()=>[ms,65536]}))}
  const compile=format=>compilePerformance(fixture,source,{'clock-63':'signal'},{phases},format)
  assert.throws(()=>compile('TD01'))
  const wire=compile('auto')
  assert.equal(wire.length,20+3632+65535*18+64*4)
  assert.equal(String.fromCharCode(...wire.subarray(0,4)),'TC01')
  const take=openTake(fixture,wire)
  wire.fill(0)
  for(const ms of [65535,0,1,34567,65534,2]){
    const q=take.at(ms*1000)
    assert.deepEqual(q.phases['clock-63'],[ms,65536])
    assert.deepEqual(q.phases['clock-62'],[1,7])
    assert.equal(q.sample,BigInt(ms*144)/1000n)
    q.phases['clock-62'][0]=6
    q.viewport.x=8
    assert.equal(take.at(ms*1000).viewport.x,0)
  }
})

test('layout selection evaluates signals once, isolates scores and preserves key boundaries',()=>{
  const frames=Array.from({length:120},(_,ms)=>({ms,value:id=>{
    calls++
    return id==='signal'?[ms,121]:[Math.floor(ms/10),12]
  }}))
  let calls=0
  const compile=format=>compilePerformance(scene,{channels:['signal','slow'],frames},
    {swell:'slow',turn:'signal'},{sample:33},format)
  const wire=compile(bytes=>{
    const sparse=bytes[1]===67
    bytes.fill(0)
    return sparse?3:2
  })
  assert.equal(calls,240)
  assert.deepEqual(wire,compile('TD01'))
  const sparse=compile('TC01')
  assert.deepEqual(compile('auto'),sparse)
  assert.deepEqual(compile(()=>0),sparse)
  for(const score of [NaN,-1,1.1,Infinity,'0'])assert.throws(()=>compile(()=>score))
  const a=openTake(scene,wire),b=openTake(scene,sparse)
  const r={nextChange:q=>q.sample+1n}
  for(let i=119;i>=0;i--){
    assert.deepEqual(a.key(i),b.key(i))
    for(const us of [i*1000,i?i*1000-1:max]){
      assert.deepEqual(a.recordAt(us),b.recordAt(us))
      assert.equal(a.nextChange(r,us),b.nextChange(r,us))
    }
  }
})

test('TM01 preserves exact time and rejects a different future, malformed data and unsafe numbers',async()=>{
  const {saveTakeMark,restoreTakeMark}=await import('./take.mjs')
  const make=sample=>compileTake(scene,[{us:0,request:{}},{us:7000,request:{sample}}])
  const wire=make(42n),other=make(43n)
  assert.deepEqual(openTake(scene,wire).at(6999),openTake(scene,other).at(6999))
  assert.notDeepEqual(openTake(scene,wire).at(7000),openTake(scene,other).at(7000))
  for(const us of [0n,6999n,max]){
    const mark=await saveTakeMark(wire,us)
    assert.equal(mark.length,48)
    assert.equal(await restoreTakeMark(wire,mark),us)
    await assert.rejects(restoreTakeMark(other,mark),/different recording/)
    await assert.rejects(restoreTakeMark(wire,mark.slice(1)))
    await assert.rejects(restoreTakeMark(wire,new Uint8Array(49)))
    for(let i=0;i<mark.length;i++){
      const changed=mark.slice()
      changed[i]^=1
      await assert.rejects(restoreTakeMark(wire,changed))
    }
    const pending=restoreTakeMark(wire,mark)
    mark.fill(0)
    assert.equal(await pending,us)
  }
  for(const bad of [-1n,max+1n,1.5,2**53,'1',null])await assert.rejects(saveTakeMark(wire,bad))
})
