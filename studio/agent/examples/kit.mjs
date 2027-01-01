// Exercise the public SDK with no existing projects or provider. The output
// directory is caller-owned. Never overwrite another run or a Studio home.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {run} from '../index.mjs'
import {edit,example} from '../painting.mjs'
import {archive} from '../rehearsal/replay.mjs'
import {makeRetryStudy} from './retry.mjs'

const destination=process.argv[2]
if(!destination) throw Error('Supply a new output directory')
const out=resolve(destination)
mkdirSync(out)
const folder=mkdtempSync(join(tmpdir(),'phasepaint-kit-'))
const write=(name,body)=>writeFileSync(join(out,name),body,{flag:'wx'})
const json=(name,result)=>write(name+'.json',JSON.stringify(result,null,2)+'\n')
const binary=(name,{data})=>write(name,Buffer.from(data,'base64'))
const render=async(name,args)=>binary(name,(await run('render',args)).image)
const base=({project,revision,digest})=>({project,revision,digest})

async function save(project,options={}) {
  const bundle=await run('export',{project,format:'bundle'})
  const result=await run('export',{project,format:'player',...options})
  binary(project+'.html',result)
  // A file can be piped straight into the CLI's open command.
  json(project+'.bundle',{project,bundle:bundle.bundle})
  return bundle
}

async function train() {
  const project='aava'
  const start=await run('generate',{project,recipe:'night-train',brief:'One last train, with a quiet waiting room.'})
  await render('aava.webp',{project,mode:'loop',scale:4})
  const {proposal}=await run('edit',{...base(start),intent:'Dim the windows and their reflections together.',
    operations:[{op:'set',id:'waiting-room',field:'intensity',value:0.35}],
    checks:[
      {kind:'driver',target:'snowfall',clock:'weather'},
      {kind:'light',target:'waiting-room',pixel:[74,55],phases:{train:[8,12],weather:[1,4]},
        reason:'covered',contributor:'window-reflection'},
      {kind:'light',target:'headlamp',pixel:[36,60],phases:{train:[5,12],weather:[0,4]},
        reason:'responds',contributor:'beam'},
      {kind:'event',id:'passing',phases:{train:[5,12],weather:[0,4]},active:false}
    ],
    protect:['station','roof-snow','headlamp','beam','snowfall']})
  const {image,...report}=await run('review',{project,proposal,verifyPlayback:true})
  const [comparison]=report.review.comparisons
  assert.ok(report.playback.ok&&report.beforePlayback.ok&&report.review.verification.ok)
  assert.deepEqual(comparison.changedLayers.sort(),['waiting-room','window-reflection','window-spill'])
  assert.equal(comparison.changedFrames,48)
  binary('aava-review.png',image)
  json('aava-review',report)
  const saved=await run('history',{...base(start),action:'accept',proposal,actor:'synthetic',
    reason:'Only the three intended layers changed across all 48 independent combinations.'})
  await render('aava.png',{project,phases:{train:[5,12],weather:[1,4]},scale:4})
  await render('aava-after.webp',{project,mode:'loop',scale:4})
  const {image:sheet,inspection:{coverage}}=await run('inspect',
    {project,target:'window-reflection',detail:'focus',over:'full-cycle',budget:2})
  const [under,clear]=coverage.views
  assert.deepEqual(under.inspect.pixel,clear.inspect.pixel)
  assert.deepEqual(clear.changedClocks,['train'])
  assert.equal((await run('inspect',under.inspect)).inspection.lightTest.reason,'covered')
  assert.equal((await run('inspect',clear.inspect)).inspection.lightTest.reason,'responds')
  binary('aava-visibility.png',sheet)
  json('aava-visibility',coverage)
  const archive=await save(project)
  assert.equal(archive.digest,saved.digest)
  return archive
}

