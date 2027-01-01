import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run} from './index.mjs'
import {projectRunner} from './http.mjs'
import {digest} from './store.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-library-'))
after(()=>rmSync(home,{force:true,recursive:true}))
const base=({project,revision,digest})=>({project,revision,digest})
const stage=(start,operations,mode='structure')=>run('edit',{...base(start),intent:'Reuse the brush',mode,operations})
const accept=(start,{proposal})=>run('history',{...base(start),action:'accept',proposal})
const remember=(start,target,name,description)=>run('history',{...base(start),action:'remember',target,name,description})
const capture=async (start,target)=>(await run('export',{project:start.project,revision:start.revision,format:'material',target})).material

test('a saved light is tied to one immutable revision, not the current project or another agent',async()=>{
  const donor=await run('open',{project:'aava',example:'night-train'})
  const saved=await remember(donor,'headlamp','approach','A warm approach through trees')
  assert.equal(saved.revision,1)
  await assert.rejects(remember(donor,'beam','approach','Another layer'),/already saved/)
  const dim=await accept(donor,await stage(donor,[{op:'set',id:'headlamp',field:'intensity',value:0}],'restricted'))
  await assert.rejects(remember(donor,'headlamp','stale','Prior state'),/Stale/)
  const search={scope:'saved',query:'approach trees',compatibleWith:['linked-light'],preview:'frame'}
  const {materials,image}=await run('discover',search)
  assert.equal(materials.length,1)
  const [entry]=materials
  assert.equal(entry.key,'saved/aava/approach')
  assert.equal(image.mimeType,'image/png')
  assert.equal((await run('inspect',entry.inspect)).inspection.target.material.intensity,1)
  assert.equal((await run('render',entry.preview)).digest,donor.digest)
  const {material}=await run('export',entry.capture)
  assert.equal(material.sourceDigest,donor.digest)
  assert.equal(material.layer.id,'headlamp')
  const scoped=projectRunner({project:'test',access:'edit'})
  await assert.rejects(scoped('discover',search),/local/)
  assert.ok(!(await scoped('discover',{})).materials.some(m=>m.key===entry.key))
  await assert.rejects(scoped('history',{project:'test',action:'remember'}),/local/)
  await assert.rejects(scoped('export',entry.capture),/assigned/)
  await run('history',{...base(dim),action:'forget',name:'approach'})
  assert.equal((await run('discover',search)).materials.length,0)
  assert.equal((await run('open',{project:'aava'})).digest,dim.digest)
  assert.deepEqual(await capture(donor,'headlamp'),material)
})

test('reuse a weather-distorted reflection across projects and rebind its inputs before replay elsewhere',async()=>{
  const donor=await run('open',{project:'lit',example:'platform'})
  const material=await capture(donor,'reflection-14')
  const start=await run('open',{project:'harbour',example:'harbour'})
  const lamp={op:'bindLight',id:'lamp',intensity:1,unlit:'#101522'}
  const brush={op:'useMaterial',id:'gleam',material,at:[1,9],source:'lamp',receiver:'water',
    occludedBy:['post'],before:'post',clock:'tide'}
  const change=await stage(start,[lamp,brush])
  const p={project:start.project,proposal:change.proposal,target:'gleam',phases:{tide:[0,8],watch:[0,8]}}
  const {target}= (await run('inspect',p)).inspection
  assert.equal(target.material.source,'lamp')
  assert.equal(target.material.receiver,'water')
  assert.equal(target.material.distortion.clock,'tide')
  assert.equal(target.material.attenuation,0.65)
  const current=await accept(start,change)
  const {bundle}=await run('export',{project:start.project,format:'bundle'})
  const root=process.env.PHASEPAINT_HOME
  try {
    process.env.PHASEPAINT_HOME=join(root,'isolated')
    const copy=await run('open',{project:'new',bundle})
    assert.equal(copy.digest,current.digest)
    const off=await stage(copy,[{op:'set',id:'lamp',field:'intensity',value:0}],'restricted')
    assert.ok(off.evidence.comparisons[0].changedLayers.includes('gleam'))
    await assert.rejects(run('open',{project:donor.project}),/Unknown/)
  } finally {process.env.PHASEPAINT_HOME=root}
})

