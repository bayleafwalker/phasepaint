const {test}=require('node:test')
const assert=require('node:assert/strict')
const {report}=require('./presentation.cjs')
const display=(ts,pid=1)=>({ts,name:'Display::FrameDisplayed',ph:'I',pid,tid:2})
const trace=[{name:'night-start',ts:20},display(0),display(14000),display(10000),display(25000),display(600020),{name:'night-stop',ts:600020}]
const valid={cpu:[.1,.2],palette:[.03,.04],upload:[.01,.01],intervals:[16,16],timer:true,gpu:[2]}
test('windowed display feedback stays separate from callback and draw rates',()=>{
  const result=report(trace,valid)
  assert.equal(result.compositorEventsPerSecond,5)
  assert.equal(result.submittedPerSecond,3.333)
  assert.equal(result.compositorIntervalsMs.max,11)
  assert.equal(result.physicalPresentation,null)
  assert.equal(report(trace,{...valid,gpu:[],timer:false}).asyncGpuMs,null)
})
test('unattributable or missing measurements cannot pass as a complete capture',()=>{
  assert.throws(()=>report(trace.slice(1),valid),/ambiguous/)
  assert.throws(()=>report([...trace,display(80,8)],valid),/Multiple compositor/)
  assert.throws(()=>report(trace.filter(x=>!x.pid),valid),/feedback/)
  assert.throws(()=>report(trace,{...valid,gpu:[]}),/timer/)
  assert.throws(()=>report(trace,{...valid,gpu:[NaN]}),/Invalid timing/)
  assert.throws(()=>report(trace,{...valid,cpu:[]}),/draws/)
})
