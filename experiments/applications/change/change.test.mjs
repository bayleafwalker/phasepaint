import {glasswater} from '../../living/crossing/glasswater.mjs'
import {ferry} from '../../living/ferry/scene.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {controls} from './controls.mjs'
import {ffmpeg,meter} from './measure.mjs'
import {inspect} from './report.mjs'
import {readFileSync} from 'node:fs'
import {beacon} from '../../living/beacon.mjs'

test('fixed, alternating and cancelling buffers separate local and total changes',()=>{
  const [still,alternating,stripes]=controls()
  assert.equal(still.maxima.changed.count,0)
  assert.equal(still.ffmpeg.attenuated,0)
  assert.equal(alternating.maxima.changed.count,2048)
  assert.equal(alternating.maxima.brighter.count,2048)
  assert.equal(alternating.maxima.darker.count,2048)
  assert.equal(alternating.maxima.pixelReversalsPerSecond.count,2048*144)
  assert.equal(alternating.maxima.aggregateReversalsPerSecond.count,144)
  assert.ok(alternating.ffmpeg.attenuated>0)
  assert.equal(stripes.maxima.brighter.count,1024)
  assert.equal(stripes.maxima.darker.count,1024)
  assert.equal(stripes.maxima.aggregateReversalsPerSecond.count,0)
  assert.equal(stripes.maxima.reversingPixels.count,2048)
})

test('an opposite change exactly one second later counts, a later one expires',()=>{
  const a=Buffer.from([0,0,0,255]),b=Buffer.from([255,255,255,255])
  for(const gap of [4,5]){
    const {push,maxima}=meter(1,4)
    push(a,b,0)
    for(let t=1;t<gap;t++)push(b,b,t)
    push(b,a,gap)
    assert.equal(maxima.reversingPixels.count,gap===4?1:0)
    assert.equal(maxima.aggregateReversalsPerSecond.count,gap===4?1:0)
  }
  assert.throws(()=>meter(0,144),/dimensions/)
  assert.throws(()=>meter(1,4).push(a,b.subarray(1),0),/size/)
  assert.throws(()=>meter(1,4).push(a,Buffer.alloc(4),0),/opaque/)
  assert.throws(()=>ffmpeg(b,2,2,144),/Incomplete/)
  assert.throws(()=>ffmpeg(b,0,1,144),/dimensions/)
  assert.throws(()=>ffmpeg(b,1,1,1),/dimensions/)
  assert.throws(()=>ffmpeg(Buffer.from([0,0,0,0]),1,1,144),/opaque/)
})

test('all native samples match the authored plate through each wrap',{skip:!process.env.PLAYER},async()=>{
  const reed=JSON.parse(readFileSync(new URL('../../living/scene.json',import.meta.url)))
  for(const [scene,n,peak,tick,cells] of [[reed,189732,29,136188,652],[beacon(),2880,40,600,240],[ferry(),17280,1466,4320,6144],[glasswater(),5184,1034,288,5184]]){
    const report=await inspect(scene)
    assert.equal(report.matchedNativeFrames,n)
    assert.equal(report.combinations,cells)
    assert.equal(report.matchedNativeCells,cells)
    assert.equal(report.matchedNativeEvents,n)
    assert.equal(report.matchedPhaseVectors,n)
    assert.equal(report.matchedWasmFramesAndEvents,n)
    assert.deepEqual(report.maxima.changed,{count:peak,tick})
    assert.equal(report.ffmpegPrefix.frames,2880)
  }
})

test('the replay check detects a one-channel change in the reference',{skip:!process.env.PLAYER},async()=>{
  const edited=beacon()
  edited.layers[0].color='#303964'
  await assert.rejects(inspect(edited),/north-mole native mismatch at 0/)
})

test('independent phase checks detect an event shift between sampled frames',{skip:!process.env.PLAYER},async()=>{
  const edited=beacon()
  edited.events[0].start=[39999,100000]
  await assert.rejects(inspect(edited),/north-mole independent phase mismatch at cell/)
})
