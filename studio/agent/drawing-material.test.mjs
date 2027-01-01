import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {run} from './index.mjs'
import {digest} from './store.mjs'
import {projectRunner} from './http.mjs'
import {example} from './diagram.mjs'
import {dispatch} from './mcp.mjs'
import {makeRetryStudy} from './examples/retry.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-diagram-copy-'))
after(()=>rmSync(home,{recursive:true,force:true}))
const base=({project,revision,digest})=>({project,revision,digest})
const stage=(start,operations,args={})=>run('edit',{...base(start),intent:'Illustrate a delivery loop',
  mode:'structure',operations,...args})
const capture=async (project,target,include)=>(
  await run('export',{project,target,...(include&&{include}),format:'material'})).material
const pair=material=>({op:'useMaterial',material,ids:{inbox:'waiting',worker:'consumer',take:'fetch'},
  signals:{waiting:'delayed'},at:[50,120]})

test('find an executable queue pair and a retry path, bind their ports and replay without the donor',async()=>{
  const {materials:[queue]}=await run('discover',{query:'queue',compatibleWith:['drawing','queue-signal']})
  const {materials:[detour]}=await run('discover',{query:'retry',compatibleWith:['directed-connection']})
  for(const entry of [queue,detour]) {
    const example=await run('open',entry.open)
    assert.equal(example.digest,entry.sourceDigest)
    assert.equal((await run('inspect',entry.inspect)).inspection.target.id,entry.id)
  }
  assert.deepEqual(queue.signals,['waiting'])
  assert.deepEqual(queue.members,['inbox','worker','take'])
  assert.equal(detour.preview.cue,'retry')
  assert.deepEqual(detour.ports,['worker','inbox'])
  const {material:first}=await run('export',queue.capture)
  const {material:second}=await run('export',detour.capture)
  assert.equal(first.items.length,3)
  assert.equal(second.items.length,3)
  assert.ok(!JSON.stringify(second).includes('Delivered'))
  const start=await run('open',{project:'delivery',example:'blank'})
  const add=pair(first)
  const overlay={op:'useMaterial',material:second,cue:'failure',ids:{shelf:'pending',hold:'delay',rejoin:'return'},
    ports:{worker:'consumer',inbox:'waiting'},at:[365,340]}
  const checks=[
    {kind:'object',target:'waiting',field:'value',value:8,snapshot:'retries'},
    {kind:'object',target:'waiting',field:'value',value:null,snapshot:'missing'},
    {kind:'object',target:'return',cue:'failure',field:'description',value:'Wait → Inbox'},
    {kind:'object',target:'pending',cue:'start',field:'visible',value:false}
  ]
  const edit=await stage(start,[add,{op:'addCue',id:'failure',title:'Delay',caption:'Try again'},overlay],{checks})
  assert.ok(edit.evidence.verification.ok)
  assert.equal(edit.evidence.added.length,6)
  const args={project:start.project,proposal:edit.proposal,cue:'failure',ms:450}
  const {inspection:{objects}}=await run('inspect',args)
  const item=id=>objects.find(o=>o.id===id)
  assert.equal(item('consumer').x,365)
  assert.equal(item('consumer').y,120)
  assert.equal(item('delay').turn,0.5)
  assert.equal(item('delay').description,'Worker → Wait')
  assert.equal(item('return').route,'elbow')
  assert.deepEqual(item('waiting').binding,{signal:'delayed',type:'u32',unit:'messages'})
  const kept=await run('history',{...base(start),proposal:edit.proposal,action:'accept'})
  const {bundle}=await run('export',{project:start.project,format:'bundle'})
  try {
    process.env.PHASEPAINT_HOME=join(home,'recipient')
    const restored=await run('open',{project:'recovered',bundle})
    assert.equal(restored.digest,kept.digest)
    assert.equal((await run('review',{project:'recovered'})).review.verification.ok,true)
    const update=await stage(restored,[{id:'consumer',set:{text:'Reader'}}],{mode:'restricted'})
    assert.ok(update.evidence.routes.some(r=>r.id==='delay'&&r.after==='Reader → Wait'))
    const undone=await run('history',{...base(restored),action:'undo'})
    assert.notEqual(undone.digest,restored.digest)
    assert.deepEqual((await run('export',{project:restored.project})).source.items,[])
  } finally {process.env.PHASEPAINT_HOME=home}
})

