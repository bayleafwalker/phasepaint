import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {score} from '../../experiments/applications/tasks/score.mjs'
import {render as draw} from '../../experiments/living/render.mjs'
import {edit,example,inspect,render,review} from './painting.mjs'

const repair=[{op:'set',id:'lamp',field:'clock',value:'watch'}]
const faulty=example()
const fixed=edit(faulty,repair,['water','post',[8,0,1,12]])
const phases={tide:[0,8],watch:[6,8]}

test('the watch brief fails despite agreement at 144 playback samples', () => {
  const grade=s => score('watch',Buffer.from(JSON.stringify(s)))
  assert.equal(grade(faulty).checks.pixels,false)
  assert.equal(grade(fixed).pass,true)
  for (let i=0;i<144;i++) {
    const at={watch:[i,144],tide:[i,144]}
    assert.deepEqual(draw(faulty,at),draw(fixed,at))
  }
  const report=review(faulty,{candidates:[fixed,faulty]})
  assert.equal(report.frames,64)
  assert.deepEqual(report.comparisons.map(c => c.changedFrames),[48,0])
  assert.deepEqual(report.groups,[[0,2],[1]])
  assert.equal(report.observations.length,1)
  const result=inspect(fixed,{phases,pixel:[8,4]})
  assert.deepEqual(result.owners.map(o => o.id),['post','lamp','water'])
  assert.equal(result.owners[1].pose,6)
  assert.equal(inspect(faulty,{phases,pixel:[8,4]}).owners.length,2)
})

test('16 clock and offset hypotheses separated with two observations', () => {
  const scenes=Array.from({length:16},(_,i) => edit(i<8 ? faulty : fixed,[
    {op:'set',id:'lamp',field:'path',value:Array.from({length:8},(_,j) => [(j+i)%8,0])}
  ]))
  const result=review(scenes[0],{target:'lamp',candidates:scenes.slice(1),budget:2})
  assert.equal(result.observations[0].groups.length,8)
  assert.equal(result.groups.length,16)
  const signatures=scenes.map(scene => result.observations.map(o =>
    Buffer.from(draw(scene,o.phases,'lamp')).toString('hex')).join())
  assert.equal(new Set(signatures).size,16)
})

test('locks, malformed batches and excessive work fail closed', async () => {
  assert.throws(() => edit(faulty,repair,['lamp']),/Protected layer/)
  assert.throws(() => edit(faulty,repair,[[2,4,1,1]]),/Protected pixels/)
  assert.throws(() => edit(faulty,repair,['typo']),/Unknown layer/)
  assert.throws(() => edit(faulty,[...repair,{...repair[0],field:'id'}]),/editable/)
  assert.equal(faulty.layers[1].clock,'tide')
  assert.throws(() => review(faulty,{budget:0}),/budget/)
  assert.throws(() => review(faulty,{candidates:[{...fixed,width:17}]}),/dimensions/)
  assert.throws(() => review(faulty,{candidates:Array(16).fill(fixed)}),/15/)
  await assert.rejects(render(faulty,{scale:8000}),/Scale/)
  await assert.rejects(render(faulty,{crop:[0,0,99,1]}),/outside/)
  await assert.rejects(render(faulty,{mode:'diff'}),/before/)
})

test('preview, native crop, temporal sheet, motion, edits and timed playback', async () => {
  async function image(options) {
    const result=await render(fixed,options)
    return sharp(Buffer.from(result.data,'base64'))
  }
  assert.deepEqual(await (await image({phases})).raw().toBuffer(),Buffer.from(draw(fixed,phases)))
  assert.equal((await (await image({mode:'sheet',scale:2})).metadata()).width,256)
  const crop={crop:[2,4,1,1]}
  const pixels=async opts => (await image({...crop,...opts})).raw().toBuffer()
  assert.deepEqual(await pixels({}),Buffer.from('ffd089ff','hex'))
  assert.deepEqual(await pixels({mode:'diff',before:fixed}),Buffer.from([13,29,44,255]))
  assert.ok((await pixels({mode:'diff',before:faulty}))[0]>130)
  assert.ok((await pixels({mode:'heatmap'}))[0]>130)
  const loop=await (await image({mode:'loop'})).metadata()
  assert.equal(loop.format,'webp')
  assert.equal(loop.delay.reduce((a,b) => a+b),1000)
})

test('occlusions, layer map and change bounds use real pixel coverage', async () => {
  const report=review(fixed,{target:'lamp',candidates:[faulty]})
  assert.equal(report.coverage.occludedFrames,16)
  assert.equal(report.coverage.occluders.post,32)
  assert.equal(report.coverage.visiblePixels,224)
  assert.deepEqual(report.comparisons[0].bounds,[2,4,8,2])
  assert.deepEqual(report.comparisons[0].changedLayers,['lamp'])
  const {data,legend}=await render(fixed,{phases,mode:'ownership',crop:[8,4,1,1]})
  const bytes=await sharp(Buffer.from(data,'base64')).raw().toBuffer()
  assert.equal('#'+bytes.toString('hex',0,3),legend.find(l=>l.id==='post').color)
})
