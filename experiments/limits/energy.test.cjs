const assert=require('node:assert/strict')
const test=require('node:test')
const {windowEnergy,validate,summarize}=require('./energy.cjs')

// A 10 Hz counter with 10 ms duplicate reads and an exact 100 W load.
const reads=Array.from({length:350},(_,i)=>[i*1e7,i*1e7+1000,Math.floor(i/10)*10000])
const integrate=rows=>windowEnergy(rows,0,3500000000)
test('energy uses distinct counter endpoints and their observed time span',()=>{
  const sample=integrate(reads)
  assert.equal(sample.watts,100)
  assert.equal(sample.millijoules,330000)
  assert.equal(sample.milliseconds,3300)
  assert.equal(sample.changes,34)
  assert.equal(sample.reads,350)
  assert.throws(()=>integrate([]),/frozen/)
  assert.throws(()=>integrate(reads.map(([start,end])=>[start,end,1])),/frozen/)
  assert.throws(()=>integrate(reads.filter((_,i)=>i<170||i>=185)),/gap/)
  assert.throws(()=>integrate([...reads.slice(0,200),[2010000000,2010000100,0]]),/reset/)
})
test('content controls reject dropped workloads and an active paused baseline',()=>{
  const start={visible:true,submitted:2,draws:0,load:0,paused:true,stride:20}
  assert.equal(validate('p',start,start),0)
  assert.throws(()=>validate('p',start,{...start,submitted:3}),/submission/)
  const dense={...start,load:8,paused:false}
  assert.equal(validate('d',dense,{...dense,submitted:12,draws:80}),10)
  assert.throws(()=>validate('d',dense,{...dense,submitted:12,draws:79}))
  assert.throws(()=>validate('d',dense,start),/interrupted/)
})
test('summary uses within-block differences even when baseline drifts',()=>{
  const trials=['pmd','dmp','mdp','pdm','dpm','mpd'].map((order,i)=>({
    order,paused:{watts:20+i,perSecond:0},moving:{watts:70+i,perSecond:140},
    dense:{watts:100+i,perSecond:100}
  }))
  const s=summarize(trials)
  assert.equal(s.moving.abovePausedWatts.mean,50)
  assert.equal(s.moving.abovePausedWatts.sd,0)
  assert.equal(s.dense.aboveMovingWatts.mean,30)
  assert.throws(()=>summarize(trials.slice(1)))
})
test('published totals agree with counter differences, time and draw counts',()=>{
  const results=require('./energy.json')
  assert.deepEqual(results.summary,summarize(results.blocks))
  for(const block of results.blocks)for(const state of ['paused','moving','dense']){
    const row=block[state]
    assert.ok(row.milliseconds>=2500&&row.changes>=10&&row.maxPollGapMs<=100)
    assert.ok(Math.abs(row.windowMs-row.startOffsetMs-row.endOffsetMs-row.milliseconds)<.003)
    assert.ok(Math.abs(row.millijoules/row.milliseconds-row.watts)<.002)
    assert.ok(Math.abs(row.submissions*1000/row.windowMs-row.perSecond)<.002)
    assert.equal(row.submissions===0,state==='paused')
  }
})
