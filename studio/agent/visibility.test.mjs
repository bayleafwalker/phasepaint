import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {run} from './index.mjs'
import {dispatch} from './mcp.mjs'
import {example} from './painting.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-coverage-'))
after(()=>rmSync(home,{force:true,recursive:true}))
const ask=(project,target,args={})=>run('inspect',{project,target,over:'full-cycle',...args})
const png=image=>sharp(Buffer.from(image.data,'base64')).ensureAlpha().raw().toBuffer()
const rgba=(pixels,width,x,y)=>[...pixels.subarray(4*(y*width+x),4*(y*width+x+1))]

test('find a real overlapping pixel for each frontmost blocker even when colours agree',async()=>{
  const project='masked'
  const source=example()
  const lamp=source.layers.find(l=>l.id==='lamp')
  source.layers.find(l=>l.id==='post').color=lamp.color
  const first=await run('open',{project,kind:'painting',source})
  const {proposal}=await run('edit',{project,revision:first.revision,digest:first.digest,
    intent:'Drive the lamp with watch',
    operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}]})
  const {inspection:{coverage:c},image}=await ask(project,'lamp',{proposal,detail:'focus'})
  // Only watch moves. The unused tide axis has a single cell.
  assert.equal(c.frames,8)
  assert.equal(c.occludedFrames,2)
  assert.equal(c.fullyCoveredFrames,0)
  assert.equal(c.visibleFrames,8)
  assert.equal(c.emptyFrames,0)
  assert.equal(c.hiddenPixels,4)
  assert.equal(c.visiblePixels,28)
  assert.equal(c.blockers.length,1)
  assert.equal(c.blockers[0].id,'post')
  assert.equal(c.blockers[0].frames,2)
  assert.equal(c.blockers[0].peak.pixels,2)
  assert.equal(c.views.length,2)
  assert.equal(image.mimeType,'image/png')
  const sheet=await png(image)
  for(const [i,view] of c.views.entries()) {
    const {inspect,render,crop,panels,owner}=view
    assert.equal(inspect.revision,1)
    assert.equal(inspect.proposal,proposal)
    assert.equal(owner,i?'lamp':'post')
    const queried=(await run('inspect',inspect)).inspection
    assert.equal(queried.visible,owner)
    assert.ok(queried.owners.some(layer=>layer.id==='lamp'))
    assert.equal(queried.target.clock,'watch')
    assert.deepEqual(render.phases,inspect.phases)
    const [x,y]=inspect.pixel
    const [left,top]=crop.crop
    const original=(await run('render',render)).image
    const composite=rgba(await png(original),original.width,x,y)
    const isolated=(await run('render',{...render,target:'lamp'})).image
    const solo=rgba(await png(isolated),isolated.width,x,y)
    assert.deepEqual(composite,solo)
    for(const [column,expected] of [composite,solo,i?[84,222,189,255]:[255,139,92,255]].entries()) {
      const [a,b]=panels[column]
      assert.deepEqual(rgba(sheet,image.width,a+(x-left)*crop.scale,b+(y-top)*crop.scale),expected)
    }
  }
  assert.deepEqual(c.views[0].inspect.pixel,[8,4])
  assert.deepEqual(c.views[0].inspect.phases,{tide:[0,1],watch:[6,8]})
  assert.deepEqual((await ask(project,'lamp')).inspection.coverage.views[0].inspect.phases,{tide:[6,8],watch:[0,1]})
})

test('rank real blockers and separate a fully hidden layer from paint with no footprint',async()=>{
  const project='stacked'
  const source=example()
  source.layers.push({id:'cover',kind:'plate',rect:[2,4,4,2],color:'#331040'})
  await run('open',{project,kind:'painting',source})
  const {inspection:{coverage:c}}=await ask(project,'lamp',{budget:1})
  assert.equal(c.views.length,1)
  assert.equal(c.views[0].owner,'cover')
  assert.equal(c.fullyCoveredFrames,4)
  assert.equal(c.visibleFrames,4)
  assert.deepEqual(c.blockers.map(b=>b.id),['cover','post'])
  assert.equal(c.hiddenPixels,c.blockers.reduce((n,b)=>n+b.pixels,0))
  assert.equal(c.visibleFrames+c.fullyCoveredFrames+c.emptyFrames,c.frames)
  const {inspection:{coverage:clear}}=await ask(project,'cover')
  assert.equal(clear.blockers.length,0)
  assert.equal(clear.views.length,1)
  assert.equal(clear.views[0].owner,'cover')
})