async function diagram() {
  const project='timing'
  await run('open',{project,example:'timing'})
  const view={project,cue:'recover',ms:620,state:{delay:6,freeze:true,heldMargin:1}}
  await render('timing.png',view)
  json('timing-stale',await run('inspect',view))
  const checks=[
    {kind:'signal',state:view.state,field:'measuredMargin',value:1},
    {kind:'signal',state:view.state,field:'recovery',value:'Retry'},
    {kind:'signal',state:{delay:6,freeze:false},field:'nextVoltage',value:4}
  ]
  const {review}=await run('review',{project,checks})
  assert.ok(review.verification.ok)
  json('timing-checks',review.verification)
  return save(project)
}

async function retries() {
  const project='retry'
  json('retry-checks',await makeRetryStudy(project))
  const view={cue:'again',snapshot:'retries'}
  await render('retry.png',{project,...view,ms:600})
  return save(project,view)
}

async function choose() {
  const project='compare'
  const initial=example(), fixed=edit(initial,[{op:'set',id:'lamp',field:'clock',value:'watch'}])
  const variants=Array.from({length:16},(_,i)=>edit(i<8?initial:fixed,[{op:'set',id:'lamp',field:'path',
    value:Array.from({length:8},(_,j)=>[(i+j)%8,0])}]))
  await run('open',{project,kind:'painting',source:variants[0]})
  const checks=[
    {kind:'owner',pixel:[2,4],phases:{tide:[0,8],watch:[0,8]},visible:'lamp'},
    {kind:'owner',pixel:[7,4],phases:{tide:[1,8],watch:[5,8]},visible:'lamp'}
  ]
  const {image,...result}=await run('review',{project,candidates:variants.slice(1),target:'lamp',budget:2,
    checks,verifyPlayback:true})
  assert.equal(result.review.groups.length,16)
  assert.equal(result.review.verification.ok,false)
  assert.deepEqual(result.review.matchingCandidates,[8])
  assert.deepEqual(result.review.comparisons.filter(c=>c.verification.ok).map(c=>c.candidate),[8])
  assert.ok(result.playback.ok&&result.alternatives.every(a=>a.ok))
  binary('lamps.png',image)
  json('lamps',result)
}

async function reach() {
  const project='reach'
  // This is the original artist's editable transfer, including its decision.
  await run('open',{project,bundle:archive('last-reach')})
  const {image,...report}=await run('review',{project,before:1,verifyPlayback:true})
  assert.equal(report.review.frames,96)
  assert.ok(report.playback.ok&&report.beforePlayback.ok)
  binary('reach-review.png',image)
  json('reach-review',report)
  await render('reach.png',{project,phases:{current:[0,12],boat:[0,8]},scale:3})
  await render('reach.webp',{project,mode:'loop',scale:3})
  return save(project)
}

try {
  process.env.PHASEPAINT_HOME=join(folder,'studio')
  const archives=[await train(),await diagram(),await reach(),await retries()]
  await choose()
  process.env.PHASEPAINT_HOME=join(folder,'reopened')
  for(const {project,digest} of archives) {
    const request=JSON.parse(readFileSync(join(out,project+'.bundle.json'),'utf8'))
    const restored=await run('open',request)
    assert.equal(restored.project,project)
    assert.equal(restored.digest,digest)
    if(['aava','retry'].includes(project)) assert.ok((await run('review',{project})).review.verification.ok)
    console.log(project+' reopened at revision '+restored.revision+' with digest '+digest)
  }
  const index=readFileSync(new URL('gallery.template.html',import.meta.url),'utf8')
  for(const [,name] of index.matchAll(/(?:href|src)="(?!#)([^"]+)"/g)) {
    assert.match(name,/^[a-z-]+(?:\.bundle)?\.(?:html|json|png|webp)$/)
    assert.ok(readFileSync(join(out,name)).length,name)
  }
  write('index.html',index)
  console.log('Open '+join(out,'index.html'))
} finally {
  rmSync(folder,{recursive:true,force:true})
}
