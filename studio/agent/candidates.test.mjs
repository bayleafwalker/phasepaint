import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {run} from './index.mjs'
import {dispatch} from './mcp.mjs'
import {projectRunner} from './http.mjs'
import {example} from './painting.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-candidates-'))
after(()=>rmSync(home,{recursive:true,force:true}))
const view=({revision,digest,proposal,candidateDigest})=>({revision,digest,...(proposal&&{proposal,candidateDigest})})
const path=i=>Array.from({length:8},(_,j)=>[(i+j)%8,0])
const checks=[
  {kind:'owner',pixel:[2,4],phases:{tide:[0,8],watch:[0,8]},visible:'lamp'},
  {kind:'owner',pixel:[7,4],phases:{tide:[1,8],watch:[5,8]},visible:'lamp'}
]
async function lamp(project,n=15) {
  const source=example()
  source.layers[1].path=path(0)
  const {revision,digest}=await run('open',{project,kind:'painting',source})
  const base={project,revision,digest},candidates=[]
  for(let i=1;i<=n;++i) {
    const clock=i<8?'tide':'watch'
    const result=await run('edit',{...base,intent:clock+' offset '+i%8,
      operations:[{op:'set',id:'lamp',field:'clock',value:clock},
        {op:'set',id:'lamp',field:'path',value:path(i)}]})
    candidates.push(view(result))
  }
  return {base,candidates}
}

test('two observations distinguish sixteen alternatives by ID alone through a read-only MCP session',async()=>{
  const project='lamps'
  const {base,candidates}=await lamp(project)
  const read=projectRunner({project})
  const invoke=async (tool,args)=> (await dispatch({method:'tools/call',
    params:{name:'phasepaint_'+tool,arguments:{project,...args}}},read)).result
  const summary=await invoke('history',{detail:'summary'})
  const log=(await invoke('history',{})).structuredContent
  const large=Array.from({length:8},()=>log.proposals).flat()
  const {result:rich}=await dispatch({method:'tools/call',params:{name:'phasepaint_history'}},
    ()=>({...log,proposals:large}))
  const recent=JSON.parse(rich.content[0].text)
  assert.equal(recent.total,large.length)
  assert.ok(recent.proposals.length<large.length)
  assert.deepEqual(recent.proposals.at(-1).view,candidates.at(-1))
  assert.ok(rich.content[0].text.length<=16384)
  assert.ok(rich.structuredContent.proposals.at(-1).details.operations)
  assert.equal(summary.isError,undefined,summary.content[0].text.slice(0,200))
  const {proposals,versions}=summary.structuredContent
  assert.deepEqual(proposals.map(p=>p.view),candidates)
  assert.deepEqual(versions[0].view,view(base))
  assert.equal(proposals[7].intent,'watch offset 0')
  assert.ok(!JSON.stringify(proposals).includes('operations'))
  const ask={target:'lamp',budget:2,candidates:proposals.map(p=>({proposal:p.view.proposal})),checks}
  const result=await invoke('review',{...ask,verifyPlayback:true})
  assert.equal(result.isError,undefined,result.content[0].text.slice(0,250))
  const {review,candidateViews,playback,alternatives}=result.structuredContent
  assert.deepEqual(candidateViews,[view(base),...candidates])
  assert.equal(review.observations.length,2)
  assert.equal(review.groups.length,16)
  assert.deepEqual(review.matchingCandidates,[8])
  assert.ok(playback.ok&&alternatives.length===15&&alternatives.every(a=>a.ok))
  assert.equal(result.content[1].mimeType,'image/png')
  const compact=JSON.parse(result.content[0].text)
  assert.deepEqual(compact.candidateViews,candidateViews)
  assert.deepEqual(compact.observations,review.observations.map(o=>o.phases))
  assert.deepEqual(compact.matchingCandidates,[8])
  assert.ok(result.content[0].text.length<=16384)
  const raw=await Promise.all(candidates.map(async ({proposal})=>(await run('export',{project,proposal})).source))
  const direct=await run('review',{...ask,project,candidates:raw})
  assert.deepEqual(review,direct.review)
  assert.equal(result.content[1].data,direct.image.data)
  assert.deepEqual((await read('review',{project,candidates,estimate:true})).candidateViews,candidateViews)
  assert.equal((await run('open',{project})).revision,1)
  assert.ok((await run('history',{project})).proposals.every(p=>!p.decision))
})

test('old, accepted, rejected and pending alternatives survive a project transfer with stable numbering',async()=>{
  const project='history'
  const {base,candidates:[a,b,c]}=await lamp(project,3)
  await run('history',{...base,action:'reject',proposal:b.proposal})
  const r2=await run('history',{...base,action:'accept',proposal:a.proposal})
  const source=(await run('export',{project})).source
  const refs=[{revision:2},a,b,c,source]
  const compare=name=>run('review',{project:name,revision:1,candidates:refs,budget:2})
  const expected=await compare(project)
  assert.deepEqual(expected.candidateViews,[view(base),view(r2),a,b,c,null])
  assert.ok(expected.review.groups.some(g=>g.join(',')==='1,2,5'))
  const {bundle}=await run('export',{project,format:'bundle'})
  await run('open',{project:'copy',bundle})
  const recovered=await compare('copy')
  assert.deepEqual(recovered.candidateViews,expected.candidateViews)
  assert.deepEqual(recovered.review,expected.review)
  const {proposals}=await run('history',{project:'copy',detail:'summary'})
  assert.deepEqual(proposals.map(p=>p.decision?.action),['accept','reject',undefined])
  await assert.rejects(run('history',{...base,detail:'summary',action:'undo'}),/list/)
})

test('a candidate must refer to one exact revision or proposal in this project',async()=>{
  const project='scope'
  const {candidates:[p]}=await lamp(project,1)
  const {candidates:[other]}=await lamp('elsewhere',1)
  const review=args=>run('review',{project,...args})
  const wrong='0'.repeat(64)
  for(const candidate of [{...p,revision:2},{...p,digest:wrong},{...p,candidateDigest:wrong},other,
    {revision:1,digest:wrong},{revision:1,candidateDigest:p.candidateDigest},
    {project:'elsewhere',proposal:other.proposal},{proposal:''},{revision:0},{revision:1,source:{}},{digest:wrong}])
    await assert.rejects(review({candidates:[candidate]}),/candidate|argument|Unknown project|Unknown proposal|Stale/i)
  await assert.rejects(review({before:1,candidates:[p]}),/Choose a comparison/)
  await assert.rejects(review({proposal:p.proposal,candidates:[p]}),/Choose a comparison/)
  await assert.rejects(review({candidates:Array(16).fill(p)}),/15 alternatives/)
  await run('open',{project:'letters',example:'mail'})
  await assert.rejects(run('review',{project:'letters',candidates:[{revision:1}]}),/diagram/)
})
