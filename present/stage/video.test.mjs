import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compare,verifyAnimation,holds} from './video.mjs'

test('the lossless control rejects one changed channel and a truncated clip',()=>{
  const a=Buffer.from([1,2,3,4,5,6])
  assert.deepEqual(compare(a,a,true),{maxDelta:0,rgbPSNR:null})
  const b=a.slice(0,5)
  assert.throws(()=>compare(a,b,false),/length/)
  const c=Buffer.from(a)
  c[4]++
  assert.throws(()=>compare(a,c,true),/mismatch/)
  assert.deepEqual(compare(a,c,false),{maxDelta:1,rgbPSNR:55.91})
})

test('a coalesced animation must preserve pixels, duration and frame edges',()=>{
  const a=Buffer.from([1,1,1,2,2,2]),b=Buffer.from([1,2])
  assert.deepEqual(verifyAnimation(a,b,1,[125,125]),{ms:250,edgeMs:0,pages:2})
  assert.throws(()=>verifyAnimation(a,b,1,[125,120]),/duration/)
  assert.throws(()=>verifyAnimation(a,b,1,[130,120]),/drift/)
  assert.throws(()=>verifyAnimation(a,b,1,[83,167]),/Changed/)
  assert.throws(()=>verifyAnimation(a,b,1,[250,0]),/timing/)
})

test('144 source intervals round to one second with no cumulative timing error',()=>{
  const time=holds(Array.from({length:145},(_,i)=>i),144)
  assert.equal(time.reduce((a,b)=>a+b),1000)
  assert.equal(time.filter(ms=>ms===6).length,8)
  assert.deepEqual(holds([0,72,81,144],144),[500,63,437])
  assert.throws(()=>holds([0,30,30],144),/Invalid/)
  assert.throws(()=>holds([0,1],3600),/Invalid/)
})
