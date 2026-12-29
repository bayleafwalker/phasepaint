import test from 'node:test'
import assert from 'node:assert/strict'
import {timeline,shotAt,serializeShot,readShot,shotLimit,holdLimit} from './shots.mjs'

const spec={pack:'fixture',cameras:[-5,0,5],width:101,height:55,hz:12,frames:12,stride:4,weather:'snow'}
const a={slot:0,x:0,y:54,zoom:1,ms:1000,curve:'linear',time:'toNext',t:10}
const b={slot:2,x:100,y:0,zoom:7,ms:500,curve:'hold',time:'reverse',t:2}
test('integer phase, reverse, easing and last-to-first are seekable',()=>{
  const keys=timeline([a,b],spec)
  const at=t=>shotAt(keys,t,spec)
  assert.deepEqual(at(500),{i:0,at:500,slot:1,x:50,y:27,zoom:4,t:0})
  assert.equal(at(999).t,1)
  assert.equal(at(1000).t,2)
  assert.equal(at(1083).t,2)
  assert.equal(at(1084).t,1)
  assert.equal(at(1250).t,11)
  assert.equal(at(1499).x,100)
  assert.deepEqual(at(1500),at(0))
  assert.deepEqual(at(String(1500n*10n**36n+500n)),at(500))
  const line=timeline([{...a,time:'run',curve:'ease'},b],spec)
  assert.equal(shotAt(line,250,spec).x,16)
  assert.equal(shotAt(line,250,spec).t,1)
})

test('long holds and large times use integer products, without a running origin',()=>{
  const line=timeline([{...a,ms:holdLimit,curve:'ease',time:'hold'},b],spec)
  assert.equal(shotAt(line,holdLimit/2,spec).x,50)
  assert.equal(shotAt(line,holdLimit-1,spec).t,10)
  assert.equal(shotAt(line,holdLimit,spec).t,2)
  for(const time of [-1,-1n,1.5,NaN,Number.MAX_SAFE_INTEGER+1,'1.2','1e9','9'.repeat(49)])
    assert.throws(()=>shotAt(line,time,spec))
})

test('saved shot is bound to the profile, valid playhead and key data',async()=>{
  const line=timeline([a,b],spec)
  const text=await serializeShot(line,1444,spec)
  assert.deepEqual(await readShot(text,spec),{line,at:1444})
  for(const key of [{pack:'other'},{stride:8},{cameras:[-3,0,3]}])
    await assert.rejects(readShot(text,{...spec,...key}),/matching/)
  const bad=JSON.parse(text)
  bad.keys[0].t=1
  await assert.rejects(readShot(JSON.stringify(bad),spec),/Damaged/)
  bad.at=1500
  await assert.rejects(readShot(JSON.stringify(bad),spec),/Playhead/)
  for(const change of [{slot:3},{t:-1},{x:101},{y:55},{zoom:9},{ms:0},{ms:holdLimit+1},
                       {ms:.5},{time:'other'},{curve:'unknown'},{label:'extra'}])
    assert.throws(()=>timeline([{...a,...change}],spec),/Invalid/)
  assert.throws(()=>timeline([],spec))
  assert.throws(()=>timeline(Array(shotLimit+1).fill(a),spec))
})