test('a saved drawing remains pinned, private and independently editable after the donor changes',async()=>{
  const start=await run('open',{project:'donor',example:'mail'})
  const {saved}=await run('history',{...base(start),action:'remember',target:'worker',include:['deliver'],
    name:'handoff',description:'Route from a worker to the receiving station'})
  const edit=await stage(start,[{id:'worker',set:{text:'Sorter'}}],{mode:'restricted'})
  const kept=await run('history',{...base(start),proposal:edit.proposal,action:'accept'})
  const search={query:'receiving worker',scope:'saved',compatibleWith:['directed-connection']}
  const {materials:[found],image}=await run('discover',{...search,preview:'frame'})
  assert.deepEqual(found,saved)
  assert.equal(image.mimeType,'image/png')
  assert.deepEqual(saved.ports,['delivered'])
  assert.equal(saved.capture.revision,1)
  const {material}=await run('export',found.capture)
  assert.equal(material.items[0].text,'Worker')
  const scoped=projectRunner({project:'donor',access:'read'})
  await assert.rejects(scoped('discover',search),/local/)
  assert.deepEqual((await scoped('export',found.capture)).material,material)
  const destination=await run('open',{project:'recipient',example:'mail'})
  const op={op:'useMaterial',material,ids:{worker:'spare',deliver:'handover'},
    at:[385,109],ports:{delivered:'worker'},cue:'normal'}
  const copied=await stage(destination,[op],{protect:['worker','retry']})
  assert.deepEqual(copied.evidence.cues,['normal'])
  assert.equal(copied.evidence.routes[0].after,'Worker → Worker')
  await run('history',{...base(kept),action:'forget',name:'handoff'})
  assert.deepEqual((await run('discover',search)).materials,[])
  const result=await run('inspect',{project:destination.project,proposal:copied.proposal,target:'handover',detail:'focus'})
  assert.equal(result.inspection.target.period,1200)
})

test('a link-only material binds two destination endpoints and never copies their paint',async()=>{
  const start=await run('open',{project:'route',example:'mail'})
  const material=await capture('route','hold')
  assert.deepEqual(material.items.map(o=>o.id),['hold'])
  const link={op:'useMaterial',material,ids:{hold:'turn'},ports:{worker:'delivered',shelf:'review'},cue:'drain'}
  const copy=await stage(start,[link])
  assert.deepEqual(copy.evidence.routes,[{id:'turn',before:null,after:'Delivered → Review'}])
  await assert.rejects(stage(start,[link],{protect:['drain']}),/protected/)
  await assert.rejects(stage(start,[link],{cue:'normal'}),/Outside/)
  await assert.rejects(stage(start,[link],{mode:'restricted'}))
  for(const bad of [{at:[0,0]},{ports:{worker:'delivered'}},{ports:{worker:'worker',shelf:'shelf'}},
    {ports:{worker:'worker',shelf:'review',other:'review'}},{ids:{hold:'worker'}}])
    await assert.rejects(stage(start,[{...link,...bad}]))
})

