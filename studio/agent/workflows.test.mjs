import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {run} from './index.mjs'
import {score} from '../../experiments/applications/tasks/score.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-'))
after(()=>rmSync(home,{force:true,recursive:true}))
const cli=(tool,args)=>JSON.parse(execFileSync(process.execPath,[
  fileURLToPath(new URL('cli.mjs',import.meta.url)),tool,JSON.stringify(args)
]))
const base=({project,revision,digest})=>({project,revision,digest})

test('repair the watch brief across fresh processes and recover the evidence',async()=>{
  const project='dock'
  const start=cli('open',{project,example:'harbour'})
  const phases={tide:[0,8],watch:[6,8]}
  const pixel=[2,4]
  const before=cli('inspect',{project,phases,pixel}).inspection
  assert.equal(before.visible,'lamp')
  assert.equal(before.owners[0].clock,'tide')
  const args={...base(start),intent:'Use watch. Leave the post still.',
    operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}],protect:['water','post',[8,0,1,12]]}
  const {proposal,evidence}=cli('edit',args)
  assert.equal(evidence.comparisons[0].changedFrames,48)
  assert.deepEqual(cli('open',{project}),start)
  assert.equal(cli('inspect',{project,proposal,phases,pixel}).inspection.visible,'water')
  assert.equal(cli('render',{project,proposal,mode:'diff'}).image.mimeType,'image/png')
  const alt=await run('edit',args)
  const saved=cli('history',{...base(start),action:'accept',proposal,actor:'synthetic'})
  assert.deepEqual(cli('open',{project}),saved)
  await assert.rejects(run('history',{...base(saved),action:'accept',proposal:alt.proposal}),/Stale/)
  const {source}=cli('export',{project})
  assert.equal(score('watch',Buffer.from(JSON.stringify(source))).pass,true)
  const copy=await run('open',{project:'copy',kind:'painting',source})
  assert.equal(copy.digest,saved.digest)
  await assert.rejects(run('edit',{...args,project:'copy'}),/Stale/)
  await assert.rejects(run('open',{project,example:'mail'}),/UNIQUE/)
  const undone=await run('history',{...base(saved),action:'undo'})
  assert.equal(undone.digest,start.digest)
  await assert.rejects(run('edit',args),/Stale/)
  const restored=await run('history',{...base(undone),action:'restore',to:2})
  assert.equal(restored.digest,saved.digest)
  const corpus=await run('export',{project,format:'corpus'})
  assert.equal(corpus.versions.length,4)
  assert.equal(corpus.proposals[0].decision.actor,'synthetic')
})

test('review sorting office semantics, reject, fork and undo',async()=>{
  const project='letters'
  const start=await run('open',{project,example:'mail'})
  const edit={...base(start),intent:'Identify the sorter',operations:[{id:'worker',set:{text:'Sorter'}}]}
  await assert.rejects(run('edit',{...edit,protect:['take']}),/protected/)
  const first=await run('edit',edit)
  await run('history',{...base(start),proposal:first.proposal,action:'reject',reason:'check routing'})
  await assert.rejects(run('history',{...base(start),proposal:first.proposal,action:'accept'}),/decided/)
  const {proposal}=await run('edit',{...edit,protect:['inbox']})
  const {review}=await run('review',{project,proposal})
  assert.deepEqual(review.cues,['normal','retry','drain'])
  assert.equal(review.changed.length,5)
  const saved=await run('history',{...base(start),proposal,action:'accept'})
  const {inspection}=cli('inspect',{project})
  assert.equal(inspection.objects.filter(o=>o.description?.includes('Sorter')).length,4)
  const branch=await run('history',{...base(saved),action:'branch',destination:'translated'})
  assert.equal(branch.digest,saved.digest)
  const html=await run('export',{project,format:'portable'})
  assert.match(Buffer.from(html.data,'base64').toString(),/Sorter/)
  await run('history',{...base(saved),action:'undo'})
  assert.equal(cli('inspect',{project}).inspection.objects.find(o=>o.id==='worker').text,'Worker')
})

test('discover executable materials and direct a new station without changing weather',async()=>{
  const {materials}=await run('discover',{query:'warm snow',compatibleWith:['independent-clock']})
  assert.deepEqual(materials.map(m=>m.id),['reflection-14'])
  const catalog=(await run('discover')).materials
  assert.equal(new Set(catalog.map(m=>m.key)).size,catalog.length)
  for(const entry of catalog) {
    const project='recipe-'+entry.example+'-'+entry.id
    await run('open',{...entry.open,project})
    const {inspection}=await run('inspect',{project})
    assert.ok((inspection.layers??inspection.objects).some(o=>o.id===entry.id))
  }
  const project='snow'
  const start=await run('generate',{project,brief:'Last train in falling snow',recipe:'station',flakes:16})
  const {proposal,evidence}=await run('edit',{...base(start),intent:'Cooler headlight',
    operations:[{op:'set',id:'headlamp',field:'color',value:'#ffffff'}],protect:['flake-0','station']})
  assert.deepEqual(evidence.comparisons[0].changedLayers,['headlamp'])
  assert.equal(evidence.frames,64)
  const saved=await run('history',{...base(start),action:'accept',proposal})
  assert.deepEqual(cli('open',{project}),saved)
  assert.ok((await run('export',{project,format:'portable'})).data.length>0)
  await assert.rejects(run('generate',{project:'bad',recipe:'station',brief:'x',flakes:99}),/flakes/)
  await assert.rejects(run('open',{project:'../outside'}),/Invalid/)
})

test('one-clock intervention preserves weather and labels train entry',async()=>{
  const {intervention}=await import('./interventions.mjs')
  const {station}=await import('./materials.mjs')
  const source=station(), phases={weather:[1,8],train:[0,8]}
  const {frames:[a,b]}=await intervention(source,phases,'train',[4,8])
  assert.deepEqual(a.phases.weather,b.phases.weather)
  assert.deepEqual(a.activeEvents,[])
  assert.deepEqual(b.activeEvents,['passing'])
  assert.notEqual(a.image.data,b.image.data)
  assert.notEqual(a.ownership.data,b.ownership.data)
  await assert.rejects(intervention(source,phases,'train',[0,16]),/distinct/)
  const preview=await run('discover',{query:'snow',preview:'loop'})
  assert.equal(preview.image.mimeType,'image/webp')
})

test('benchmark rejects a hidden retry, unpaired tasks and missing arms',async()=>{
  const {arms,summarize}=await import('./benchmark.mjs')
  const rows=arms.flatMap(arm=>['watch','mail'].map(task=>({
    model:'synthetic',arm,task,budget:2,attempts:task==='watch'?1:2,seconds:10,usd:0,accepted:true
  })))
  assert.equal(summarize(rows)[0].first,1)
  assert.equal(summarize(rows)[0].accepted,2)
  assert.equal(summarize(rows)[0].preferred.measured,0)
  assert.throws(()=>summarize(rows.slice(1)),/Unmatched/)
  assert.throws(()=>summarize(rows.slice(2)),/missing arm/)
  rows[0].budget=3
  assert.throws(()=>summarize(rows),/budget/)
})
