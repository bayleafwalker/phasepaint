import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {exportNative} from '../../experiments/living/native.mjs'
import {render} from '../../experiments/living/render.mjs'
import {activeEvents} from '../../experiments/living/drivers.mjs'
import {edit,inspect,living} from './composition.mjs'
import {review} from './painting.mjs'
import {nightTrain} from './night-train.mjs'

const phases=(i,j=0)=>({train:[i,12],weather:[j,4]})
const off=id=>({op:'set',id,field:'intensity',value:0})

test('the approach precedes the carriage, then all train contributions vanish',()=>{
  const doc=nightTrain({flakes:0})
  const scene=living(doc)
  const frame=(s,i)=>render(s,phases(i))
  const quiet=frame(scene,0)
  assert.deepEqual(frame(scene,4),quiet)
  assert.deepEqual(frame(scene,11),quiet)
  assert.deepEqual(activeEvents(scene,phases(5)),['approach'])
  assert.deepEqual(activeEvents(scene,phases(6)),['passing'])
  assert.deepEqual(activeEvents(scene,phases(11)),[])
  assert.notDeepEqual(frame(scene,5),quiet)
  const unlit=living(edit(doc,[off('headlamp')],['station','roof-snow','waiting-room']))
  assert.deepEqual(frame(unlit,5),quiet)
  assert.notDeepEqual(frame(unlit,6),quiet)
  const beam=inspect(doc,{phases:phases(5),pixel:[36,60]})
  assert.equal(beam.visible,'beam')
  assert.equal(beam.owners[0].material.projection,'spill')
  assert.equal(beam.lightTest.source,'headlamp')
  assert.equal(beam.lightTest.changed,true)
  const crossing=inspect(doc,{phases:phases(10),pixel:[122,55]})
  assert.equal(crossing.visible,'spruce')
  assert.ok(crossing.owners.some(o=>o.id==='carriage'))
})

test('the waiting room controls the snow reflection until the carriage covers it',()=>{
  const doc=nightTrain({flakes:0,light:'#fad276'})
  const read=i=>inspect(doc,{phases:phases(i),pixel:[74,55],target:'window-reflection'})
  const first=read(0)
  assert.equal(first.visible,'window-reflection')
  assert.equal(first.lightTest.source,'waiting-room')
  assert.equal(first.lightTest.changed,true)
  const blocked=read(8)
  assert.equal(blocked.lightTest.changed,false)
  assert.equal(blocked.lightTest.reason,'covered')
  assert.ok(blocked.lightTest.coveredBy.includes('carriage'))
  assert.ok(blocked.owners.some(o=>o.id==='carriage'))
  const dark=edit(doc,[off('waiting-room')])
  const removed=inspect(dark,{phases:phases(0),pixel:[74,55],target:'window-reflection'})
  assert.equal(removed.visible,'platform')
  assert.equal(removed.target.active,false)
  assert.equal(removed.lightTest.off,first.lightTest.off)
  assert.deepEqual(removed.lightTest,first.lightTest)
  const hidden=inspect(dark,{phases:phases(8),pixel:[74,55],target:'waiting-room'})
  assert.deepEqual(hidden.lightTest,blocked.lightTest)
})

test('snow is independent and the largest preset survives review, JSON and native export',()=>{
  const doc=nightTrain({flakes:20})
  const scene=living(JSON.parse(JSON.stringify(doc)))
  assert.deepEqual(scene,living(nightTrain({flakes:20})))
  const snow=(i,j)=>render(scene,phases(i,j),'snowfall')
  for(let j=0;j<4;j++) {
    assert.deepEqual(snow(0,j),snow(8,j))
    assert.deepEqual(snow(11,j),snow(0,j))
    assert.notDeepEqual(snow(8,j),snow(8,(j+1)%4))
  }
  const dark=living(edit(doc,[off('waiting-room')]))
  const report=review(scene,{candidates:[dark]})
  assert.equal(report.frames,48)
  assert.equal(report.comparisons[0].changedFrames,48)
  assert.deepEqual(report.comparisons[0].changedLayers.sort(),
    ['waiting-room','window-reflection','window-spill'])
  const {pack}=exportNative(scene,{exact:true,hz:144})
  assert.equal(gunzipSync(pack).toString('ascii',0,4),'QFP1')
})

test('the recipe rejects malformed controls',()=>{
  for(const flakes of [-1,0.5,21]) assert.throws(()=>nightTrain({flakes}),/flakes/)
  for(const light of ['red','#ff00',null]) assert.throws(()=>nightTrain({light}),/light/)
})
