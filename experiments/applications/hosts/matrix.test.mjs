import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fixture,frameSize,nodeReader,observations,validateCapture,summarize} from './matrix.mjs'
import {mapToLed} from './led.mjs'
import {inspect} from './matrix-check.mjs'

test('all digital channel values map by the exact rational power table',()=>{
  const rgba=Uint8Array.from({length:256*4},(_,i)=>i%4===3?255:i>>2)
  const gamma=mapToLed(rgba,256,1,256,1)
  const direct=mapToLed(rgba,256,1,256,1,1)
  for(let i=0;i<256;i++){
    for(let k=0;k<3;k++){
      assert.equal(direct[3*i+k],i)
      assert.equal(gamma[3*i+k],Math.round(255*Math.pow(i/255,2.2)))
    }
  }
  // 49 × 1 into 1 × 1 must choose sample 24 with no fractional clipping.
  const odd=Uint8Array.from({length:49*4},(_,i)=>i>>2)
  assert.deepEqual([...mapToLed(odd,49,1,1,1,1)],[24,24,24])
})

test('reset and backward offsets change the next sample without a replay',()=>{
  const runs=[0,1,2,3].map(i=>Array.from(observations(i)))
  assert.deepEqual(runs.map(rows=>rows[0].a-rows[0].b),[-5,5,-2,0])
  for(const rows of runs){
    assert.equal(rows.length,889)
    assert.equal(rows.at(-1).b-rows.at(-1).a-rows[0].b+rows[0].a,35)
  }
  const left=Buffer.alloc(frameSize),right=Buffer.from(left)
  right[2]=1
  assert.throws(()=>summarize([{a:0,b:6,left,right}],144),/identical sample/)
  assert.equal(summarize([{a:0,b:7,left,right}],144).maxPixels,1)
})

test('capture verifier checks program, byte position, monotonic reference and local time',async()=>{
  const id='last-ferry',draw=await nodeReader(id)
  const point=ms=>({ms,rgb:draw(ms).toString('base64')})
  const doc={version:1,profile:'rgb32-gamma22',id,packSha256:fixture(id).hash,
    records:[{utc:0,a:point(0),b:point(0)},{utc:2000,a:point(1999),b:point(2000)},
             {utc:2001,a:point(1990),b:point(2002)}]}
  const report=await validateCapture(doc)
  assert.equal(report.observations,3)
  assert.equal(report.maxReferenceOffsetMs,11)
  assert.ok(report.changedPairs>0)
  async function reject(mutate,reason){
    const bad=structuredClone(doc)
    mutate(bad)
    await assert.rejects(validateCapture(bad),reason)
  }
  await reject(d=>d.profile='bgr',/paired/)
  await reject(d=>d.id='reed-light',/pack/)
  await reject(d=>d.records.length=0,/paired/)
  await reject(d=>d.records[1].utc=0,/increase/)
  await reject(d=>d.records[1].a.ms=-1,/sample/)
  await reject(d=>d.records[1].a.ms=2000,/differs/)
  await reject(d=>d.records[0].b.rgb='AAAA',/sample/)
  await reject(d=>{
    const row=d.records[0].a
    const bytes=Buffer.from(row.rgb,'base64')
    bytes[100]^=1
    row.rgb=bytes.toString('base64')
  },/Record 0 a differs at pixel 33 channel G/)
})

test('disconnected Wasm and native Blood agree through every sample and cold seek',
  {skip:!process.env.PLAYER},async()=>{
    const expected=JSON.parse(readFileSync(new URL('matrix-results.json',import.meta.url)))
    assert.deepEqual(expected.map(s=>s.id),['north-mole','last-ferry','reed-light','glasswater'])
    for(const result of expected)assert.deepEqual(await inspect(result.id),result)
  })
