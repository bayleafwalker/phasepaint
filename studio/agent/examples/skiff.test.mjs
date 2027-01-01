import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run} from '../index.mjs'
import {liftSkiff,fitSkiff,compareSkiff} from './skiff.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-skiff-'))
after(()=>rmSync(home,{recursive:true,force:true}))

async function transfer(head,moving) {
  const {bundle}=await run('export',{project:head.project,format:'bundle'})
  assert.ok(!JSON.stringify(bundle).includes('iVBORw0KGgo'))
  const restored=await run('open',{project:'copy-'+head.project,bundle})
  assert.equal(restored.digest,head.digest)
  await compareSkiff({project:restored.project},moving)
}

test('a provider corrupting all other pixels changes none of them across all eight lifted poses',async()=>{
  const {head,report,count}=await liftSkiff()
  assert.ok(report.writablePixels<report.selectedPixels)
  assert.equal(count,8)
  await transfer(head,false)
})

test('recover the three-ink skiff on living water and match 87 unobserved cells after transfer',async()=>{
  const {head,heldOut,count}=await fitSkiff()
  assert.equal(heldOut,87)
  assert.equal(count,96)
  await transfer(head,true)
})
