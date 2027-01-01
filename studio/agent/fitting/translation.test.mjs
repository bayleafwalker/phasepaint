import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {run} from '../index.mjs'
import {fitTranslation} from './translation.mjs'
import {background,capture,lantern,recover,score,settings,vector} from './experiment.mjs'

const fit=observations=>fitTranslation({...settings,observations})

test('one independent intervention resolves synchronized ambiguity and predicts unseen cells',()=>{
  const {aligned,ambiguous,observations,fit:result}=recover()
  assert.deepEqual(ambiguous,{status:'ambiguous',candidates:['eddy','signal'],next:vector(1,0)})
  assert.equal(result.status,'fit')
  assert.deepEqual(result.layer,lantern)
  assert.deepEqual(fit([...observations].reverse()).layer,lantern)
  const wrong={...lantern,clock:'eddy'}
  assert.deepEqual(score(wrong,aligned),{seen:8,seenErrors:0,held:56,heldErrors:54,pairs:48,leaks:42})
  assert.deepEqual(score(wrong,observations),{seen:9,seenErrors:1,held:55,heldErrors:53,pairs:47,leaks:41})
  assert.deepEqual(score(result.layer,observations),{seen:9,seenErrors:0,held:55,heldErrors:0,pairs:47,leaks:0})
})

test('missing poses, ambiguous partial drivers, constant poses and contradictory motion abstain',()=>{
  const row=capture(vector(0,0))
  const partial=fit([row,capture(vector(0,1))])
  assert.deepEqual(partial,{status:'incomplete',candidates:['signal'],next:vector(0,2)})
  // Two equal holds on the true driver allow an alternative with slot 4 unseen.
  const aliased=Array.from({length:8},(_,i)=>capture(vector(i===4?3:i,i)))
  assert.equal(fit(aliased).status,'ambiguous')
  const staticRows=Array.from({length:8},(_,i)=>({...row,phases:vector(i,i)}))
  assert.equal(fit(staticRows).reason,'static')
  const moved=capture(vector(0,1))
  assert.equal(fit([row,moved,{...moved,phases:vector(1,0)}]).reason,'no-single-driver')
})

test('reject deformation, colour ambiguity, no contribution and malformed inputs',()=>{
  const a=capture(vector(0,0))
  const b=capture(vector(1,1))
  const changed=b.rgb.findIndex((v,i)=>v!==b.background[i])
  const first=changed-changed%3
  const damaged=()=>({...b,rgb:Buffer.from(b.rgb),background:Buffer.from(b.background)})
  const hole=damaged()
  hole.background.copy(hole.rgb,first,first,first+3)
  assert.equal(fit([a,hole]).reason,'changing-mask')
  const tint=damaged()
  tint.rgb[first]^=1
  assert.equal(fit([a,tint]).reason,'multiple-colours')
  const hidden=damaged()
  hidden.rgb.copy(hidden.background,first,first,first+3)
  assert.equal(fit([a,hidden]).reason,'ambiguous-coverage')
  assert.equal(fit([{...a,rgb:a.background}]).reason,'no-visible-ink')
  assert.throws(()=>fit([{...a,rgb:Buffer.alloc(10)}]),/RGB8/)
  assert.throws(()=>fit([{...a,phases:{eddy:[0,1]}}]),/phase/)
  assert.throws(()=>fit([{...a,phases:vector(0,8)}]),/phase/)
  assert.throws(()=>fitTranslation({...settings,slots:385,observations:[a]}),/slots/)
  assert.throws(()=>fitTranslation({...settings,width:2048,height:2048,observations:Array(4).fill(a)}),/million/)
})

test('stage, review, accept, replay a Studio bundle and independently recolour the recovered layer',async t=>{
  const prior=process.env.PHASEPAINT_HOME
  const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'phasepaint-fit-'))
  t.after(()=>{
    if(prior===undefined) delete process.env.PHASEPAINT_HOME
    else process.env.PHASEPAINT_HOME=prior
    rmSync(home,{recursive:true,force:true})
  })
  const {fit:result,observations}=recover()
  const project='study'
  const {revision,digest}=await run('open',{project,kind:'painting',source:background})
  const base={project,revision,digest}
  const args={...base,operations:result.operations,intent:'Follow the lantern signal',protect:['current']}
  await assert.rejects(run('edit',args),/structure/)
  const {proposal}=await run('edit',{...args,mode:'structure'})
  const {review}=await run('review',{project,proposal})
  assert.equal(review.frames,64)
  assert.deepEqual(review.comparisons[0].changedLayers,['lantern'])
  assert.deepEqual((await run('export',{project})).source,background)
  await run('history',{...base,proposal,action:'accept',actor:'synthetic'})
  const {bundle}=await run('export',{project,format:'bundle'})
  const saved=await run('open',{project:'copy',bundle})
  const {source}=await run('export',{project:'copy'})
  assert.deepEqual(source.layers.slice(0,-1),background.layers)
  assert.equal(score(source.layers.at(-1),observations).heldErrors,0)
  const recolour=await run('edit',{project:'copy',revision:saved.revision,digest:saved.digest,
    operations:[{op:'set',id:'lantern',field:'color',value:'#88ccff'}],intent:'Cool the lantern'})
  const preview=await run('export',{project:'copy',proposal:recolour.proposal})
  assert.deepEqual(preview.source.layers.at(-1),{...lantern,color:'#88ccff'})
})
