import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {run} from './index.mjs'
import {dispatch} from './mcp.mjs'
import {digest} from './store.mjs'
import {example} from './painting.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-verification-'))
after(()=>rmSync(home,{force:true,recursive:true}))
const base=({project,revision,digest})=>({project,revision,digest})
const stage=(first,operations,checks)=>run('edit',{...base(first),intent:'Keep the brief true',checks,operations})
const decide=(first,proposal,action='accept')=>run('history',{...base(first),action,proposal,actor:'synthetic'})
const driver={kind:'driver',target:'lamp',clock:'watch'}
const phases={tide:[0,8],watch:[6,8]}
const dockChecks=[driver,
  {kind:'owner',pixel:[8,4],phases,visible:'post',includes:['lamp','water']},
  {kind:'owner',pixel:[2,4],phases,visible:'water'}]
const repair=[{op:'set',id:'lamp',field:'clock',value:'watch'}]
const paint=[{op:'set',id:'lamp',field:'color',value:'#ffbb66'}]

test('a failed pixel check shows a bounded crop and leaves executable observations pinned to the checked version',async()=>{
  const project='witness'
  const start=await run('open',{project,example:'harbour'})
  const checks=dockChecks
  const reply=await run('review',{project,checks,verifyPlayback:true,phases:{tide:[0,1],watch:[3,4]}})
  assert.equal(reply.checkImage,1)
  assert.equal(reply.playback.witnesses.length,1)
  const {inspect,render,crop}=reply.checkViews[reply.checkImage]
  assert.deepEqual(inspect.pixel,[8,4])
  assert.deepEqual(render.phases,phases)
  assert.equal(inspect.revision,1)
  assert.equal(crop.revision,1)
  assert.equal(reply.image.mimeType,'image/png')
  assert.ok(reply.image.width<=384 && reply.image.height<=240)
  const fix=await stage(start,repair,checks)
  const {checkViews}=await run('review',{project,proposal:fix.proposal})
  assert.equal(checkViews[0].inspect.proposal,fix.proposal)
  await decide(start,fix.proposal)
  assert.equal((await run('inspect',reply.checkViews[0].inspect)).inspection.target.clock,'tide')
  assert.equal((await run('inspect',checkViews[0].inspect)).inspection.target.clock,'watch')
  assert.deepEqual((await run('render',crop)).image,reply.image)
  assert.deepEqual((await run('inspect',inspect)).inspection.owners.map(o=>o.id),['post','water'])
  assert.equal((await run('review',{project})).image,undefined)
})

test('a visual change cannot satisfy the wrong driver, even with fabricated saved evidence',async()=>{
  const project='harbour'
  const first=await run('open',{project,example:'harbour'})
  const result=await stage(first,paint,dockChecks)
  const {proposal,evidence:{verification}}=result
  assert.equal(verification.ok,false)
  assert.deepEqual(verification.checks[0],{expect:driver,actual:{clock:'tide'},ok:false})
  assert.equal(verification.layerPixels,16*12*3*2)
  assert.deepEqual(verification.checks.map(c=>c.ok),[false,false,false])
  const inspection=await run('review',{project,proposal,verifyPlayback:true})
  assert.deepEqual(inspection.review.verification,verification)
  assert.ok(inspection.playback.ok)
  assert.ok(inspection.playback.witnesses.some(w=>w.phases.watch[0]===6))
  const db=new DatabaseSync(join(home,'studio.sqlite'))
  try {
    const row=db.prepare('SELECT details FROM proposals WHERE proposal=?').get(proposal)
    const details=JSON.parse(row.details)
    details.evidence.verification.ok=true
    db.prepare('UPDATE proposals SET details=? WHERE proposal=?').run(JSON.stringify(details),proposal)
  } finally {db.close()}
  await assert.rejects(decide(first,proposal),/checks failed/)
  assert.equal((await run('open',{project})).revision,1)
  assert.equal((await run('history',{project})).proposals[0].decision,null)
  await decide(first,proposal,'reject')
  const good=await stage(first,repair,dockChecks)
  assert.equal(good.evidence.verification.ok,true)
  const kept=await decide(first,good.proposal)
  const {review}=await run('review',{project})
  assert.equal(review.verification.ok,true)
  assert.equal(kept.revision,2)
  assert.deepEqual(review.verification.checks[1].actual.stack,['post','lamp','water'])
  const {bundle}=await run('export',{project,format:'bundle'})
  const copy=await run('open',{project:'second',bundle})
  assert.equal(copy.digest,kept.digest)
  assert.deepEqual((await run('review',{project:'second'})).review.verification,review.verification)
  const history=await run('history',{project:'second'})
  assert.equal(history.proposals[0].details.evidence.verification.ok,false)
  const {checksum,...body}=structuredClone(bundle)
  body.proposals[1].details.checks[0].clock='tide'
  await assert.rejects(run('open',{project:'lie',bundle:{...body,checksum:digest(body)}}),/fails checks/)
  await assert.rejects(run('open',{project:'lie'}),/Unknown project/)
})

