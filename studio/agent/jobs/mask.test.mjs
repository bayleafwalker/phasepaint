import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run} from '../index.mjs'
import {digest} from '../store.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-mask-'))
after(()=>rmSync(home,{recursive:true,force:true}))
const mask={provider:'connected',layer:'new-pane',box:[14,23,18,29],color:'#ee9933',
  phases:{weather:[0,1],train:[0,1]},points:[[15,24]],protect:[[14,23,1,1]],maxPixels:2}
function queue({project,digest,revision},options=mask) {
  return run('generate',{project,digest,revision,brief:'Tint glass',recipe:'mask',action:'queue',mask:options})
}
function command({project,job},action,result) {
  return run('generate',{project,job,action,recipe:'mask',...(result?{result}:{})})
}
function coverage(...positions) {
  const values=Buffer.alloc(96*54)
  for(const [x,y] of positions) values[y*96+x]=255
  return values.toString('base64')
}

test('force interruptions and reject cross-project, revoked, duplicate and cancelled claims',async()=>{
  const base=await run('open',{project:'a',example:'platform'})
  await run('open',{project:'b',example:'platform'})
  const job=await queue(base)
  await assert.rejects(command({...job,project:'b'},'pull'),/Unknown mask job/)
  const {packet}=await command(job,'pull')
  assert.equal(packet.source,undefined)
  assert.equal((await command(job,'status')).claim,undefined)
  await assert.rejects(command(job,'pull'),/not queued/)
  assert.equal((await command(job,'retry')).state,'queued')
  const {packet:second}=await command(job,'pull')
  const result={claim:packet.claim,coverage:coverage([15,24])}
  await assert.rejects(command(job,'finish',result),/claim/)
  await command(job,'cancel')
  await assert.rejects(command(job,'finish',{...result,claim:second.claim}),/claim/)
  await assert.rejects(command(job,'retry'),/Cannot retry/)
  assert.equal((await run('history',{project:'a'})).proposals.length,0)
})

test('recompute scope on return, stage once, check operation provenance across bundle replay',async()=>{
  const base=await run('open',{project:'glass',example:'platform'})
  const allowed=coverage([14,23],[15,24],[16,24],[17,24])
  const job=await queue(base,{...mask,allowed})
  const {packet}=await command(job,'pull')
  const finish=coverage=>command(job,'finish',{claim:packet.claim,coverage})
  for(const outside of [[0,0],[14,23],[14,24]])
    await assert.rejects(finish(coverage(outside)),/scope or lock/)
  await assert.rejects(finish(coverage([15,24],[16,24],[17,24])),/budget/)
  await assert.rejects(finish('AA=='),/length/)
  await assert.rejects(command(job,'finish',{claim:packet.claim,coverage:allowed,op:'accept'}),/Invalid/)
  const staged=await finish(coverage([15,24]))
  assert.equal(staged.job,job.job)
  assert.equal(staged.provider.changedPixels,1)
  await assert.rejects(finish(coverage([15,24])),/claim/)
  assert.deepEqual(await run('open',{project:base.project}),base)
  const {bundle}=await run('export',{project:base.project,format:'bundle'})
  await run('open',{project:'copy',bundle})
  const {proposals}=await run('history',{project:'copy'})
  assert.equal(proposals.length,1)
  assert.deepEqual(proposals[0].details.provider,staged.provider)
  const {checksum,...body}=bundle
  body.proposals[0].details.provider.changedPixels=2
  await assert.rejects(run('open',{project:'altered',bundle:{...body,checksum:digest(body)}}),/count/)
  body.proposals[0].details.provider.changedPixels=1
  body.proposals[0].details.provider.coverageDigest='0'.repeat(64)
  await assert.rejects(run('open',{project:'forged',bundle:{...body,checksum:digest(body)}}),/provenance/)
})

test('bind requests to the source even when approval occurs while a worker runs',async()=>{
  const base=await run('open',{project:'stale',example:'station'})
  const {project,digest,revision}=base
  for(const bad of [{url:'file:///etc'}, {points:[[0,0]]}, {models:'/tmp'}, {phases:{}},
    {box:[0,0,500,500]}, {allowed:coverage([0,0])}, {provider:'difference'}])
    await assert.rejects(queue(base,{...mask,...bad}))
  await assert.rejects(queue({...base,digest:'wrong'}),/Stale/)
  const job=await queue(base)
  const {packet}=await command(job,'pull')
  const {proposal}=await run('edit',{project,digest,revision,intent:'New door paint',
    operations:[{op:'set',id:'door',field:'color',value:'#111122'}]})
  await run('history',{project,digest,revision,proposal,action:'accept'})
  await assert.rejects(command(job,'finish',{claim:packet.claim,coverage:coverage([15,24])}),/Stale/)
  assert.equal((await command(job,'cancel')).state,'cancelled')
})
