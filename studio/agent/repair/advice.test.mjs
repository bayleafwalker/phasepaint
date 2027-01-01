import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run} from '../index.mjs'
import {trials} from './fixtures.mjs'
import measured from './measured.json' with {type:'json'}

test('explicit direction ranks a between-sample fault without proposing or changing any source',async t=>{
  const prior=process.env.PHASEPAINT_HOME
  const root=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'ranker-'))
  t.after(()=>{
    if(prior===undefined) delete process.env.PHASEPAINT_HOME
    else process.env.PHASEPAINT_HOME=prior
    rmSync(root,{recursive:true,force:true})
  })
  const {source,subjects,fixes}=trials('inlet').find(r=>r.variant==='between-samples')
  const project='inlet'
  const start=await run('open',{project,kind:'painting',source})
  const result=await run('review',{project,directions:subjects})
  const {advice}=result
  assert.ok(advice.experimental)
  assert.equal(advice.modelDigest,measured.modelDigest)
  assert.ok(advice.suggestions.some(({operation:o})=>o.id===fixes[0].id&&o.field==='path'))
  assert.ok(advice.suggestions.length<=3)
  for(const {operation} of advice.suggestions) assert.ok(!Object.hasOwn(operation,'value'))
  assert.equal((await run('review',{project})).advice,undefined)
  await assert.rejects(run('review',{project,directions:[{...subjects[0],driver:'unknown'}]}))
  assert.deepEqual(await run('open',{project}),start)
  assert.deepEqual((await run('history',{project})).proposals,[])
})

test('colour advice for a switched-off light addresses the actual unlit colour',async()=>{
  const {example}=await import('../painting.mjs')
  const {edit,living}=await import('../composition.mjs')
  const {advise}=await import('./advice.mjs')
  const source=edit(example(),[{op:'bindLight',id:'lamp',intensity:0,unlit:'#eeeeee'}],[],{mode:'structure'})
  const result=advise(source,living(source),[{id:'lamp',driver:'tide',motion:'pulse',tone:'quiet'}])
  assert.equal(result.suggestions[0].operation.field,'unlit')
})
