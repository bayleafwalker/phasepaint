import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {checkBoard,names,followUp,grade,expected,sheet} from './panel.mjs'
import {evaluate} from './trial.mjs'
import {parse} from './session.mjs'

test('the counts hide clock mistakes on every synchronized frame',()=>{
  assert.equal(new Set([...names,...followUp]).size,12)
  const layouts=new Set()
  for(const name of [...names,...followUp]) {
    checkBoard(name)
    const source=sheet(name).source
    const layout=JSON.stringify(source.layers)
    assert.ok(!layouts.has(layout))
    layouts.add(layout)
    const changes=expected(name)
    const result=grade(name,source)
    assert.equal(result.diagonal,0)
    assert.equal(result.mismatches,changes.length?12:0)
    assert.equal(result.accepted,!changes.length)
    for(const {id,value} of changes) source.layers.find(l=>l.id===id).clock=value
    assert.deepEqual(grade(name,source),{accepted:true,mismatches:0,diagonal:0})
    source.id='unintended'
    assert.equal(grade(name,source).accepted,false)
  }
})

test('only ownership, rendering and bounded clock answers can reach the session',async()=>{
  for(const attempt of ['{}','{"submit":[{"id":"fir","clock":"signal","field":"color"}]}',
    '{"inspect":[4,3],"project":"elsewhere"}','{"render":"loop"}','{"history":"accept"}',
    '{"submit":[{"id":"a","clock":"wind"},{"id":"a","clock":"signal"}]}','not JSON'])
    assert.equal(parse(attempt),null)
  await assert.rejects(evaluate(null),/offline diagnostic/)
  assert.throws(()=>parse('<think>bogus</think>{}'),/final JSON/)
})

for(const file of ['receipts','batch']) test('offline playback matches supplied observations, graded edits and errors for '+file,async()=>{
  const data=JSON.parse(readFileSync(new URL(file+'.json',import.meta.url)))
  const result=await evaluate(data)
  assert.deepEqual(result,data)
  const row=data.trials[0]
  row.trace[0].request='broken'
  await assert.rejects(evaluate(data),/Request or observation changed/)
})
