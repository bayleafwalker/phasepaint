import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {score} from '../../experiments/applications/tasks/score.mjs'
import {render as draw} from '../../experiments/living/render.mjs'
import {edit,example,inspect,render,review,verifyRegions} from './painting.mjs'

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

test('the strongest phase witness can follow a partly occluded first mismatch', () => {
  const before=example()
  before.layers[1].path=[[6,0],[0,0]]
  const after=edit(before,[{op:'set',id:'lamp',field:'color',value:'#ffffff'}])
  const [comparison]=review(before,{candidates:[after]}).comparisons
  assert.deepEqual(comparison.firstMismatch.tide,[0,1])
  assert.deepEqual(comparison.witness.phases.tide,[1,2])
  assert.equal(comparison.witness.changedPixels,4)
})

test('overlapping articulated parts are charged for every cell', () => {
  const scene=example()
  scene.width=scene.height=256
  const coverage=Buffer.alloc(256*256,255).toString('base64')
  scene.layers.push({
    id:'puppet',kind:'articulated',clock:'watch',color:'#101010',rect:[0,0,256,256],
    joints:[{id:'root',parent:null,pivot:[0,0],path:[[0,0,0]]}],
    parts:Array.from({length:16},(_,i) => ({id:'part-'+i,joint:'root',rect:[0,0,256,256],coverage}))
  })
  const other=edit(scene,repair)
  assert.throws(() => review(scene,{candidates:[other]}),/Layer pixel work/)
})

test('trace moving and covered pixels to layer-local and original canvas coordinates',()=>{
  const owners=inspect(fixed,{phases,pixel:[8,5]}).owners
  assert.deepEqual(owners.map(o=>o.sources),[
    [{pixel:[8,5],local:[0,5]}],
    [{pixel:[2,5],local:[0,1]}],
    [{pixel:[8,5],local:[8,5]}]
  ])
  const cutout=edit(fixed,[{op:'set',id:'lamp',field:'coverage',value:'//8A/w=='}])
  const trace=pixel=>inspect(cutout,{phases,pixel}).owners.find(o=>o.id==='lamp')
  assert.equal(trace([8,5]),undefined)
  assert.deepEqual(trace([9,5]).sources,[{pixel:[3,5],local:[1,1],coveragePixel:[1,1]}])
})

test('inverting chained rotations preserves overlapping sources and excludes uncovered parts',()=>{
  const scene=example()
  scene.layers=[{
    id:'puppet',kind:'articulated',clock:'watch',color:'#abcdef',rect:[1,2,6,6],
    joints:['body','arm'].map((id,i)=>({
      id,parent:i?'body':null,pivot:[2,2],path:[[0,0,0],[1,0,1]]
    })),
    parts:[
      {id:'shirt',joint:'body',rect:[1,2,2,1],coverage:'AP8='},
      {id:'sleeve',joint:'arm',rect:[2,3,1,1],coverage:'/w=='},
      {id:'hole',joint:'arm',rect:[2,3,1,2],coverage:'AP8='}
    ]
  }]
  const [owner]=inspect(scene,{phases,pixel:[4,4]}).owners
  assert.deepEqual(owner.sources,[
    {part:'shirt',joint:'body',pixel:[3,4],local:[2,2],coveragePixel:[1,0]},
    {part:'sleeve',joint:'arm',pixel:[3,5],local:[2,3],coveragePixel:[0,0]}
  ])
})

test('advance one named clock at a time past event edges, holds, and wrap',()=>{
  const scene=example()
  scene.events=[{id:'bell',clock:'tide',start:[1,16],end:[1,8]}]
  const at={watch:[3,7],tide:[0,1]}
  const result=inspect(scene,{phases:at,nextChange:true,pixel:[2,4]})
  assert.deepEqual(result.dependencies.tide,{layers:['lamp'],events:['bell']})
  assert.deepEqual(result.nextChange.region,[2,4,1,1])
  assert.deepEqual(result.nextChange.clocks.tide,{checked:3,change:{
    phases:{watch:[3,7],tide:[2,8]},wrapped:false,pixel:[2,4],
    before:[255,208,137,255],after:[22,60,96,255]
  }})
  assert.equal(result.nextChange.clocks.watch.change,null)
  for(const start of [[7,8],[-1,8],[15,8]]) {
    const {clocks}=inspect(scene,{nextChange:true,clock:'tide',region:[2,4,1,1],phases:{...at,tide:start}}).nextChange
    assert.deepEqual(Object.keys(clocks),['tide'])
    assert.equal(clocks.tide.change.wrapped,true)
    assert.deepEqual(clocks.tide.change.phases.tide,[0,1])
  }
})

