import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {run} from '../index.mjs'
import {digest} from '../store.mjs'
import {heldOut,training,trials} from './fixtures.mjs'
import {observe,rank,schedule,train} from './ranker.mjs'

// This module only writes generated fixtures into a disposable Studio. No
// ranker output is ever sent to an editor. The scripted fixture author owns
// both alternatives and the independent reference drawing.
async function record({work,variant,source,subjects,fixes,rejected,reference}) {
  const project=work+'-'+variant
  const {revision,digest:base}=await run('open',{project,kind:'painting',source})
  const handle={project,revision,digest:base}
  const intent=JSON.stringify(subjects)
  for(const [action,operations] of [['reject',rejected],['accept',fixes]]) {
    if(!operations.length) continue
    const {proposal}=await run('edit',{...handle,intent,operations,protect:['night','edge']})
    await run('history',{...handle,proposal,action,actor:'synthetic',
      reason:action==='accept'?'Restore the authored study':'Preserve the intended gesture'})
  }
  const corpus=await run('export',{project,format:'corpus'})
  assert.deepEqual(corpus.versions.at(-1).source,reference)
  assert.equal(corpus.versions.length,fixes.length?2:1)
  const {proposals,versions}=corpus
  const original=versions[0].source
  // Observe only the original and the direction common to both proposals.
  const brief=JSON.parse(proposals[0].details.intent)
  const observations=observe(original,brief)
  for(const p of proposals) {
    assert.equal(p.details.intent,intent)
    assert.equal(p.decision.actor,'synthetic')
    assert.equal(p.digest,digest(original))
    assert.equal(p.details.candidateDigest,digest(p.source))
    assert.ok(p.details.evidence.comparisons[0].changedFrames>0)
  }
  const chosen=proposals.find(p=>p.decision.action==='accept')
  assert.equal(proposals.filter(p=>p.decision.action==='reject').length,1)
  assert.deepEqual(chosen?.details.operations??[],fixes)
  // Strip proposal values, reasons and evidence before passing labels along.
  const accepted=(chosen?.details.operations??[]).map(({id,field})=>({id,field}))
  const fingerprint=digest({...original,id:'study',layers:original.layers.map((l,i)=>({...l,id:String(i)}))})
  return {work,variant,fingerprint,observations,accepted}
}

export function assertDisjoint(trainCases,testCases) {
  const works=new Set(trainCases.map(r=>r.work))
  const seen=new Set(trainCases.map(r=>r.fingerprint))
  for(const sample of testCases) {
    assert.ok(!works.has(sample.work),'Work appears on both sides')
    assert.ok(!seen.has(sample.fingerprint),'Renamed source appears on both sides')
  }
}

function biggestMotion(observations) {
  return observations.filter(row=>!row.unobserved)
    .sort((a,b)=>b.pixels.peak-a.pixels.peak).slice(0,3)
    .map(({id})=>({operation:{op:'set',id,field:'path'}}))
}

export function evaluate(cases,suggest) {
  const totals={repairs:0,top1:0,top3:0,regions:0,suggestions:0,falseAlarms:0,
    accents:0,accentAlarms:0,clean:0,cleanAlarms:0}
  const failures=[]
  for(const {work,variant,accepted,observations} of cases) {
    const picks=suggest(observations).map(({operation})=>operation)
    assert.ok(picks.length<=3 && new Set(picks.map(r=>r.id)).size===picks.length)
    const misses=[],alarms=[]
    totals.suggestions+=picks.length
    if(!accepted.length) {
      totals.clean++
      if(picks.length) totals.cleanAlarms++
    }
    for(const {id,field} of accepted) {
      const index=picks.findIndex(p=>p.id===id)
      totals.repairs++
      if(index!==-1) totals.regions++
      if(index!==-1 && picks[index].field===field) {
        totals.top3++
        if(index===0) totals.top1++
      } else misses.push(id+'.'+field)
    }
    for(const row of observations) if(!accepted.some(p=>p.id===row.id)) {
      const accent=row.intent?.pulse===1
      if(accent) totals.accents++
      if(picks.some(p=>p.id===row.id)) {
        totals.falseAlarms++
        if(accent) totals.accentAlarms++
        alarms.push(row.id)
      }
    }
    if(misses.length||alarms.length) failures.push({work,variant,misses,alarms})
  }
  return {totals,failures}
}

async function collect(works) {
  const cases=[]
  for(const work of works) for(const trial of trials(work)) cases.push(await record(trial))
  return cases
}

// Repeat the held-out observations after fitting, without opening new Studio
// projects or changing the thresholds. Alternate order to limit warmup bias.
function followUp(model,tests,directed) {
  const panel=heldOut.flatMap(trials)
  assert.deepEqual(panel.map(t=>[t.work,t.variant]),tests.map(t=>[t.work,t.variant]))
  const runs={}
  for(const sampling of ['fixed','boundaries']) {
    let samples=0,renders=0
    for(const {source,subjects} of panel) {
      const n=schedule(source,sampling).flat().length
      samples+=n
      renders+=n*(subjects.length+1)
    }
    runs[sampling]={samples,renders,ms:[]}
  }
  for(let i=0;i<4;i++) {
    for(const sampling of i%2 ? ['boundaries','fixed'] : ['fixed','boundaries']) {
      const start=performance.now()
      const results=panel.map(({source,subjects})=>rank(model,observe(source,subjects,{sampling})))
      const elapsed=performance.now()-start
      const run=runs[sampling]
      run.ms.push(Math.round(elapsed))
      let j=0
      const metrics=evaluate(tests,()=>results[j++])
      if(sampling==='fixed') assert.deepEqual(metrics,directed)
      if(run.metrics) assert.deepEqual(metrics,run.metrics)
      run.metrics=metrics
    }
  }
  for(const run of Object.values(runs)) {
    const [,low,high]=run.ms.slice().sort((a,b)=>a-b)
    run.medianMs=(low+high)/2
  }
  delete runs.fixed.metrics
  return runs
}

async function study(mode) {
  const trainingCases=await collect(training)
  const model=train(trainingCases)
  if(mode==='fit') return model
  const blind=train(trainingCases,{withIntent:false})
  const tests=await collect(heldOut)
  assertDisjoint(trainingCases,tests)
  const directed=evaluate(tests,rows=>rank(model,rows))
  const pixels=evaluate(tests,rows=>rank(blind,rows))
  const motion=evaluate(tests,biggestMotion)
  return {
    training,heldOut,trainingCases:trainingCases.length,testCases:tests.length,
    accepted:[...trainingCases,...tests].filter(r=>r.accepted.length).length,
    rejected:trainingCases.length+tests.length,
    modelDigest:digest(model),directed,pixels,motion,
    ...(mode==='follow-up'&&{postHoc:followUp(model,tests,directed)}),
    example:rank(model,tests.find(t=>t.variant==='mixed').observations)
  }
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const mode=process.argv[2]
  if(!['run','fit','follow-up'].includes(mode)) throw Error('Opt in with study.mjs run, fit or follow-up')
  const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'phasepaint-repair-'))
  try {
    console.log(JSON.stringify(await study(mode),null,2))
  } finally { rmSync(home,{recursive:true,force:true}) }
}
