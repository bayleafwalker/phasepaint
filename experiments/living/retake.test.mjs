import {test} from 'node:test'
import assert from 'node:assert/strict'
import {insertHold,frameAt} from './direction.mjs'
const scene={id:'inlet',clocks:[{id:'tide'},{id:'wind'}]}
const take={version:1,scene:'inlet',hash:'abc',clocks:['tide','wind'],
  frames:[[0,1,7,0,1],[9,2,7,2,3],[35,3,7,1,3]]}
const ratios=[[4294967294,4294967295],[0,9]]
test('insertions at keys, interior holds and the end preserve the full original timeline',()=>{
  const snapshot=structuredClone(take)
  for(let at=0;at<=35;at++){
    const edited=insertHold(take,scene,'abc',at,7,ratios)
    assert.equal(edited.frames.at(-1)[0],42)
    for(let ms=0;ms<=42;ms++){
      const expected=ms<at?frameAt(take,ms):ms>=at+7?frameAt(take,ms-7):
        {tide:[4294967294n,4294967295n],wind:[0n,9n]}
      assert.deepEqual(frameAt(edited,ms),expected)
    }
    edited.frames[0][1]=0
    assert.deepEqual(take,snapshot)
  }
})
test('retakes reject stale scenes, invalid inputs and timeline overflow without partial changes',()=>{
  const snapshot=structuredClone(take)
  for(const [at,len,phases] of [[-1,2],[36,2],[0,0],[1.5,2],[1,3600000],[0,1,[]],
    [0,1,[[1,1],[0,1]]],[0,1,[[1,2],[1,4294967296]]],[0,1,[[0,2],[0,null]]]])
    assert.throws(()=>insertHold(take,scene,'abc',at,len,phases??ratios))
  assert.throws(()=>insertHold(take,scene,'stale',0,1,ratios),/matching/)
  const full={...take,frames:Array.from({length:36000},(_,i)=>[i,0,1,0,1])}
  assert.throws(()=>insertHold(full,scene,'abc',0,1,ratios),/length/)
  assert.deepEqual(take,snapshot)
})