test('no visible boundary for covered or equal-colour motion, reject bad axes and regions',()=>{
  const query={nextChange:true,clock:'tide'}
  const hidden=inspect(faulty,{...query,region:[8,0,1,12]}).nextChange
  assert.deepEqual(hidden.clocks.tide,{checked:7,change:null})
  const same=edit(faulty,[{op:'set',id:'lamp',field:'color',value:'#163c60'}])
  assert.equal(inspect(same,query).nextChange.clocks.tide.change,null)
  assert.throws(()=>inspect(faulty,{...query,clock:'wrong'}),/Unknown clock/)
  assert.throws(()=>inspect(faulty,{...query,region:[16,0,1,1]}),/outside/)
})

test('single-axis inspection avoids expanding a large Cartesian grid',()=>{
  const scene=example()
  scene.layers[1].path=Array.from({length:384},(_,i)=>[i%2,0])
  scene.layers.push({...scene.layers[1],id:'beacon',clock:'watch',rect:[3,8,2,2]})
  assert.throws(()=>review(scene),/boundary product/)
  const {clocks}=inspect(scene,{nextChange:true}).nextChange
  assert.deepEqual(clocks.tide.change.pixel,[2,4])
  assert.deepEqual(clocks.watch.change.pixel,[3,8])
})

test('shared rectangle checks cover the union of both driver grids',()=>{
  assert.doesNotThrow(()=>verifyRegions(faulty,fixed,[]))
  assert.doesNotThrow(()=>verifyRegions(faulty,fixed,[[8,0,1,12]]))
  assert.throws(()=>verifyRegions(faulty,fixed,[[2,4,1,1]]),/Protected pixels/)
  assert.throws(()=>verifyRegions(faulty,fixed,[[2,4,0,1]]),/outside/)
  assert.throws(()=>verifyRegions(faulty,fixed,Array(65).fill([0,0,1,1])),/64 protected regions/)
})

test('a contact sheet and a timed preview can replay exact independently chosen phases',async()=>{
  const moments=[{watch:[0,1],tide:[0,1]},phases,{watch:[2,8],tide:[0,8]}]
  const sheet=await render(fixed,{mode:'sheet',moments})
  const bytes=Buffer.from(sheet.data,'base64')
  for(const [i,p] of moments.entries()) {
    const input=await sharp(bytes).extract({left:i*fixed.width,top:0,width:fixed.width,height:fixed.height}).raw().toBuffer()
    assert.deepEqual(input,Buffer.from(draw(fixed,p)))
  }
  const clip=await render(fixed,{mode:'loop',moments,delay:260})
  const metadata=await sharp(Buffer.from(clip.data,'base64')).metadata()
  assert.deepEqual(metadata.delay,[260,260,260])
  assert.deepEqual(clip.moments,moments)
  for(const wrong of [{moments:[]},{moments:[{}]},{moments,phases},{moments,delay:0},
    {moments:Array(65).fill(phases)},{moments,mode:'heatmap'}])
    await assert.rejects(render(fixed,{mode:'loop',...wrong}))
})

test('the Aava timed loop keeps the weather moving during a long pause before the train enters',async()=>{
  const {nightTrain}=await import('./night-train.mjs')
  const {living}=await import('./composition.mjs')
  const scene=living(nightTrain())
  const loop=await render(scene,{mode:'loop'})
  const metadata=await sharp(Buffer.from(loop.data,'base64')).metadata()
  assert.equal(metadata.delay.reduce((a,b)=>a+b),8000)
  assert.equal(loop.moments.length,32)
  assert.deepEqual(loop.moments.slice(19,22).map(m=>m.train),[[0,12],[5,12],[6,12]])
  assert.notDeepEqual(loop.moments[19].weather,loop.moments[20].weather)
})

test('a single diff or heatmap stays bounded when the full independent grid is too large',async()=>{
  const scene=example()
  const path=Array.from({length:65},(_,i)=>[i%2,0])
  scene.layers[1].path=path
  scene.layers.push({...scene.layers[1],id:'second',path,clock:'watch'})
  const before=structuredClone(scene)
  const phases={tide:[0,1],watch:[0,1]}
  for(const mode of ['heatmap','diff']) {
    await assert.rejects(render(scene,{before,mode}),/Joint phase cells/)
    assert.equal((await render(scene,{before,mode,phases})).mimeType,'image/png')
  }
  const bad={...before,width:17}
  await assert.rejects(render(scene,{mode:'diff',before:bad,phases}),/matching dimensions/)
  await assert.rejects(render(scene,{mode:'loop',phases}),/moments/)
})
