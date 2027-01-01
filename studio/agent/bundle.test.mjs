import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {run} from './index.mjs'
import {digest} from './store.mjs'

const root=mkdtempSync(join(tmpdir(),'studio-transfer-'))
after(()=>rmSync(root,{recursive:true,force:true}))
const host=name=>process.env.PHASEPAINT_HOME=join(root,name)
const base=({project,revision,digest})=>({project,revision,digest})
const repair={intent:'Lamp follows watch',operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}],
  protect:['water','post',[8,0,1,12]]}

test('transfer decided, stale and pending proposals to a fresh store and resume with the original IDs',async()=>{
  host('first')
  const project='dock'
  const original=base(await run('open',{project,example:'harbour'}))
  const rejected=await run('edit',{...original,...repair})
  await run('history',{...original,action:'reject',proposal:rejected.proposal,actor:'artist',reason:'inspect the crossing first'})
  const stale=await run('edit',{...original,...repair})
  const pending=await run('edit',{...original,...repair})
  const saved=base(await run('history',{...original,action:'accept',proposal:pending.proposal}))
  const undone=base(await run('history',{...saved,action:'undo'}))
  const next=await run('edit',{...undone,...repair})
  const history=await run('history',{project})
  const {bundle}=await run('export',{project,format:'bundle'})
  await assert.rejects(run('export',{project,revision:0,format:'bundle'}),/whole project/)
  await assert.rejects(run('open',{project,bundle}),/UNIQUE/)
  const copy=await run('open',{project:'clone',bundle})
  assert.equal(copy.digest,original.digest)
  await run('history',{...base(copy),action:'reject',proposal:next.proposal})
  assert.deepEqual(await run('history',{project}),history)
  host('second')
  assert.deepEqual(base(await run('open',{project,bundle:JSON.parse(JSON.stringify(bundle))})),undone)
  assert.deepEqual(await run('history',{project}),history)
  await assert.rejects(run('history',{...undone,action:'accept',proposal:stale.proposal}),/Stale/)
  const restored=await run('history',{...undone,action:'accept',proposal:next.proposal})
  assert.equal(restored.digest,saved.digest)
  assert.equal(restored.revision,4)
  assert.equal((await run('export',{project,revision:1})).source.layers[1].clock,'tide')
})

test('replay diagram edits, restore and undo without resetting the Drawing desk revision',async()=>{
  host('diagrams')
  const project='office'
  const start=base(await run('open',{project,example:'mail'}))
  const {proposal}=await run('edit',{...start,intent:'Reverse the return',cue:'retry',
    operations:[{id:'hold',set:{reverse:true}}],protect:['inbox']})
  const applied=await run('history',{...start,proposal,action:'accept',actor:'artist'})
  const saved=await run('history',{...base(applied),action:'restore',to:1})
  await run('history',{...base(saved),action:'undo'})
  const {bundle}=await run('export',{project,format:'bundle'})
  await run('open',{project:'other',bundle})
  const result=await run('inspect',{project:'other',cue:'retry'})
  assert.equal(result.inspection.revision,4)
  assert.equal(result.inspection.objects.find(o=>o.id==='hold').description,'Wait → Worker')
})

test('refuse altered archives, forged decisions and unsafe replays without reserving the name',async()=>{
  host('tampered')
  const start=base(await run('open',{project:'dock',example:'harbour'}))
  const {proposal}=await run('edit',{...start,...repair})
  await run('history',{...start,proposal,action:'accept'})
  const {bundle}=await run('export',{project:'dock',format:'bundle'})
  const project='recovered'
  await assert.rejects(run('open',{project,bundle:{...bundle,checksum:'x'}}),/checksum/)
  for(const mutate of [
    b=>b.versions[1].digest='x',
    b=>b.proposals[0].digest='x',
    b=>b.proposals[0].details.candidateDigest='x',
    b=>b.proposals[0].details.protect=['lamp'],
    b=>b.proposals[0].decision.action='reject',
    b=>b.proposals.push(b.proposals[0]),
    b=>b.versions.pop(),
    b=>b.versions[1].note.proposal='bogus',
    b=>b.versions[1].note.actor='synthetic',
    b=>b.proposals[0].details.operations[0].field='id',
  ]) {
    const {checksum,...body}=structuredClone(bundle)
    mutate(body)
    await assert.rejects(run('open',{project,bundle:{...body,checksum:digest(body)}}))
    await assert.rejects(run('open',{project}),/Unknown project/)
  }
  await run('open',{project,bundle})
})