test('require explicit inputs and validate an imported material even if the transfer checksum is recomputed',async()=>{
  const start=await run('open',{project:'destination',example:'harbour'})
  const donor=await run('open',{project:'origin',example:'station'})
  const material=await capture(donor,'flake-0')
  const operation={op:'useMaterial',id:'spark',at:[0,0],material,clock:'watch'}
  for(const mutation of [{clock:'unknown'},{clock:undefined},{at:[1000,0]},{id:'lamp'},{source:'post'}])
    await assert.rejects(stage(start,[JSON.parse(JSON.stringify({...operation,...mutation}))]))
  const altered=structuredClone(material)
  altered.layer.path=[[0,0]]
  await assert.rejects(stage(start,[{...operation,material:altered}]),/checksum/)
  const {checksum,...body}=altered
  body.layer.rect=[0,0,-1,1]
  await assert.rejects(stage(start,[{...operation,material:{...body,checksum:digest(body)}}]),/integer/)
  assert.equal((await run('history',{project:start.project})).proposals.length,0)
  await assert.rejects(run('export',{project:donor.project,format:'material'}),/target/)
  await assert.rejects(remember(donor,'missing','incomplete','none'),/Unknown/)
})

test('every indexed example really converts at every authored combination of its independent clocks',async()=>{
  const {indexed}=await import('../../experiments/living/materials.mjs')
  const {prepare,renderValidated}=await import('../../experiments/living/render.mjs')
  const {clockSteps}=await import('./clocks.mjs')
  const {materials}=await run('discover',{compatibleWith:['indexed']})
  assert.ok(materials.length>=6)
  const checked=new Set()
  for(const entry of materials) {
    await run('open',entry.open)
    const {material}=await run('export',entry.capture)
    assert.equal(material.layer.id,entry.id)
    assert.equal(material.sourceDigest,entry.sourceDigest)
    const {inspection:{target}}=await run('inspect',entry.inspect)
    assert.deepEqual([...target.editable].sort(),[...entry.fields].sort())
    assert.equal(entry.inputs.includes('clock'),!!(material.layer.clock||material.control?.path))
    assert.equal(entry.inputs.includes('source'),!!material.control?.projection)
    if(checked.has(entry.example)) continue
    checked.add(entry.example)
    const {source}=await run('export',{project:entry.open.project,format:'living'})
    const scene=prepare(source)
    const axes=Object.entries(clockSteps(scene))
    const cells=axes.reduce((prior,[id,axis])=>prior.flatMap(p=>axis.map(v=>({...p,[id]:v}))),[{}])
    for(const phases of cells) {
      const data=renderValidated(scene,phases)
      const palette=indexed({width:scene.width,height:scene.height,data})
      assert.ok(palette.colors.length<=256)
    }
  }
  assert.deepEqual(checked,new Set(['harbour','station','platform','night-train','last-reach']))
  const search=await run('discover',{query:'warm window light reflected on wet snow',
    compatibleWith:['indexed','independent-clock'],editable:true,preview:'frame'})
  assert.equal(search.materials[0].id,'reflection-14')
  assert.equal(search.image.mimeType,'image/png')
  search.materials[0].fields.push('fake')
  assert.ok(!(await run('discover')).materials.some(m=>m.fields.includes('fake')))
})

test('reuse a moving emitter on a new clock, keeping its shape and independent source colours',async()=>{
  const donor=await run('open',{project:'east',example:'platform'})
  const start=await run('open',{project:'west',example:'station'})
  const material=await capture(donor,'headlamp')
  const {proposal}=await stage(start,[{op:'useMaterial',id:'traveller',material,at:[0,24],clock:'weather'}])
  const {inspection:{target}}=await run('inspect',{project:'west',proposal,target:'traveller'})
  assert.equal(target.clock,'weather')
  assert.equal(target.material.kind,'light')
  assert.equal(target.material.intensity,1)
  assert.deepEqual(target.rect,[0,24,2,2])
  assert.deepEqual((await run('export',{project:'west',proposal,format:'material',target:'traveller'})).material.layer.path,
    material.layer.path)
})
