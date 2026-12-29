import test from 'node:test'
import assert from 'node:assert/strict'
import {accepted,learn} from './choices.mjs'
import {methods,digest} from './pin-review.mjs'
import {dusk} from './dusk.mjs'

const project=id=>{
  const doc=dusk()
  doc.scene.id='study-'+id
  doc.scene.layers.find(l=>l.id==='willow').joints[1].pivot[0]+=id
  return doc
}
const entry={pose:1,spread:3,proposals:Object.fromEntries(methods.map(m=>[m,m==='hold'?[1,0]:[4,0]]))}
const report={method:'interpolate',filled:[0],layer:'willow',joint:'lamp',inspect:[entry]}
const choice=(doc,method='hold')=>accepted(doc,report,new Map([[1,method]]))

test('choice files omit artwork and raw pins, match context and reject reused subjects',async()=>{
  const a=project(1),b=project(2)
  const file=await choice(a)
  assert.deepEqual(Object.keys(file.rows[0]),['context','chosen','loss'])
  assert.deepEqual(file.rows[0].loss,[0,1000,1000,1000,1000,1000,1000])
  assert.doesNotMatch(JSON.stringify(file),/willow|lamp|study-|coverage|path|pose|color/)
  const rank=await learn(b,report,[file])
  assert.equal(rank(entry).order[0],'hold')
  assert.equal(rank(entry).support,1)
  await assert.rejects(learn(a,report,[file]),/distinct/)
  await assert.rejects(learn(b,report,[file,file]),/distinct/)
  const alias=structuredClone(a)
  alias.scene.id='other'
  await assert.rejects(learn(alias,report,[file]),/distinct/)
  const revision=project(3)
  revision.scene.id=a.scene.id
  await assert.rejects(learn(revision,report,[file]),/distinct/)
  const cross=await learn(b,{...report,joint:'bough'},[file])
  assert.equal(cross(entry).support,0)
  assert.equal(cross(entry).order[0],report.method)
  const wrap=await learn(b,{...report,filled:[0,11]},[file])
  assert.equal(wrap(entry).support,0)
  assert.equal(rank({...entry,spread:0}).support,0)
  await assert.rejects(accepted(a,{...report,inspect:[{...entry,spread:0}]},[[1,'hold']]),/agreed/)
})

test('rig-balanced choices resist duplicated decisions and malformed data',async()=>{
  const a=await choice(project(1)),b=await choice(project(2),'interpolate')
  const target=project(3)
  b.rows[0].loss[0]=555
  await assert.rejects(learn(target,report,[b]),/Damaged/)
  const seal=async file=>{
    const {checksum,...body}=file
    return {...body,checksum:await digest(body)}
  }
  b.rows=Array(150).fill(b.rows[0])
  assert.equal((await learn(target,report,[a,await seal(b)]))(entry).order[0],'hold')
  b.rows[0].loss[1]=-1
  await assert.rejects(learn(target,report,[await seal(b)]),/Invalid/)
  await assert.rejects(learn(target,report,[{...a,extra:1}]),/Expected/)
  await assert.rejects(learn(target,report,Array(33).fill(a)),/32/)
})
