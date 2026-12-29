import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {encodeTrack} from './schedule.mjs'
import {ensemble} from './ensemble.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const meta={width:3,height:1,hz:60,background:0xff000000}
const run=(ink,keys,overrides)=>encodeTrack({...meta,ink:0xff000000+ink,...overrides},keys)
const top=run(2,[[0,[]],[2,[1,3]],[4,[]]])
const lower=run(1,[[0,[0,3]],[1,[0,2]],[3,[2,3]]])
test('direct seek retains lower layers at independent page transitions',async()=>{
  const s=ensemble([lower,top],{pageKeys:2})
  assert.equal(s.nextChange(0),1n)
  assert.equal(s.nextChange(3),4n)
  assert.equal(s.nextChange(4),null)
  const r=s.renderer(life)
  for(const [sample,expected] of [[4,[0,0,1]],[1,[1,1,0]],[2,[1,2,2]],[3,[0,2,2]],[0,[1,1,1]],[2n**64n-1n,[0,0,1]]]){
    assert.deepEqual([...await r.draw(sample)].filter((_,i)=>!(i%4)),expected)
  }
  r.close()
  await assert.rejects(r.draw(0))
})
test('reject incompatible, malformed, excessive storage and work before drawing',()=>{
  assert.throws(()=>ensemble([]))
  assert.throws(()=>ensemble([lower,run(3,[[0,[]]],{width:4})]))
  assert.throws(()=>ensemble([lower,top.slice(0,-1)]))
  assert.throws(()=>ensemble(Array(65).fill(lower)))
  assert.throws(()=>ensemble([lower,top],{maxBytes:lower.length+top.length-1}))
  assert.throws(()=>ensemble([lower,top],{maxWrites:2}))
})
test('all 64 layers can turn independently without cross-product baking',async()=>{
  const s=ensemble(Array.from({length:64},(_,i)=>run(i+1,[[0,[]],[i+1,[1,2]]])))
  const r=s.renderer(life)
  for(const t of [64,7,30,1,0,63])assert.equal((await r.draw(t))[4],t)
  r.close()
})
test('a short final page uses its actual pose count',async()=>{
  const keys=[[0,[]],[1,[0,1]],[2,[1,2]],[3,[2,3]],[4,[0,3]]]
  const r=ensemble([run(9,keys)],{pageKeys:3}).renderer(life)
  assert.equal((await r.draw(4))[0],9)
  r.close()
})
