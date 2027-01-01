import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import sharp from 'sharp'
import {run} from './index.mjs'
import {dispatch} from './mcp.mjs'
import {projectRunner} from './http.mjs'
import {digest} from './store.mjs'
import {background,capture,lantern,scene,vector,score} from './fitting/experiment.mjs'
import {render} from './painting.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-inputs-'))
after(()=>rmSync(home,{recursive:true,force:true}))
const raw={width:32,height:20,channels:3}
const encode=async rgb=>(await sharp(rgb,{raw}).png().toBuffer()).toString('base64')
const aligned=Array.from({length:8},(_,i)=>vector(i,i))
const all=[...aligned,vector(1,0)]
const sample=async phases=>({phases,png:await encode(capture(phases).rgb)})
const base=({project,revision,digest})=>({project,revision,digest})
async function request(project,turns=all) {
  const row=await run('open',{project,kind:'painting',source:background})
  const observations=await Promise.all(turns.map(sample))
  return {...base(row),recipe:'translation',brief:'Follow the harbour signal.',
    motion:{id:'lantern',slots:8,observations,protect:['water',[0,0,9,20]],
      checks:[{kind:'driver',target:'lantern',clock:'signal'}]}}
}
function altered(original,change) {
  const {checksum,...body}=structuredClone(original)
  change(body)
  return {...body,checksum:digest(body)}
}
const log=project=>run('history',{project})
const bundle=async project=>(await run('export',{project,format:'bundle'})).bundle

test('create an editable plate through MCP, see losses and replay without the PNG',async()=>{
  const project='ink'
  const {generators}=await run('discover')
  for(const name of ['plate','translation']) assert.ok(generators.find(g=>g.recipe===name))
  const png=await encode(capture(vector(0,0)).background)
  const a={project,recipe:'plate',brief:'At the quay',plate:{png,id:'still',clocks:['eddy','signal']}}
  for(const access of ['read','propose']) await assert.rejects(projectRunner({project,access})('generate',a),/Unavailable/)
  const {result}=await dispatch({method:'tools/call',params:{name:'phasepaint_generate',arguments:a}},
    projectRunner({project,access:'edit'}))
  assert.equal(result.isError,undefined)
  assert.equal(result.content[1].type,'image')
  const {report,revision}=result.structuredContent
  assert.equal(revision,1)
  assert.equal(report.error.changedPixels,0)
  assert.equal(report.colors,3)
  const pixels=async value=>sharp(Buffer.from(value,'base64')).removeAlpha().raw().toBuffer()
  assert.deepEqual(await pixels(result.content[1].data),await pixels(png))
  await assert.rejects(run('generate',a),/UNIQUE/)
  const b=await bundle(project)
  assert.ok(!JSON.stringify(b).includes(png))
  assert.deepEqual(b.source.layers.map(l=>l.id),report.layers)
  const copy=await run('open',{project:'copied',bundle:b})
  assert.equal(copy.digest,result.structuredContent.digest)
  for(const change of [
    b=>b.versions[0].note.plate.inputSize[1]++,
    b=>b.versions[0].note.plate.sourceDigest='0'.repeat(64),
    b=>b.versions[0].note.plate.png=png,
    b=>b.versions[0].note={generator:a}
  ]) await assert.rejects(run('open',{project:'invalid',bundle:altered(b,change)}),/plate receipt|built-in painting/)
  const reduced=await run('generate',{...a,project:'limited',plate:{...a.plate,colors:2,size:[16,16]}})
  assert.deepEqual(reduced.report.size,[16,10])
  assert.ok(reduced.report.quantized&&reduced.report.error.changedPixels>0)
  assert.equal((await run('open',{project:'limited-copy',bundle:await bundle('limited')})).digest,reduced.digest)
})