test('revisit the actual train obstruction in a candidate and report dormant reflections without fabricated imagery',async()=>{
  const project='platform'
  const {revision,digest}=await run('open',{project,example:'night-train'})
  const target='window-reflection'
  const {result}=await dispatch({method:'tools/call',params:{name:'phasepaint_inspect',
    arguments:{project,target,over:'full-cycle',detail:'focus'}}})
  assert.equal(result.content[1].mimeType,'image/png')
  const c=result.structuredContent.inspection.coverage
  assert.equal(c.frames,48)
  assert.ok(c.blockers.length>0)
  // The permanent foreground shadow wins by total count, but cannot
  // demonstrate the passing train. Prefer the reveal at the same pixel.
  assert.equal(c.blockers[0].id,'front-shadow')
  assert.equal(c.views[0].owner,'coach-fir')
  assert.deepEqual(c.views[0].inspect.pixel,c.views[1].inspect.pixel)
  assert.deepEqual(c.views[1].changedClocks,['train'])
  assert.equal(c.views[1].owner,target)
  assert.equal(c.views[0].inspect.phases.train[0],8)
  assert.equal(c.views[1].inspect.phases.train[0],0)
  for(const [i,{inspect:a,crop:{crop:[x,y,w,h]}}] of c.views.entries())
    for(const {inspect:b} of c.views.slice(i+1)) {
      const [u,v]=b.pixel
      if(u>=x&&u<x+w&&v>=y&&v<y+h) assert.notDeepEqual(a.phases,b.phases)
    }
  for(const {inspect,owner} of c.views) {
    const {inspection}=await run('inspect',inspect)
    assert.equal(inspection.visible,owner)
    assert.equal(inspection.lightTest.source,'waiting-room')
    assert.ok(inspection.owners.some(o=>o.id===target))
  }
  const {proposal}=await run('edit',{project,revision,digest,intent:'Extinguish windows',
    operations:[{op:'set',id:'waiting-room',field:'intensity',value:0}]})
  const dark=await ask(project,target,{proposal})
  assert.equal(dark.image,undefined)
  assert.equal(dark.inspection.coverage.dormant,true)
  assert.equal(dark.inspection.coverage.emptyFrames,dark.inspection.coverage.frames)
  assert.equal(dark.inspection.coverage.occludedFrames,0)
  assert.deepEqual(dark.inspection.coverage.views,[])
})

test('do not credit one clock when two recorded interventions are needed to see the same pixel',async()=>{
  const project='independent'
  const source=example()
  const moving=(id,clock)=>({id,clock,kind:'pose',rect:[2,4,1,1],color:'#163c60',path:[[0,0],[1,0]]})
  source.layers=[
    {id:'paint',kind:'plate',rect:[2,4,1,1],color:'#163c60'},
    moving('middle','tide'),moving('front','watch')
  ]
  await run('open',{project,kind:'painting',source})
  const {coverage:c}=(await ask(project,'paint')).inspection
  assert.equal(c.frames,4)
  assert.equal(c.fullyCoveredFrames,3)
  assert.equal(c.visibleFrames,1)
  assert.deepEqual(c.blockers.map(b=>[b.id,b.frames,b.reveal.changedClocks]),[
    ['front',2,['tide','watch']],['middle',1,['tide']]
  ])
  assert.equal(c.views[0].owner,'middle')
  assert.deepEqual(c.views[1].changedClocks,['tide'])
  assert.deepEqual(c.views[1].inspect.pixel,c.views[0].inspect.pixel)
  const {inspection}=await run('inspect',{...c.views[2].inspect,detail:'full'})
  assert.deepEqual(inspection.owners.map(o=>o.id),['front','middle','paint'])
})

test('require an explicit paint target and a bounded observation request',async()=>{
  const project='inputs'
  await run('open',{project,example:'harbour'})
  await run('open',{project:'drawing',example:'timing'})
  await assert.rejects(ask('drawing','monitor'),/painting/)
  await assert.rejects(run('inspect',{project,over:'full-cycle'}),/target/)
  await assert.rejects(run('inspect',{project,budget:1}),/full-cycle/)
  await assert.rejects(ask(project,'absent'),/Unknown target/)
  for(const budget of [-1,0,5,1.5])
    await assert.rejects(ask(project,'lamp',{budget}))
})