test('pending expectations replay, failed checks cannot be hidden by a valid extra check or an MCP client',async()=>{
  const first=await run('open',{project:'one',example:'harbour'})
  const fail=await stage(first,paint,[driver])
  const {bundle}=await run('export',{project:'one',format:'bundle'})
  const copy=await run('open',{project:'two',bundle})
  const checks=[{kind:'driver',target:'post',clock:null}]
  const {review,checkViews}=await run('review',{project:'two',proposal:fail.proposal,checks})
  assert.equal(checkViews[0].inspect.project,'two')
  assert.equal((await run('inspect',checkViews[0].inspect)).inspection.target.clock,'tide')
  assert.deepEqual(review.verification.checks.map(c=>c.ok),[false,true])
  const {result}=await dispatch({method:'tools/call',params:{name:'phasepaint_history',
    arguments:{...base(copy),action:'accept',proposal:fail.proposal}}})
  assert.equal(result.isError,true)
  assert.match(result.content[0].text,/checks failed/)
  assert.equal((await run('open',{project:'two'})).revision,1)
  const correct=example()
  correct.layers[1].clock='watch'
  const comparison=await run('review',{project:'two',candidates:[correct],checks:dockChecks})
  assert.equal(comparison.review.verification.ok,false)
  assert.equal(comparison.review.comparisons[0].verification.ok,true)
  assert.deepEqual(comparison.review.matchingCandidates,[1])
  const matches=async checks=>(await run('review',{project:'two',candidates:[correct],checks})).review.matchingCandidates
  assert.deepEqual(await matches(checks),[0,1])
  assert.deepEqual(await matches([{...driver,clock:'tide'}]),[0])
  assert.deepEqual(await matches([{...driver,clock:'unknown'}]),[])
})

test('MCP returns a checked crop and repeatable observations even when the light or a layer was removed',async()=>{
  const project='mcp-witness'
  await run('open',{project,example:'harbour'})
  const light={kind:'light',target:'removed',pixel:[0,0],reason:'covered',phases}
  const {result}=await dispatch({method:'tools/call',params:{name:'phasepaint_review',
    arguments:{project,checks:[light,{...driver,target:'removed'}]}}})
  const {checkImage,checkViews,review}=result.structuredContent
  assert.equal(checkImage,0)
  assert.equal(result.content[1].mimeType,'image/png')
  assert.equal(review.verification.checks[0].actual.found,false)
  for(const view of checkViews) {
    assert.equal(view.inspect.target,undefined)
    await run('inspect',view.inspect)
    await run('render',view.render)
  }
  await assert.rejects(run('review',{project,checks:[{...light,pixel:[16,0]}]}),/Pixel outside/)
})

test('an authored light assertion sees an extinguished footprint or its obstruction and verifies true events',async()=>{
  const project='aava'
  const head=await run('open',{project,example:'night-train'})
  const early={train:[0,12],weather:[1,4]},late={train:[8,12],weather:[1,4]}
  const light={kind:'light',target:'waiting-room',pixel:[74,55],source:'waiting-room',contributor:'window-reflection'}
  const checks=[
    {...light,phases:early,reason:'responds'},{...light,phases:late,reason:'covered'},
    {kind:'event',phases:early,id:'passing',active:false},{kind:'event',phases:late,id:'passing',active:true},
    {kind:'owner',phases:early,pixel:light.pixel,visible:'platform'},
    {kind:'driver',target:'beam',clock:'train'}
  ]
  const change=await stage(head,[{op:'set',id:'waiting-room',field:'intensity',value:0}],checks)
  const {verification}=change.evidence
  assert.ok(verification.ok)
  assert.ok(verification.checks[1].actual.coveredBy.includes('carriage'))
  const {playback}=await run('review',{project,proposal:change.proposal,verifyPlayback:true})
  assert.ok(playback.witnesses.some(w=>w.phases.train[0]===8&&w.phases.weather[0]===1))
  const dark=await decide(head,change.proposal)
  const test=await stage(dark,[{op:'set',id:'headlamp',field:'intensity',value:0}],[checks.at(-1)])
  assert.equal(test.evidence.verification.ok,true)
  const {review}=await run('review',{project,checks:[
    {kind:'event',phases:early,id:'fiction',active:false},
    {kind:'driver',target:'missing',clock:null},{...light,phases:early,target:'platform',reason:'outside-footprint'}]})
  for(const entry of review.verification.checks.slice(-3)) assert.deepEqual(entry.actual,{found:false})
  assert.equal(review.verification.ok,false)
})