test('ask for a held observation before staging one recoverable motion over a changing plate',async()=>{
  const project='moving'
  const a=await request(project,aligned)
  const api=projectRunner({project,access:'edit'})
  const first=await api('generate',a)
  assert.equal(first.status,'ambiguous')
  assert.deepEqual(first.next,vector(1,0))
  assert.equal((await log(project)).proposals.length,0)
  a.motion.observations.push(await sample(first.next))
  const fit=await api('generate',a)
  assert.equal(fit.status,'fit')
  assert.deepEqual(fit.operations,[{op:'addLayer',layer:lantern}])
  assert.equal(fit.fit.observations.length,9)
  assert.equal(fit.evidence.verification.ok,true)
  assert.equal((await log(project)).revision,1)
  const proposal=fit.proposal
  const {source}=await run('export',{project,proposal})
  assert.deepEqual(source,scene(lantern))
  const preview=await run('review',{project,proposal,verifyPlayback:true})
  assert.equal(preview.playback.ok,true)
  const accepted=await run('history',{...base(a),action:'accept',proposal})
  await assert.rejects(api('generate',a),/Stale revision/)
  const archive=await bundle(project)
  for(const {png} of a.motion.observations) assert.ok(!JSON.stringify(archive).includes(png))
  const copy=await run('open',{project:'second',bundle:archive})
  assert.equal(copy.digest,accepted.digest)
  const reopened=await run('export',{project:'second'})
  assert.equal(score(reopened.source.layers.at(-1),a.motion.observations).heldErrors,0)
  assert.equal((await run('history',{...base(copy),action:'undo'})).digest,a.digest)
  for(const change of [
    d=>d.fit.observations.pop(),
    d=>d.fit.observations[0].rgbDigest='0'.repeat(64),
    d=>d.fit.observations[1].png='untrusted',
    d=>d.fit.observations=[],
    d=>d.fit.baseDigest='0'.repeat(64),
    d=>d.provider={}
  ]) {
    const b=altered(archive,b=>change(b.proposals[0].details))
    await assert.rejects(run('open',{project:'broken',bundle:b}),/receipt|multiple generators/)
  }
  await assert.rejects(run('open',{project:'broken'}),/Unknown project/)
})

test('incomplete or unsupported data, stale inputs, invalid locks and wrong projects never stage changes',async()=>{
  const project='insufficient'
  const a=await request(project)
  const one=a.motion.observations[0]
  const motion=extras=>run('generate',{...a,motion:{...a.motion,...extras}})
  assert.equal((await motion({observations:[one]})).status,'incomplete')
  const empty={...one,png:await encode(capture(one.phases).background)}
  assert.equal((await motion({observations:[empty]})).reason,'no-visible-ink')
  await assert.rejects(motion({protect:[[11,5,5,6]]}),/Protected/)
  await assert.rejects(motion({observations:[{...one,png:'https://example.invalid/a.png'}]}),/base64|PNG/)
  await assert.rejects(motion({observations:[{...one,png:(await render(background,{scale:2})).data}]}),/size/)
  await assert.rejects(motion({observations:[{...one,phases:{eddy:[0,1]}}]}),/count/)
  await assert.rejects(motion({observations:Array(2).fill({...one,png:'A'.repeat(3_000_000)})}),/4 MiB total/)
  await assert.rejects(motion({id:'water'}),/new layer/)
  await assert.rejects(motion({slots:1}),/slots/)
  await assert.rejects(run('generate',{...a,light:'#123456'}),/requires only/)
  await assert.rejects(run('generate',{...a,recipe:'plate'}),/requires only/)
  await assert.rejects(run('generate',{...a,digest:'wrong'}),/Stale/)
  await assert.rejects(run('generate',{...a,brief:' '}),/brief/)
  await assert.rejects(projectRunner({project:'foreign',access:'edit'})('generate',a),/assigned/)
  const doc=await run('open',{project:'paper',example:'timing'})
  await assert.rejects(run('generate',{...a,...base(doc)}),/requires a painting/)
  assert.equal((await log(project)).proposals.length,0)
})

test('failed authored checks and a damaged local receipt both prevent acceptance',async()=>{
  const project='review'
  const a=await request(project)
  const failed=await run('generate',{...a,motion:{...a.motion,checks:[{kind:'driver',target:'lantern',clock:'eddy'}]}})
  const accept=proposal=>run('history',{...base(a),proposal,action:'accept'})
  await assert.rejects(accept(failed.proposal),/checks failed/)
  const {proposal}=await run('generate',a)
  const {details}=(await log(project)).proposals.at(-1)
  details.fit.observations.pop()
  const db=new DatabaseSync(join(home,'studio.sqlite'))
  try {db.prepare('UPDATE proposals SET details=? WHERE proposal=?').run(JSON.stringify(details),proposal)}
  finally {db.close()}
  await assert.rejects(accept(proposal),/Motion receipt/)
  assert.equal((await log(project)).revision,1)
})

async function marked(project) {
  const scene={...background,layers:background.layers.slice(0,2)}
  const png=(await render(scene,{})).data
  scene.layers.push({id:'lamp',kind:'plate',color:'#f9a039',rect:[3,2,4,3]})
  const plate=(await render(scene,{})).data
  const row=await run('generate',{project,brief:'One signal',recipe:'plate',
    plate:{png:plate,id:'signal-paint',clocks:['wave','boat']}})
  const brief='Move the mark and keep the bank.'
  const lift={id:'signal',clock:'boat',rect:[3,2,4,3],path:[[0,0],[1,0],[2,0],[1,0]],
    protect:[[0,0,3,20]],checks:[{kind:'driver',target:'signal',clock:'boat'}]}
  return {a:{...base(row),brief,lift,recipe:'lift'},png}
}

