import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run} from './index.mjs'
import {dispatch} from './mcp.mjs'
import {lastReach,reachDraft} from './last-reach.mjs'
import {digest} from './store.mjs'
import {example} from './painting.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-focus-'))
after(()=>rmSync(home,{force:true,recursive:true}))
const focus=async(project,args)=>(await run('inspect',{project,...args,detail:'focus'})).inspection
const ids=items=>items.map(item=>item.id)

test('a focused pixel keeps hidden owners and traces both directions without pulling in sibling reflections',async()=>{
  const project='studio'
  await run('open',{project,example:'night-train'})
  const options={pixel:[74,55],target:'window-reflection',phases:{train:[8,12],weather:[0,1]}}
  const hit=await focus(project,options)
  assert.ok(hit.owners.some(o=>o.id==='carriage'))
  assert.ok(hit.lightTest.coveredBy.includes('carriage'))
  assert.equal(hit.lightTest.reason,'covered')
  assert.deepEqual(hit.pixel,options.pixel)
  assert.ok(hit.upstream.some(n=>n.kind==='clock'&&n.id==='train'))
  assert.ok(ids(hit.upstream).includes('waiting-room'))
  assert.ok(!ids(hit.layers).includes('window-spill'))
  const driven=await focus(project,{clock:'train'})
  assert.ok(driven.downstream.some(n=>n.kind==='event'&&n.id==='passing'))
  assert.ok(driven.downstream.some(n=>n.kind==='layer'&&n.id==='beam'))
  assert.ok(!ids(driven.downstream).includes('snowfall'))
  const batch=await focus(project,{pixels:[[74,55],[74,55],[0,0]]})
  assert.equal(batch.roots.length,2)
  assert.equal(batch.samples.length,3)
  await assert.rejects(focus(project,{}),/needs a target/)
  await assert.rejects(focus(project,{clock:'absent'}),/Unknown clock/)
})

test('focus follows feedback cycles, frozen readings and connectors across cues',async()=>{
  await run('open',{project:'logic',example:'timing'})
  const live=await focus('logic',{target:'monitor'})
  assert.deepEqual(ids(live.upstream),['clock','path','controller'])
  assert.deepEqual(ids(live.downstream),['controller','path','recovery'])
  assert.ok(!ids(live.upstream).includes('monitor'))
  const held=await focus('logic',{target:'monitor',state:{freeze:true,delay:3}})
  assert.deepEqual(held.upstream,[])
  assert.equal(held.signals.margin,-1)
  assert.equal(held.signals.measuredMargin,1)
  await run('open',{project:'cards',example:'mail'})
  const view=await focus('cards',{target:'worker'})
  const {inspection:full}=await run('inspect',{project:'cards',target:'worker'})
  assert.deepEqual(full.target,view.target)
  assert.deepEqual(full.visibleIn,view.visibleIn)
  const {inspection:overlay}=await run('inspect',{project:'cards',target:'hold',cue:'normal'})
  assert.deepEqual(overlay.visibleIn,['retry'])
  const {inspection:reading}=await run('inspect',{project:'logic',target:'monitor'})
  assert.deepEqual(reading.target,live.target)
  assert.deepEqual(view.visibleIn,['normal','retry','drain'])
  assert.deepEqual(ids(view.downstream),['take','deliver','hold','send-review'])
  assert.equal((await focus('cards',{target:'hold'})).upstream.length,2)
  await assert.rejects(focus('cards',{target:'missing'}),/Unknown diagram target/)
})

test('large MCP replies give text-only clients a useful selection and retain full structured data',async()=>{
  const project='reach'
  await run('open',{project,example:'last-reach'})
  const {result}=await dispatch({method:'tools/call',params:{name:'phasepaint_inspect',
    arguments:{project,target:'waterline'}}})
  const rich=result.structuredContent.inspection
  const concise=JSON.parse(result.content[0].text).inspection
  assert.equal(rich.layers.length,63)
  assert.ok(concise.layers.length<8)
  assert.deepEqual(concise.target,JSON.parse(JSON.stringify(rich.target)))
  assert.deepEqual(ids(concise.upstream),['lantern','river','shore','heron','current'])
  assert.equal(rich.target.material.source,'lantern')
})

test('preview the exact work of a structural edit, then apply paint and adjustments in one protected proposal',async()=>{
  const project='draft'
  const {scene,operations,protect}=reachDraft()
  const {revision,digest:base}=await run('open',{project,kind:'painting',source:scene})
  const candidate=lastReach()
  const {estimate}=await run('review',{project,estimate:true,candidates:[candidate]})
  assert.deepEqual(estimate.axes,{current:12,boat:8})
  assert.equal(estimate.cells,96)
  assert.equal(estimate.withinGridBudget,true)
  assert.equal(estimate.layerPixels,29_704_128)
  assert.equal(estimate.inputs[1].bakePixels,702460)
  const args={project,revision,digest:base,intent:'Direct the waterfall',operations,protect}
  await assert.rejects(run('edit',args),/structure/)
  args.mode='structure'
  await assert.rejects(run('edit',{...args,operations:[...operations,
    {op:'set',id:'heron',field:'color',value:'#ff3311'}]}),/Protected/)
  assert.equal((await run('history',{project})).proposals.length,0)
  const result=await run('edit',args)
  assert.equal(result.evidence.frames,estimate.cells)
  assert.equal(result.candidateDigest,digest(candidate))
  const solo=await run('review',{project,proposal:result.proposal,estimate:true,target:'skiff'})
  assert.equal(solo.estimate.layerPixels-estimate.layerPixels,224*126*96)
  await assert.rejects(run('review',{project,estimate:true,verifyPlayback:true}),/estimate/)
  await assert.rejects(run('review',{project,estimate:true,target:'absent'}),/Unknown/)
})

test('estimate huge products without allocating frames or accepting an incomplete comparison',async()=>{
  const scene=example(), project='huge'
  scene.layers=Array.from({length:54},(_,i)=>({...scene.layers[1],id:'light-'+i,clock:'axis-'+i,path:[[0,0],[1,0]]}))
  scene.clocks=scene.layers.map(l=>({id:l.clock}))
  scene.events=[]
  await run('open',{project,kind:'painting',source:scene})
  const {estimate}=await run('review',{project,estimate:true})
  assert.equal(estimate.cells,String(2n**54n))
  assert.equal(estimate.layerPixels,null)
  assert.equal(estimate.withinGridBudget,false)
  assert.deepEqual(estimate.over,['cells'])
  await assert.rejects(run('review',{project}),/Joint phase cells/)
  const heavy=example()
  heavy.width=heavy.height=2048
  await run('open',{project:'heavy',kind:'painting',source:heavy})
  const report=await run('review',{project:'heavy',estimate:true})
  assert.deepEqual(report.estimate.over,['layerPixels'])
  await assert.rejects(run('review',{project:'heavy'}),/Layer pixel work estimate/)
})