test('reject mixed cues, incompatible units, forged fields and oversized batches atomically',async()=>{
  const start=await run('open',{project:'wrong',example:'mail'})
  await assert.rejects(capture('wrong','hold',['send-review']),/cue/)
  await assert.rejects(capture('wrong','take',['take']),/unique/)
  await assert.rejects(capture('wrong','none'),/Unknown/)
  const block=await capture('wrong','inbox',['worker','take'])
  const add=pair(block)
  const bad=structuredClone(block)
  bad.items[0].onload='run()'
  await assert.rejects(stage(start,[{...add,material:bad}]),/checksum/)
  const {checksum,...body}=bad
  await assert.rejects(stage(start,[{...add,material:{...body,checksum:digest(body)}}]),/Unsupported/)
  for(const override of [{signals:{}},{signals:{waiting:'busy'}},{signals:{waiting:'invented'}},
    {at:[600,400]},{at:[-1,120]},{at:[400]},{ids:{worker:'unit'}},{ports:{worker:'unit'}}])
    await assert.rejects(stage(start,[{...add,...override}]))
  const many=Array.from({length:11},(_,i)=>({...add,ids:{inbox:'box-'+i,worker:'unit-'+i,take:'link-'+i}}))
  await assert.rejects(stage(start,many),/32/)
  assert.deepEqual((await run('history',{project:'wrong'})).proposals,[])
  await run('open',{project:'harbour',example:'harbour'})
  await run('open',{project:'timing',example:'timing'})
  await assert.rejects(capture('harbour','lamp',['post']),/drawing/)
  await assert.rejects(capture('timing','monitor'),/drawing/)
  await assert.rejects(run('export',{project:'wrong',include:['worker']}),/material/)
  await assert.rejects(run('history',{...base(start),action:'undo',include:['take']}),/remember/)
})

test('ink moves by its bounds and locked geometry and style survive transfer',async()=>{
  const source=example()
  source.cues[0].items.find(o=>o.id==='line-1').locked=true
  await run('open',{project:'ink',kind:'diagram',source})
  const stroke=await capture('ink','line-1')
  const ink=await run('open',{project:'ink'})
  await run('history',{...base(ink),action:'remember',target:'line-1',description:'Pinned underline',name:'line'})
  const {materials}=await run('discover',{scope:'saved',editable:false,query:'pinned underline'})
  assert.equal(materials.length,1)
  assert.deepEqual(materials[0].fields,[])
  const start=await run('open',{project:'copy-ink',example:'blank'})
  const edit=await stage(start,[{op:'useMaterial',ids:{'line-1':'underline'},material:stroke,at:[0,0]}])
  const item=(await run('export',{project:'copy-ink',proposal:edit.proposal})).source.items[0]
  assert.deepEqual(item.points[0],[0,4])
  assert.equal(item.locked,true)
  const kept=await run('history',{...base(start),action:'accept',proposal:edit.proposal})
  await assert.rejects(stage(kept,[{op:'move',id:'underline',x:10,y:15}]),/locked/)
})

test('the offline queue exercise preserves the rejected signal as well as the corrected one',async()=>{
  const prior=process.env.PHASEPAINT_HOME
  try {
    process.env.PHASEPAINT_HOME=join(home,'gallery')
    const result=await makeRetryStudy()
    assert.equal(result.checks.length,15)
    assert.ok(result.ok)
    const {bundle}=await run('export',{project:'retry',format:'bundle'})
    const copy=await run('open',{project:'second',bundle})
    const {proposals}=await run('history',{project:copy.project})
    assert.deepEqual(proposals.map(p=>p.decision.action),['reject','accept'])
    assert.deepEqual(proposals.map(p=>p.details.evidence.verification.checks[0].actual.value),[900,57])
    assert.deepEqual((await run('review',{project:copy.project})).review.verification,result)
    const {checksum,...body}=structuredClone(bundle)
    body.proposals[1].details.operations[0].material.items[0].text='Different role'
    await assert.rejects(run('open',{project:'wrong',bundle:{...body,checksum:digest(body)}}),/checksum/)
  } finally {process.env.PHASEPAINT_HOME=prior}
})

test('large discovery results still give text clients actionable capture handles within the text budget',async()=>{
  const {materials:[entry]}=await run('discover',{query:'queue',compatibleWith:['queue-signal']})
  const items=Array.from({length:120},(_,i)=>({...entry,key:'family/'+i}))
  const {result}=await dispatch({method:'tools/call',params:{name:'phasepaint_discover'}},()=>({materials:items}))
  const text=result.content[0].text
  assert.ok(text.length<=16384)
  const report=JSON.parse(text)
  assert.equal(report.total,120)
  assert.deepEqual(report.materials[0].capture,entry.capture)
  assert.deepEqual(report.materials[0].reference,entry.reference)
  assert.deepEqual(report.materials[0].signalOptions,entry.signalOptions)
  assert.deepEqual(report.materials[0].signals,entry.signals)
  assert.equal(result.structuredContent.materials.length,120)
})
