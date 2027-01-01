import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkSheet, demo, evaluate, grade, plan} from './benchmark.mjs'
import {answer} from './study/oracle.mjs'

const config={seed:'frozen-5',models:['one','two'],budget:1,secondsPerAttempt:20}
const deck=plan(config)
const attempts=deck.map(({sheet})=>({id:sheet.id,attempt:1,source:sheet.source,seconds:1,usd:0}))

test('fresh blind sheets are reproducible, matched and limited to the brief and inputs',()=>{
  assert.equal(deck.length,24)
  assert.deepEqual(plan(config),deck)
  assert.notDeepEqual(plan({...config,seed:'other'}).map(t=>t.arm),deck.map(t=>t.arm))
  for(const {sheet,task} of deck) {
    assert.equal(checkSheet(config,sheet),true)
    assert.deepEqual(sheet.source,deck.find(t=>t.task===task).sheet.source)
    assert.deepEqual(Object.keys(sheet).sort(),['brief','budget','id','kind','secondsPerAttempt','source'])
    assert.throws(()=>checkSheet(config,{...sheet,expected:answer(task)}),/leaking/)
    assert.throws(()=>checkSheet(config,{...sheet,source:answer(task)}),/modified/)
  }
})

test('independent gate observations expose a perfect synchronized false positive',()=>{
  const {source}=deck.find(t=>t.task==='canal').sheet
  const {accepted,diagnostics}=grade('canal',source)
  assert.equal(accepted,false)
  assert.equal(diagnostics.synchronizedMismatches,0)
  assert.equal(diagnostics.mismatches,56)
  const fixed=answer('canal')
  assert.equal(grade('canal',fixed).accepted,true)
  fixed.layers[0].color='#ff0000'
  const bad=grade('canal',fixed)
  assert.equal(bad.accepted,false)
  assert.equal(bad.unintended,true)
  assert.ok(bad.diagnostics.unintendedPixels>0)
  fixed.layers[0].color=source.layers[0].color
  fixed.events[0].start=[0,8]
  const silent=grade('canal',fixed)
  assert.equal(silent.diagnostics.mismatches,0)
  assert.equal(silent.unintended,true)
  assert.equal(silent.accepted,false)
})

test('every view and all four descriptions must agree, unrelated overlays stay fixed',()=>{
  const source=answer('dispatch')
  const result=grade('dispatch',source)
  assert.equal(result.accepted,true)
  assert.equal(result.diagnostics.views,3)
  assert.equal(result.diagnostics.routes.length,4)
  source.cues[1].items.find(o=>o.id==='hold').reverse=true
  assert.equal(grade('dispatch',source).unintended,true)
  assert.equal(grade('dispatch',source).accepted,false)
  assert.equal(grade('dispatch',null).accepted,false)
})

test('reject budget drift, forged decisions, hidden retries and missing trials',()=>{
  assert.throws(()=>evaluate({...config,budget:2},attempts),/budget/)
  assert.throws(()=>evaluate(config,attempts.slice(1)),/Incomplete/)
  for(const patch of [{accepted:true},{preferred:true},{budget:20},{seconds:-1},{usd:-1},{attempt:2}]) {
    assert.throws(()=>evaluate(config,[{...attempts[0],...patch},...attempts.slice(1)]))
  }
  const clock=plan({...config,budget:2}).find(t=>t.task==='canal')
  const row={...attempts[0],id:clock.sheet.id,source:answer('canal')}
  // Complete the other cells so a missing trial cannot mask the extra attempt.
  const matrix=plan({...config,budget:2}).flatMap(({sheet})=>[1,2].map(attempt=>
    ({...row,id:sheet.id,attempt,source:sheet.id===row.id?row.source:null})))
  assert.throws(()=>evaluate({...config,budget:2},matrix),/after success/)
  const expired=attempts.map((r,i)=>deck[i].task==='canal'?{...r,source:answer('canal'),seconds:21}:r)
  const report=evaluate(config,expired)
  assert.equal(report.trace.filter(t=>t.timeout).length,8)
  assert.equal(report.rows.filter(r=>r.accepted).length,0)
})

test('scripted controls run paired trials and recover real editable sources across CLI sessions',()=>{
  const report=demo()
  assert.equal(report.synthetic,true)
  assert.equal(report.rows.length,24)
  assert.equal(report.trace.length,33)
  assert.ok(report.trace.every(t=>t.seconds>0))
  assert.equal(report.trace.filter(t=>t.editable).length,8)
  assert.equal(report.gaps[0].first.reduction,1)
  assert.equal(report.gaps[0].eventual.reduction,1/3)
  assert.ok(report.summary.every(r=>!r.preferred.measured&&!r.understood.measured&&!r.resumed.measured))
})