test('older local stores keep proposal IDs and isolate decisions after a same-store transfer',async()=>{
  host('legacy')
  const start=base(await run('open',{project:'existing',example:'harbour'}))
  const {proposal}=await run('edit',{...start,...repair})
  const db=new DatabaseSync(join(process.env.PHASEPAINT_HOME,'studio.sqlite'))
  db.exec(`ALTER TABLE proposals RENAME TO new_table;
    CREATE TABLE proposals(project TEXT,proposal TEXT PRIMARY KEY,revision INTEGER,digest TEXT,
       source TEXT,details TEXT,decision TEXT);
    INSERT INTO proposals SELECT * FROM new_table;
    DROP TABLE new_table;`)
  db.close()
  const {bundle}=await run('export',{project:start.project,format:'bundle'})
  const copy=await run('open',{project:'duplicate',bundle})
  await run('history',{...base(copy),action:'accept',proposal})
  await run('history',{...start,action:'reject',proposal})
  const {proposals}=await run('history',{project:'duplicate'})
  assert.equal(proposals[0].decision.action,'accept')
})

test('fresh drawing uses explicit structural mode and replays its topology',async()=>{
  host('blank')
  const project='network'
  const start=base(await run('open',{project,example:'blank'}))
  const node=(id,x)=>({id,type:'box',text:id,x,y:100,w:160,h:70,tone:'pine',size:24,lang:'en',align:'center'})
  const operations=[{op:'add',item:node('reader',50)},{op:'add',item:node('writer',350)},
    {op:'add',item:{id:'transfer',type:'link',from:'reader',to:'writer',route:'straight',period:800,reverse:false,tone:'ocean'}}]
  const args={...start,intent:'Show a transfer',operations}
  await assert.rejects(run('edit',args))
  const {proposal,evidence}=await run('edit',{...args,mode:'structure'})
  assert.deepEqual(evidence.added,['reader','writer','transfer'])
  await run('history',{...start,proposal,action:'accept'})
  const {bundle}=await run('export',{project,format:'bundle'})
  const recovered=await run('open',{project:'network-copy',bundle})
  const {inspection}=await run('inspect',{project:recovered.project})
  assert.equal(inspection.objects.find(o=>o.id==='transfer').description,'reader → writer')
})

test('SDK passes next-change and playback options through to independent readers',async()=>{
  host('clocks')
  const project='lamp'
  const start=base(await run('open',{project,example:'harbour'}))
  const {proposal}=await run('edit',{...start,...repair})
  const {inspection}=await run('inspect',{project,proposal,pixel:[2,4],nextChange:true,clock:'watch'})
  assert.deepEqual(inspection.nextChange.clocks.watch.change.phases.watch,[2,8])
  assert.deepEqual(inspection.owners[0].sources[0].local,[0,0])
  const result=await run('review',{project,proposal,maxCrops:1,verifyPlayback:true})
  assert.equal(result.playback.ok,true)
  assert.equal(result.beforePlayback.ok,true)
  assert.equal(result.regions.length,1)
  assert.notEqual(result.playback.witnesses[0].rgbaSha256,result.beforePlayback.witnesses[0].rgbaSha256)
  assert.deepEqual(result.playback.witnesses[0].phases,result.review.observations[0].phases)
})

test('stored candidate and version data must still match their recorded digests',async()=>{
  host('corruption')
  const project='dock'
  const start=base(await run('open',{project,example:'harbour'}))
  const {proposal}=await run('edit',{...start,...repair})
  const db=new DatabaseSync(join(process.env.PHASEPAINT_HOME,'studio.sqlite'))
  try {
    db.prepare('UPDATE proposals SET source=? WHERE project=?').run('{}',project)
    await assert.rejects(run('history',{...start,action:'accept',proposal}),/proposal digest mismatch/)
    assert.equal((await run('open',{project})).revision,1)
    db.prepare('UPDATE versions SET source=? WHERE project=?').run('{}',project)
    await assert.rejects(run('open',{project}),/revision digest mismatch/)
  } finally { db.close() }
})

test('consecutive undo walks back through real edits and the bundle retains the history',async()=>{
  host('cursor')
  const project='two-steps'
  const start=await run('open',{project,example:'harbour'})
  const apply=async(row,field,value)=>{
    const {proposal}=await run('edit',{...base(row),intent:'Calibrate lamp',operations:[{op:'set',id:'lamp',field,value}]})
    return run('history',{...base(row),proposal,action:'accept'})
  }
  const first=await apply(start,'clock','watch')
  const second=await apply(first,'color','#d4ddfb')
  const undo=row=>run('history',{...base(row),action:'undo'})
  const step=await undo(second)
  assert.equal(step.digest,first.digest)
  const reset=await undo(step)
  assert.equal(reset.digest,start.digest)
  assert.equal(reset.revision,5)
  await assert.rejects(undo(reset),/existing revision/)
  const newPath=await apply(reset,'color','#ffffff')
  const again=await undo(newPath)
  assert.equal(again.digest,start.digest)
  await assert.rejects(undo(again),/existing revision/)
  const {bundle}=await run('export',{project,format:'bundle'})
  const copy=await run('open',{project:'walk',bundle})
  assert.equal(copy.digest,start.digest)
  assert.equal(copy.revision,7)
  const restored=await run('history',{...base(copy),action:'restore',to:3})
  assert.equal(restored.digest,second.digest)
  assert.equal((await undo(restored)).digest,start.digest)
})
