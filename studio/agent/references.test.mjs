import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run} from './index.mjs'
import {projectRunner} from './http.mjs'
import {digest} from './store.mjs'
import {makeRetryStudy} from './examples/retry.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-reference-'))
after(()=>rmSync(home,{recursive:true,force:true}))
const base=({project,revision,digest})=>({project,revision,digest})
const insert=(start,material,options)=>({...base(start),intent:'Use a catalogue entry',mode:'structure',
  operations:[{op:'useMaterial',material,...options}]})
const chalk={id:'signal',at:[2,3],clock:'watch'}
const place={at:[80,130],ids:{inbox:'line',take:'receive',worker:'consumer'},signals:{waiting:'waiting'}}

test('every transferable example carries a compact reference, including groups and layers',async()=>{
  const {materials}=await run('discover')
  for(const entry of materials) {
    if(!entry.capture) {
      assert.equal(entry.reference,undefined)
      continue
    }
    assert.equal(entry.reference.key,entry.key)
    assert.equal(entry.reference.format,'phasepaint.material-reference/1')
    assert.match(entry.reference.digest,/^[0-9a-f]{64}$/)
    assert.ok(JSON.stringify(entry.reference).length<240)
  }
})

test('a scoped author can propose a built-in light without opening any other project',async()=>{
  const start=await run('open',{project:'scoped',example:'harbour'})
  const author=projectRunner({project:start.project,access:'propose'})
  const {materials:[card]}=await author('discover',{query:'harbour/lamp'})
  assert.ok(card.reference)
  for(const key of ['capture','open','inspect','preview']) assert.ok(!Object.hasOwn(card,key))
  const request=insert(start,card.reference,chalk)
  const staged=await author('edit',request)
  assert.deepEqual(staged.operations,request.operations)
  const {proposals:[record]}=await author('history',{project:start.project})
  const copy=record.details.operations[0].material
  assert.equal(copy.format,'phasepaint.material/1')
  assert.equal(copy.sourceDigest,card.sourceDigest)
  assert.equal(copy.layer.id,'lamp')
  const {inspection}=await author('inspect',{project:start.project,proposal:staged.proposal,target:'signal'})
  assert.equal(inspection.target.clock,'watch')
  await assert.rejects(run('open',{project:'study-harbour-lamp'}),/Unknown project/)
  await assert.rejects(author('history',{...base(start),action:'accept',proposal:staged.proposal}),/Unavailable/)
})

test('a saved selection binds the exact items even when a name is reused on the same revision',async()=>{
  const donor=await run('open',{project:'desk',example:'mail'})
  const slot={...base(donor),name:'path',target:'inbox',description:'Route to worker'}
  const {saved}=await run('history',{...slot,action:'remember',include:['worker','take']})
  const {materials:[card]}=await run('discover',{query:slot.description,scope:'saved'})
  assert.ok(card.reference)
  assert.deepEqual(saved.reference,card.reference)
  const start=await run('open',{project:'new',example:'blank'})
  const request=insert(start,card.reference,place)
  const scoped=projectRunner({project:start.project,access:'edit'})
  await assert.rejects(scoped('edit',request),/local workspace/)
  const staged=await run('edit',request)
  await run('history',{...slot,action:'forget'})
  await assert.rejects(run('edit',request),/Unknown material reference/)
  const {saved:replacement}=await run('history',{...slot,action:'remember',include:['worker']})
  assert.equal(replacement.sourceDigest,card.sourceDigest)
  assert.notDeepEqual(replacement.reference,card.reference)
  await assert.rejects(run('edit',request),/Stale material reference/)
  const accepted=await run('history',{...base(start),action:'accept',proposal:staged.proposal})
  const {bundle}=await run('export',{project:start.project,format:'bundle'})
  const {checksum,...body}=bundle
  const material=body.proposals[0].details.operations[0].material
  assert.deepEqual(material.items.map(o=>o.id),['inbox','worker','take'])
  assert.equal(material.sourceDigest,donor.digest)
  const remote=join(home,'recipient')
  process.env.PHASEPAINT_HOME=remote
  try {
    assert.equal((await run('open',{project:'import',bundle})).digest,accepted.digest)
    const {inspection}=await run('inspect',{project:'import',target:'receive'})
    assert.equal(inspection.target.description,'Inbox → Worker')
    await assert.rejects(run('open',{project:donor.project}),/Unknown project/)
  } finally {process.env.PHASEPAINT_HOME=home}
  // Bundle replay must never resolve a reference against the importing store.
  body.proposals[0].details.operations[0].material=card.reference
  await assert.rejects(run('open',{project:'tampered',bundle:{...body,checksum:digest(body)}}),/material/i)
})

test('the offline queue exercise needs one project and all its edits replay from embedded copies',async()=>{
  assert.ok((await makeRetryStudy('retry')).ok)
  for(const id of ['worker','inbox','deliver','delivered','hold'])
    await assert.rejects(run('open',{project:'study-mail-'+id}),/Unknown project/)
  const {proposals}=await run('history',{project:'retry'})
  for(const p of proposals) assert.deepEqual(p.details.operations.slice(0,4)
    .map(op=>op.material.format),Array(4).fill('phasepaint.drawing-material/1'))
})

test('bad, extra and transplanted reference fields leave no pending edit',async()=>{
  const start=await run('open',{project:'bad',example:'harbour'})
  const {materials:[{reference:ref}]}=await run('discover',{query:'harbour/lamp'})
  assert.ok(ref)
  for(const material of [{...ref,key:'mail/inbox'},{...ref,key:'timing/monitor'},
    {...ref,key:'no/such'}, {...ref,key:['saved','private','key']},{...ref,project:'secret'},
    {...ref,digest:'0'.repeat(64)},{format:ref.format}]) {
    await assert.rejects(run('edit',insert(start,material,chalk)),/material reference/i)
  }
  assert.deepEqual((await run('history',{project:start.project})).proposals,[])
})