test('one project can share a mask and receive a clipped proposal, without exporting any provider pixels outside it',async()=>{
  const project='masked'
  const {a,png}=await marked(project)
  const api=projectRunner({project,access:'edit'})
  const {result}=await dispatch({method:'tools/call',params:{name:'phasepaint_generate',arguments:a}},api)
  const {report,requestDigest,sourceView}=result.structuredContent
  assert.equal(report.exposedPixels,6)
  assert.deepEqual(sourceView,{project,revision:1})
  const mask=await sharp(Buffer.from(result.content[1].data,'base64')).greyscale().raw().toBuffer()
  assert.equal(mask.filter(b=>b===255).length,6)
  assert.equal(mask[2*32+4],255)
  assert.equal(mask[2*32+5],0)
  assert.equal((await log(project)).proposals.length,0)
  const supplied={...a,lift:{...a.lift,png,requestDigest}}
  await assert.rejects(api('generate',{...supplied,brief:'A different task'}),/Stale lift/)
  await assert.rejects(api('generate',{...supplied,lift:{...supplied.lift,path:[[0,0],[3,0]]}}),/Stale lift/)
  const correct=await api('generate',supplied)
  const full=await sharp(Buffer.from(png,'base64')).removeAlpha().raw().toBuffer()
  for(let i=0;i<mask.length;i++) if(!mask[i]) full.set([255,0,255],3*i)
  const untrusted=await encode(full)
  const clipped=await api('generate',{...a,lift:{...a.lift,png:untrusted,requestDigest}})
  assert.equal(correct.candidateDigest,clipped.candidateDigest)
  assert.deepEqual(correct.fit,clipped.fit)
  const accepted=await api('history',{...base(a),action:'accept',proposal:clipped.proposal})
  const b=await bundle(project)
  assert.ok(!JSON.stringify(b).includes(untrusted))
  assert.equal((await run('open',{project:'mask-copy',bundle:b})).digest,accepted.digest)
  for(const change of [
    d=>d.fit.maskDigest='0'.repeat(64),d=>d.fit.selection.path[1][0]++,d=>d.fit.backingDigest='0'.repeat(64),
    d=>d.fit.png=png,d=>d.protect=[],d=>d.fit.selection.unchecked=true
  ]) await assert.rejects(run('open',{project:'invalid',bundle:altered(b,b=>change(b.proposals[1].details))}),/lift receipt/i)
  await assert.rejects(api('generate',supplied),/Stale revision/)
})

test('exclude locked backing, then check every moved pose for new incursions before staging',async()=>{
  const project='protected'
  const {a,png}=await marked(project)
  const ask=extras=>run('generate',{...a,lift:{...a.lift,...extras}})
  const fixed={protect:[[3,2,1,3]]}
  const req=await ask(fixed)
  assert.equal(req.report.exposedPixels,6)
  assert.equal(req.report.writablePixels,3)
  const result=await ask({...fixed,png,requestDigest:req.requestDigest})
  assert.deepEqual(result.operations[0].layer.rect,[4,2,1,3])
  const crossing={protect:[[8,2,1,3]]}
  const {requestDigest}=await ask(crossing)
  await assert.rejects(ask({...crossing,png,requestDigest}),/Protected/)
  for(const [spec,message] of [
    [{protect:[[3,0,31,9]]},/protection/],[{protect:['missing']},/protected layer/],
    [{clock:'inland'},/lift clock/],[{png},/both/],[{requestDigest},/both/],
    [{id:'plate-f9a039'},/new lift/],[{id:'xx',unknown:true},/Invalid generate/]
  ]) await assert.rejects(ask(spec),message)
  const wrong=(await render(background,{scale:2})).data
  await assert.rejects(ask({...crossing,requestDigest,png:wrong}),/Replacement size/)
  assert.equal((await log(project)).proposals.length,1)
  const moving=await run('open',{project:'moving-plate',kind:'painting',source:background})
  await assert.rejects(run('generate',{...a,...base(moving)}),/static Living/)
  const diagram=await run('open',{project:'annotated',example:'timing'})
  await assert.rejects(run('generate',{...a,...base(diagram)}),/static Living/)
})
