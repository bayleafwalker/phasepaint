import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {archive,replay} from './replay.mjs'

test('replay the two repairs and the newly authored painting without the author workspace',async()=>{
  const result=await replay()
  const station=result['last-service'],river=result['last-reach']
  assert.equal(station.checks,192)
  assert.equal(station.changes,9165)
  assert.ok(station.covered>0)
  assert.equal(result.controller.cases,378)
  assert.equal(river.source,station.digest)
  assert.equal(river.wasmFrames,96)
  assert.equal(river.distinct,96)
  assert.equal(river.changed,96)
  assert.equal(river.changes,70448)
  assert.equal(river.heron,195)
})

test('an altered receipt cannot count as a successful rehearsal',async t=>{
  const home=process.env.PHASEPAINT_HOME
  const folder=mkdtempSync(join(tmpdir(),'studio-rehearsal-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const bundle=archive('last-service')
  bundle.proposals[0].details.operations[0].attenuation=0
  writeFileSync(join(folder,'transfer.json'),JSON.stringify({bundle}))
  await assert.rejects(replay(folder),/checksum/)
  assert.equal(process.env.PHASEPAINT_HOME,home)
})
