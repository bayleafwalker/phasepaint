import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {readFileSync} from 'node:fs'
import {initial,encode} from './treetuber/driver.mjs'
import {ferry} from './ferry/scene.mjs'
import {performanceSource,adapt,phaseRecords} from './performance.mjs'
import {transition} from './transition.mjs'
import {identity,readTake,frameAt,insertHold} from './direction.mjs'
import {openProgram} from './lifeblood/program.mjs'
const scene=ferry()
const source=performanceSource(encode([initial(),{...initial(),time:.25,voice:1,sway:-1}]))
const map=['voice',null,'sway']
test('willow signals saturate, preserve free clocks and rebind by name across edits',async()=>{
  const take=await adapt(source,scene,map)
  assert.deepEqual(frameAt(take,250),{crossing:[65535n,65536n],current:[3n,20n],wind:[0n,1n]})
  assert.deepEqual(frameAt(take,100),{crossing:[0n,1n],current:[3n,50n],wind:[1n,2n]})
  const edit=ferry()
  edit.layers[0].color='#124536'
  edit.clocks.reverse()
  const hash=await identity(edit)
  assert.throws(()=>readTake(JSON.stringify(take),edit,hash),/matching/)
  const revised=await adapt(performanceSource(JSON.stringify(take)),edit,edit.clocks.map(c=>c.id))
  assert.equal(revised.hash,hash)
  assert.deepEqual(frameAt(revised,250),frameAt(take,250))
  assert.deepEqual([...phaseRecords(take).slice(-24,-16)],[255,255,0,0,0,0,1,0])
  await assert.rejects(adapt(source,scene,['invalid',null,null]),/valid signal/)
  assert.throws(()=>performanceSource(JSON.stringify({...take,frames:[[0,1,0]]})),/timeline/)
})
test('busiest transition returns real visible and departing source owners',async()=>{
  const file=path=>readFileSync(new URL(path,import.meta.url))
  const program=await openProgram(file('lifeblood/life.wasm'),gunzipSync(file('ferry/last-ferry.qfp.gz')))
  const review=transition(scene,program,4320)
  assert.equal(review.count,1466)
  const {layers}=review.at(0)
  assert.notEqual(layers[0][0].color,layers[1][0].color)
  assert.throws(()=>review.at(1466),/No changed/)
})

test('native stream replays a mapped performance and rejects mismatched compiled art',{skip:!process.env.PLAYER},async t=>{
  const {replay}=await import('./replay.mjs')
  const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {fileURLToPath}=await import('node:url')
  const folder=mkdtempSync(tmpdir()+'/phasepaint-take-')
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const file=path=>fileURLToPath(new URL(path,import.meta.url))
  const src=folder+'/scene.json',record=folder+'/take.json'
  writeFileSync(src,JSON.stringify(scene))
  writeFileSync(record,JSON.stringify(await adapt(source,scene,map)))
  const report=await replay(src,file('ferry/last-ferry.qfp.gz'),record,[250,40,40])
  assert.equal(report.frames,16)
  assert.ok(report.trace.owners.length)
  assert.equal(report.trace.pairs.reduce((sum,p)=>sum+p.ms,0),report.durationMs)
  const run=report.trace.runs.findLast(r=>r.start<=250)
  assert.equal(run.visible,report.trace.owners[0].id)
  assert.equal(run.under,report.trace.owners[1]?.id??null)
  const take=await adapt(source,scene,map)
  take.frames=[take.frames[0],[900,...take.frames[0].slice(1)]]
  writeFileSync(record,JSON.stringify(take))
  const pack=file('ferry/last-ferry.qfp.gz')
  const baseline=await replay(src,pack,record,[400,70,43])
  const missing=baseline.trace.comparison.missed
  assert.ok(missing.earliest)
  const edited=insertHold(take,scene,await identity(scene),400,250,missing.ratios)
  writeFileSync(record,JSON.stringify(edited))
  const retake=await replay(src,pack,record,[400,70,43])
  assert.equal(retake.durationMs,1150)
  assert.deepEqual(retake.trace.runs.map(r=>[r.start,r.end]),[[0,400],[400,650],[650,1150]])
  assert.equal(retake.trace.pairs.length,2)
  assert.equal(retake.trace.comparison.rows.filter(r=>!r.observed).length,1)
  await assert.rejects(replay(src,file('lifeblood/programs/north-mole.qfp.gz'),record),/differs/)
})