test('a diagram can preserve a stale measurement and require a correct recovery in the same proposal',async()=>{
  const project='controller'
  const start=await run('open',{project,example:'timing'})
  const late={kind:'signal',cue:'recover',ms:123,field:'margin',value:-1}
  const checks=[late,{...late,field:'measuredMargin'},{...late,field:'nextVoltage',value:4},
    {...late,field:'measuredMargin',state:{freeze:true},value:1},
    {...late,field:'recovery',state:{freeze:true},value:'Retry'},
    {...late,field:'violation',state:{delay:2},value:false}]
  const delay={id:'path',set:{delay:3}}
  const wrong=await stage(start,[delay,{id:'monitor',set:{freeze:true}}],checks)
  assert.deepEqual(wrong.evidence.verification.checks.map(c=>c.ok),[true,false,false,true,true,true])
  const {checkViews}=await run('review',{project,proposal:wrong.proposal})
  assert.deepEqual(checkViews[3].render.state,{freeze:true})
  assert.equal(checkViews[3].render.ms,123)
  const {inspection}=await run('inspect',checkViews[1].inspect)
  assert.equal(inspection.cue,'recover')
  assert.equal(inspection.signals.measuredMargin,1)
  await assert.rejects(decide(start,wrong.proposal),/checks failed/)
  await decide(start,wrong.proposal,'reject')
  const fixed=await stage(start,[delay],checks)
  const done=await decide(start,fixed.proposal)
  const {review}=await run('review',{project,before:1})
  assert.ok(review.verification.ok)
  assert.equal(done.revision,2)
  const {bundle}=await run('export',{project,format:'bundle'})
  await run('open',{project:'retry',bundle})
  assert.deepEqual((await run('review',{project:'retry'})).review.verification,review.verification)
})

test('drawing checks use the displayed route, cue visibility and live queue values',async()=>{
  const project='sorting'
  const first=await run('open',{project,example:'mail'})
  const value={kind:'object',target:'inbox',field:'value'}
  const checks=[{kind:'object',target:'hold',field:'description',value:'Sorter → Wait'},
    {kind:'object',target:'hold',field:'visible',cue:'normal',value:false},
    {kind:'object',target:'hold',field:'visible',cue:'retry',value:true},
    {...value,snapshot:'valid',value:0},{...value,snapshot:'missing',value:null}]
  const change=await stage(first,[{id:'worker',set:{text:'Sorter'}}],checks)
  assert.deepEqual(change.evidence.verification.checks.map(c=>c.ok),[true,true,true,true,true])
  await decide(first,change.proposal)
  await assert.rejects(run('review',{project,checks:[{kind:'signal',field:'margin',value:1}]}),/timing diagram/)
  await assert.rejects(run('review',{project,checks:[driver]}),/diagram checks/)
})

test('refuse invalid expectations, incomplete turns and excessive repeated visits before staging',async()=>{
  const project='bounds'
  const start=await run('open',{project,example:'harbour'})
  for(const checks of [[],[{}],Array(17).fill(driver),[{...driver,script:'anything'}],
    [{...dockChecks[1],pixel:[1]}],[{...dockChecks[1],phases:{watch:[0,8]}}],
    [{kind:'object',field:'value',target:'lamp',value:true}]])
    await assert.rejects(stage(start,paint,checks))
  assert.equal((await run('history',{project})).proposals.length,0)
  await assert.rejects(run('review',{project,estimate:true,checks:[driver]}),/estimate/)
  const heavy=await run('open',{project:'large',example:'last-reach'})
  const many=Array.from({length:16},(_,i)=>({kind:'light',target:'lantern',reason:'responds',pixel:[146,24],
    phases:{current:[i%12,12],boat:[i%8,8]}}))
  await assert.rejects(run('review',{project:heavy.project,checks:many}),/Layer pixel work/)
})
