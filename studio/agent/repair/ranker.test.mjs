import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {render} from '../../../experiments/living/render.mjs'
import {trials} from './fixtures.mjs'
import {observe,rank,train} from './ranker.mjs'
import {assertDisjoint,evaluate} from './study.mjs'

test('the split blocks shared works and renamed copies',()=>{
  const base={work:'one',fingerprint:'pixels'}
  assert.throws(()=>assertDisjoint([base],[{...base,fingerprint:'variant'}]),/Work/)
  assert.throws(()=>assertDisjoint([base],[{...base,work:'other'}]),/Renamed/)
  assert.doesNotThrow(()=>assertDisjoint([base],[{work:'different',fingerprint:'other'}]))
})

test('the pulse control has identical pixels and a different authored intention',()=>{
  const [clean,,fault]=trials('inlet')
  assert.deepEqual(clean.source,fault.source)
  const a=observe(clean.source,clean.subjects)
  const b=observe(fault.source,fault.subjects)
  assert.deepEqual(a.map(r=>r.pixels),b.map(r=>r.pixels))
  assert.equal(a[0].intent.pulse,1)
  assert.equal(b[0].intent.pulse,0)
  assert.deepEqual(clean.fixes,[])
  assert.equal(fault.fixes[0].field,'path')
})

test('the blind spot exists in actual rendered pixels, and authored boundaries expose it',()=>{
  const panel=trials('inlet')
  const {source,subjects,reference}=panel.at(-1)
  for(let i=0;i<8;i++) {
    const phases={air:[i,8],water:[i,8]}
    assert.deepEqual(render(source,phases),render(reference,phases))
  }
  const missed={air:[3,16],water:[3,16]}
  assert.notDeepEqual(render(source,missed),render(reference,missed))
  assert.deepEqual(observe(source,subjects),observe(reference,subjects))
  const swept=observe(source,subjects,{sampling:'boundaries'})
  assert.notDeepEqual(swept[5].pixels,observe(reference,subjects)[5].pixels)
  assert.throws(()=>observe(source,subjects,{sampling:'random'}),/sampling/)
  assert.throws(()=>observe(source,[subjects[0],subjects[0]]),/subject/)
})

test('IDs, boxes, correction values and extra fields cannot become training features',()=>{
  const samples=[]
  for(let i=0;i<4;i++) {
    const id='name-'+i
    const observations=[{id,region:[i,0,1,1],pixels:{
      peak:1,leaked:i%2,luma:80,area:2,visibility:1,distance:8,concentration:0.125
    },intent:{pulse:0,bright:0,intendedTravel:8,otherTravel:0}}]
    const accepted=i%2?[{id,field:'path',value:[[1,0]]}]:[]
    samples.push({observations,accepted})
  }
  const model=train(samples)
  assert.deepEqual(model.tree.votes,{keep:2,clock:0,path:2,color:0})
  assert.deepEqual(rank(model,samples[0].observations),[])
  assert.throws(()=>rank(model,[],{limit:4}),/suggestions/)
})

test('fully occluded layers abstain, and accounting distinguishes a wrong field from a false alarm',()=>{
  const {source,subjects}=trials('inlet')[0]
  source.layers.push({...source.layers[0],id:'cover'})
  const rows=observe(source,subjects)
  assert.ok(rows.every(o=>o.unobserved))
  assert.deepEqual(rank({},rows),[])
  const cases=[{accepted:[{id:'one',field:'path'}],
    observations:[{id:'one'},{id:'accent',intent:{pulse:1}}]}]
  const {totals}=evaluate(cases,()=>[
    {operation:{id:'one',field:'clock'}},{operation:{id:'accent',field:'path'}}])
  assert.equal(totals.top3,0)
  assert.equal(totals.regions,1)
  assert.equal(totals.accentAlarms,1)
  assert.equal(totals.falseAlarms,1)
})

test('replay all Studio corrections and the post-hoc study in an isolated store',t=>{
  const home=mkdtempSync(join(tmpdir(),'phasepaint-repair-test-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const cli=fileURLToPath(new URL('study.mjs',import.meta.url))
  const options={env:{...process.env,PHASEPAINT_HOME:home},stdio:['ignore','pipe','pipe']}
  assert.throws(()=>execFileSync(process.execPath,[cli],options),/Opt in/)
  const actual=JSON.parse(execFileSync(process.execPath,[cli,'follow-up'],options))
  const model=JSON.parse(execFileSync(process.execPath,[cli,'fit'],options))
  assert.deepEqual(model,JSON.parse(readFileSync(new URL('tree.json',import.meta.url))))
  assert.deepEqual(readdirSync(home),[])
  const measured=JSON.parse(readFileSync(new URL('measured.json',import.meta.url)))
  for(const key of ['training','heldOut','trainingCases','testCases','accepted','rejected','directed'])
    assert.deepEqual(actual[key],measured[key])
  for(const baseline of ['pixels','motion']) assert.deepEqual(actual[baseline].totals,measured[baseline])
  for(const mode of ['fixed','boundaries']) {
    assert.equal(actual.postHoc[mode].samples,measured.postHoc[mode].samples)
    assert.equal(actual.postHoc[mode].renders,measured.postHoc[mode].renders)
  }
  assert.deepEqual(actual.postHoc.boundaries.metrics.totals,measured.postHoc.boundaries.totals)
  assert.equal(actual.postHoc.boundaries.metrics.failures.filter(f=>f.variant==='between-samples'&&f.misses.length).length,0)
})
