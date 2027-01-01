import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {openProgram} from './program.mjs'

const load=path=>read(new URL(path,import.meta.url))
const wasm=load('life.wasm')
const open=async name=>openProgram(wasm,gunzipSync(load(name+'.qfp.gz')))

test('one sample per clock reuses the ordinary Blood schedule, including offsets and u64 wrap',async()=>{
  const scene=await open('programs/north-mole')
  const last=2n**64n-1n
  for(const time of [0,1,287,288,299,300,719,720,1234567,last]){
    const ticks=BigInt(time)
    const vector=scene.phasesAt(time)
    assert.deepEqual(vector,[[Number(ticks%720n),720],[Number((ticks+36n)%192n),192]])
    assert.deepEqual(vector,scene.phasesAt([time,time]))
    assert.deepEqual(scene.drawPhases(vector).slice(),scene.draw(time))
    assert.deepEqual(scene.eventsAtPhases(vector),scene.events(time))
  }
  assert.throws(()=>scene.phasesAt([0]),/clock/)
  for(const value of [-1,0.5,NaN,'4',Number.MAX_SAFE_INTEGER+1,last+1n,undefined])
    assert.throws(()=>scene.phasesAt([value,0]),/sample/)
  assert.throws(()=>scene.phasesAt(Array(2)),/sample/)
  assert.throws(()=>{scene.schedule[0][0]=42},TypeError)
  assert.throws(()=>{scene.layers[0].poses=42},TypeError)
})

test('the ferry stays at its turn while independent waves and wind advance',async()=>{
  const scene=await open('../ferry/last-ferry')
  const vector=scene.phasesAt([288,120,0])
  assert.deepEqual(vector,[[288,1152],[120,240],[0,432]])
  assert.deepEqual(scene.eventsAtPhases(vector),['east-turn'])
  const held=scene.drawPhases(vector).slice()
  assert.notDeepEqual(held,scene.draw(288)) // coupling clocks again breaks this check
  assert.deepEqual(held,scene.drawPhases([[1,4],[1,2],[0,1]]))
  assert.equal(scene.layers.length,51)
  assert.equal(scene.layers.filter(x=>x.clock===0).every(x=>x.poses===32),true)
  assert.ok(scene.layers.some(x=>x.clock===0))
})
