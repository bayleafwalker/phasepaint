import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {plan} from '../benchmark.mjs'
import {config,parseAnswer,replay} from './local-run.mjs'
import {request,sha} from './local.mjs'

test('fresh messages carry the intended resources, no hidden grade and no tool grants',async()=>{
  for(const trial of plan(config).filter(t=>t.task==='canal')) {
    const {body,evidence}=await request(trial.arm,trial.sheet)
    const input=JSON.parse(body)
    assert.equal(input.tools,undefined)
    assert.deepEqual(input.messages.map(m=>m.role),['system','user'])
    const content=input.messages[1].content
    const text=Array.isArray(content)?content[0].text:content
    assert.ok(text.includes(JSON.stringify(trial.sheet)))
    assert.doesNotMatch(text,/expectedPoses|accepted":|unintendedPixels|oracle\.mjs/)
    assert.equal(Boolean(evidence.skill),trial.arm!=='docs')
    assert.equal(Boolean(evidence.inspectionSha256),['sdk','visual'].includes(trial.arm))
    assert.equal(Boolean(evidence.previewSha256),trial.arm==='visual')
    if(trial.arm==='visual') {
      assert.equal(content.length,2)
      const png=Buffer.from(content[1].image_url.url.split(',')[1],'base64')
      assert.equal(png.readUInt32BE(16),480)
      assert.equal(evidence.previewSha256,sha(png))
    }
  }
})

test('model output stays inert and malformed JSON earns no correction',()=>{
  assert.equal(parseAnswer('process.exit(1)'),null)
  assert.equal(parseAnswer('{"id":'),null)
  assert.throws(()=>parseAnswer('<think>test</think>{}'),/final JSON/)
})

test('offline replay checks each candidate and rejects an altered receipt',()=>{
  const record=JSON.parse(readFileSync(new URL('pilot-worker-fast.json',import.meta.url)))
  assert.deepEqual(replay(record),record.summary)
  record.receipts[0].raw='{}'
  assert.throws(()=>replay(record),/receipt/)
})
