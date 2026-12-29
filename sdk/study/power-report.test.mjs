import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {orders,summarize} from './power-report.mjs'

test('each mode occupies every position once and follows every other mode once',()=>{
  const pairs=new Set()
  for(let i=0;i<6;i++) {
    assert.equal(new Set(orders.map(order=>order[i])).size,6)
    assert.equal(new Set(orders[i]).size,6)
    for(let j=1;j<6;j++)pairs.add(orders[i].slice(j-1,j+1).join('/'))
  }
  assert.equal(pairs.size,30)
})

test('all windows or no report',()=>{
  const rows=readFileSync(new URL('./power-windows.ndjson',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
  const report=summarize(rows)
  assert.equal(report.rainlight.paused.abovePaused.mean,0)
  assert.equal(report.coalglow.paused.samplesPerSecond.mean,0)
  assert.throws(()=>summarize(rows.slice(0,-1)))
  assert.throws(()=>summarize([...rows,rows[0]]))
  const video=rows.findIndex(r=>r.mode==='nvdec')
  for(const [i,change] of [[37,{wasm:'0'.repeat(64)}],[0,{edition:rows[37].edition}],
    [1,{mode:'canvas'}],[1,{seconds:2}],[1,{maxPollGapMs:101}],[1,{changes:0}],
    [2,{draws:241,late:-1}],[2,{watts:0}],[2,{decoder:null}],[2,{block:1,offset:540}],
    [video,{first:120,last:390,draws:270}],[video,{first:119}]]){
    assert.throws(()=>summarize(rows.map((r,j)=>i===j?{...r,...change}:r)),JSON.stringify(change))
  }
})
