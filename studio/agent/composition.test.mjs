import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {run} from './index.mjs'
import {station} from './materials.mjs'
import {example} from './painting.mjs'
import {render} from '../../experiments/living/render.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-lights-'))
after(()=>rmSync(home,{recursive:true,force:true}))
const base=({project,revision,digest})=>({project,revision,digest})
const stage=(project,operations,options={})=>run('edit',{...base(project),intent:'Relate the light to the snow',
  operations,...options})
const accept=(project,{proposal})=>run('history',{...base(project),action:'accept',proposal})
const light={op:'bindLight',id:'window-14',unlit:'#352c40',intensity:0}
const reflection={op:'bindReflection',id:'reflection-14',source:'window-14',receiver:'ground',
  attenuation:0.65,occludedBy:['carriage']}
const at={pixel:[14,34],target:'window-14',phases:{train:[0,8],weather:[5,8]}}
const intensity=value=>({op:'set',id:'window-14',field:'intensity',value})
const initial=project=>run('open',{project,kind:'painting',source:station({flakes:0})})

test('a responsive footprint can quantize to the same colour as its background',async()=>{
  const project='same'
  const first=await initial(project)
  const proposal=await stage(first,[light,{...reflection,attenuation:0.000001}],{mode:'structure'})
  const {inspection}=await run('inspect',{project,...at,proposal:proposal.proposal})
  assert.equal(inspection.lightTest.changed,false)
  assert.equal(inspection.lightTest.reason,'same-colour')
  assert.equal(inspection.lightTest.contributor,'reflection-14')
  assert.deepEqual(inspection.lightTest.coveredBy,[])
})

test('diagnose residual paint, bind the original mask, turn off every contribution and recover',async()=>{
  const project='station'
  const first=await initial(project)
  await assert.rejects(stage(first,[light]),/structure/)
  const dark=await accept(first,await stage(first,[light],{mode:'structure'}))
  const {inspection:before}=await run('inspect',{project,...at})
  assert.equal(before.visible,'reflection-14')
  assert.equal(before.lightTest.changed,false)
  assert.equal(before.lightTest.reason,'outside-footprint')
  assert.equal(before.lightTest.contributor,null)
  assert.deepEqual(before.owners[0].sources[0].local,[1,0])
  assert.equal(before.owners[0].material,undefined)
  const repair=await stage(dark,[reflection],{mode:'structure',protect:['roof','window-14','near-rail']})
  assert.deepEqual(repair.evidence.comparisons[0].changedLayers,['reflection-14'])
  const {inspection:after}=await run('inspect',{project,proposal:repair.proposal,...at})
  assert.equal(after.visible,'ground')
  assert.equal(after.lightTest.source,'window-14')
  assert.equal(after.lightTest.changed,true)
  assert.equal(after.lightTest.reason,'responds')
  assert.equal(after.lightTest.contributor,'reflection-14')
  assert.deepEqual(after.lightTest.coveredBy,[])
  assert.equal(after.lightTest.off,'#788eaeff')
  assert.notEqual(after.lightTest.off,after.lightTest.on)
  assert.deepEqual(after.target.affects,['reflection-14'])
  assert.equal(after.layers.find(l=>l.id==='reflection-14').active,false)
  const review=await run('review',{project,proposal:repair.proposal,target:'reflection-14',verifyPlayback:true})
  assert.equal(review.playback.ok,true)
  assert.equal(review.review.comparisons[0].changedFrames,8)
  const fixed=await accept(dark,repair)
  const {bundle}=await run('export',{project,format:'bundle'})
  const copy=await run('open',{project:'restored',bundle})
  assert.equal(copy.digest,fixed.digest)
  const active=await accept(copy,await stage(copy,[intensity(1)]))
  const {inspection}=await run('inspect',{project:active.project,...at})
  const owner=inspection.owners[0]
  assert.equal(owner.material.source,'window-14')
  assert.equal(owner.material.receiver,'ground')
  assert.deepEqual(owner.material.occludedBy,['carriage'])
  const {source}=await run('export',{project:active.project,format:'living'})
  assert.equal(source.version,2)
  assert.equal(source.layers.find(l=>l.id==='reflection-14').color,owner.color)
  const {data}=await run('export',{project:active.project,format:'portable'})
  assert.ok(data.length>0)
  assert.equal((await run('export',{project,format:'living'})).source.layers.some(l=>l.id==='reflection-14'),false)
})

test('indirect edits respect layer locks, pixel protections and valid receivers even while disabled',async()=>{
  const start=await initial('protected')
  const saved=await accept(start,await stage(start,[light,reflection],{mode:'structure'}))
  await assert.rejects(stage(saved,[intensity(1)],{protect:['reflection-14']}),/Protected layer/)
  await assert.rejects(stage(saved,[intensity(1)],{protect:[[13,34,6,1]]}),/Protected pixels/)
  for(const [field,value] of [['attenuation',1.2],['rect',[13,25,6,1]],['color','#fff000']])
    await assert.rejects(stage(saved,[{op:'set',id:'reflection-14',field,value}]))
  await assert.rejects(stage(start,[light,reflection],{mode:'structure'}),/Stale/)
  const fresh=await initial('invalid')
  for(const change of [{receiver:'reflection-14'},{receiver:'sky',source:'post'},
    {occludedBy:['ground']},{occludedBy:['missing']},{receiver:'station'}])
    await assert.rejects(stage(fresh,[light,{...reflection,...change}],{mode:'structure'}))
  assert.equal((await run('history',{project:'invalid'})).proposals.length,0)
})

test('reuse the same binding on a moving harbour lamp, then protect the foreground crossing',async()=>{
  const project='canal'
  const source=example()
  const dock=await run('open',{project,kind:'painting',source})
  const add=[
    {op:'addLayer',before:'post',layer:{id:'glint',kind:'plate',rect:[2,8,2,1],color:'#bbbbbb'}},
    {op:'bindLight',id:'lamp',unlit:'#332244',intensity:1},
    {op:'bindReflection',id:'glint',source:'lamp',receiver:'water',occludedBy:['post'],attenuation:0.7}
  ]
  const pending=await stage(dock,add,{mode:'structure',protect:['post',[8,0,1,12]]})
  assert.deepEqual(pending.evidence.comparisons[0].changedLayers,['glint'])
  const saved=await accept(dock,pending)
  const rebind=await stage(saved,[{op:'set',id:'lamp',field:'clock',value:'watch'}])
  assert.deepEqual(rebind.evidence.comparisons[0].changedLayers,['lamp','glint'])
  const phases={tide:[0,8],watch:[6,8]}
  const selected={project,proposal:rebind.proposal}
  const {inspection}=await run('inspect',{...selected,phases,pixel:[8,8],target:'lamp'})
  assert.equal(inspection.visible,'post')
  assert.equal(inspection.lightTest.changed,false)
  assert.equal(inspection.lightTest.reason,'covered')
  assert.deepEqual(inspection.lightTest.coveredBy,['post'])
  assert.equal(inspection.lightTest.contributor,'glint')
  assert.equal(inspection.owners[1].material.source,'lamp')
  assert.deepEqual(inspection.owners[1].sources[0].pixel,[2,8])
  const {source:living}=await run('export',{...selected,format:'living'})
  assert.equal(living.layers[2].clock,'watch')
  assert.deepEqual(living.layers[2].path,source.layers[1].path)
  const revealed=await run('inspect',{...selected,phases,pixel:[9,8],target:'lamp'})
  assert.equal(revealed.inspection.lightTest.changed,true)
  assert.equal(revealed.inspection.visible,'glint')
  const unsupported={clock:'tide',path:[[0,0],[1,0]]}
  await assert.rejects(stage(saved,[{op:'set',id:'glint',field:'distortion',value:unsupported}]),/same clock and pose count/)
})

test('a material recipe is editable, separates light and wind, and reproduces every independent pose',async()=>{
  const project='platform'
  const opened=await run('open',{project,example:'platform'})
  const {source}=await run('export',{project})
  assert.equal(source.format,'phasepaint.composition/1')
  const {source:living}=await run('export',{project,format:'living'})
  assert.equal(living.layers.find(l=>l.id==='reflection-14').clock,'weather')
  const zero=await stage(opened,source.lights.map(({id})=>({...intensity(0),id})))
  const {source:unlit}=await run('export',{project,proposal:zero.proposal,format:'living'})
  const baseline=structuredClone(source.scene)
  baseline.layers=baseline.layers.filter(l=>!l.id.startsWith('reflection-')&&l.id!=='beam')
  for(const light of source.lights) baseline.layers.find(l=>l.id===light.id).color=light.unlit
  for(let i=0;i<8;i++) for(let j=0;j<8;j++){
    const p={train:[i,8],weather:[j,8]}
    assert.deepEqual(render(unlit,p),render(baseline,p))
  }
  const {materials}=await run('discover',{query:'reflection',compatibleWith:['linked-light']})
  assert.ok(materials.some(m=>m.example==='platform'&&m.fields.includes('attenuation')))
})

test('the approaching beam arrives first, follows train independently and leaves with the engine',async()=>{
  const project='approach'
  const start=await run('open',{project,example:'platform'})
  const weather=[3,8]
  const inspect=async(k,pixel)=>(await run('inspect',{project,phases:{weather,train:[k,8]},pixel,target:'headlamp'})).inspection
  const early=await inspect(3,[14,43])
  assert.equal(early.visible,'beam')
  assert.equal(early.owners[0].material.projection,'spill')
  assert.equal(early.lightTest.changed,true)
  assert.deepEqual(early.activeEvents,[])
  assert.equal((await inspect(3,[10,37])).visible,'pine-west')
  const crossing=await inspect(4,[28,37])
  assert.deepEqual(crossing.activeEvents,['passing'])
  assert.equal(crossing.visible,'headlamp')
  const late=await inspect(7,[92,43])
  assert.deepEqual(late.activeEvents,[])
  assert.equal(late.lightTest.changed,false)
  const {proposal,evidence}=await stage(start,[{...intensity(0),id:'headlamp'}],
    {protect:['flake-1','roof','ground']})
  assert.deepEqual(evidence.comparisons[0].changedLayers,['headlamp','beam'])
  const {inspection}=await run('inspect',{project,proposal,phases:{train:[3,8],weather},pixel:[14,43]})
  assert.equal(inspection.visible,'ground')
})

test('receiving masks reject a single uncovered pixel in a later pose, including when off',async()=>{
  const source=example()
  const coverage=Buffer.alloc(source.width*source.height,255)
  coverage[8*source.width+8]=0
  source.layers[0]={...source.layers[0],kind:'mask',coverage:coverage.toString('base64')}
  const dock=await run('open',{project:'mask',kind:'painting',source})
  const ops=[{op:'addLayer',before:'post',layer:{id:'glint',kind:'plate',rect:[2,8,2,1],color:'#ffeecc'}},
    {op:'bindLight',id:'lamp',unlit:'#000000',intensity:0},
    {op:'bindReflection',id:'glint',source:'lamp',receiver:'water',attenuation:1}]
  await assert.rejects(stage(dock,ops,{mode:'structure'}),/receiver hole/)
  ops[0].layer={...ops[0].layer,kind:'mask',coverage:'AP8='}
  const good=await stage(dock,ops,{mode:'structure'})
  assert.equal(good.evidence.comparisons[0].changedFrames,8)
  const {source:doc}=await run('export',{project:'mask',proposal:good.proposal})
  doc.reflections[0].projection='unexpected'
  await assert.rejects(run('open',{project:'fake',kind:'painting',source:doc}),/projection/)
})

test('report a dependency change even if the fully lit frames are indistinguishable',async()=>{
  const start=await initial('no-delta')
  const change=await stage(start,[{...light,intensity:1}],{mode:'structure'})
  const result=await run('review',{project:start.project,proposal:change.proposal})
  for(const review of [change.evidence,result.review]) {
    const [pair]=review.comparisons
    assert.deepEqual(pair.changedLayers,[])
    assert.equal(pair.changedFrames,0)
    assert.deepEqual(pair.changedBindings,['window-14'])
  }
  for(const {tool,args} of result.suggestions) {
    assert.equal(args.proposal,change.proposal)
    assert.equal(args.revision,start.revision)
    assert.equal((await run(tool,args)).candidateDigest,change.candidateDigest)
  }
  await assert.rejects(run('review',{project:start.project,candidates:Array(16).fill({})}),/15 alternatives/)
})

test('discover an editable Aava, dim the waiting room and replay its links in another store',async()=>{
  const {materials,generators,image}=await run('discover',{query:'snow window',
    compatibleWith:['linked-light','independent-clock'],preview:'frame'})
  assert.equal(image.mimeType,'image/png')
  assert.ok(materials.some(m=>m.key==='night-train/window-reflection'))
  assert.ok(generators.some(g=>g.recipe==='night-train'))
  const project='aava'
  const first=await run('generate',{project,recipe:'night-train',brief:'Almost deserted platform',light:'#ffddbb'})
  const dim=await stage(first,[{op:'set',id:'waiting-room',field:'intensity',value:0.2}],
    {protect:['beam','headlamp','snowfall']})
  const {inspection}=await run('inspect',{project,proposal:dim.proposal,target:'waiting-room'})
  assert.ok(inspection.links.some(e=>e.from==='waiting-room'&&e.to==='window-reflection'&&e.role==='source'))
  assert.equal(inspection.target.color,'#ffddbb')
  const result=await run('review',{project,proposal:dim.proposal,verifyPlayback:true})
  assert.equal(result.playback.ok,true)
  assert.equal(result.review.frames,48)
  assert.deepEqual(result.review.comparisons[0].changedLayers.sort(),['waiting-room','window-reflection','window-spill'])
  const [next]=result.suggestions
  const {inspection:pixel}=await run(next.tool,next.args)
  assert.equal(pixel.lightTest.changed,true)
  const {bundle}=await run('export',{project,format:'bundle'})
  const root=process.env.PHASEPAINT_HOME
  try {
    process.env.PHASEPAINT_HOME=join(root,'new-store')
    const copy=await run('open',{project:'aava-copy',bundle:JSON.parse(JSON.stringify(bundle))})
    assert.equal((await accept(copy,dim)).digest,dim.candidateDigest)
    const {source}=await run('export',{project:copy.project})
    const {intervention}=await import('./interventions.mjs')
    const {frames:[a,b]}=await intervention(source,{weather:[2,4],train:[0,12]},'train',[5,12])
    assert.deepEqual(a.phases.weather,b.phases.weather)
    assert.equal(b.layers.find(l=>l.id==='beam').material.source,'headlamp')
    assert.deepEqual(b.activeEvents,['approach'])
  } finally { process.env.PHASEPAINT_HOME=root }
})

test('batch inspections equal individual traces, including hidden light tests, and reject bad requests',async()=>{
  const project='pixels'
  await run('open',{project,example:'platform'})
  const pixels=[[14,34],[15,34],[10,37],[14,43],[0,0],[14,34]]
  for(const target of [undefined,'headlamp']) {
    const view={project,phases:{weather:[2,8],train:[3,8]},...(target&&{target})}
    const {inspection:{samples}}=await run('inspect',{...view,pixels})
    for(const [index,pixel] of pixels.entries()) {
      const {inspection}=await run('inspect',{...view,pixel})
      const {owners,visible,lightTest}=inspection
      assert.deepEqual(samples[index],{pixel,owners,visible,...(lightTest&&{lightTest})})
    }
  }
  for(const args of [{pixel:[0,0],pixels},{pixels:[]},{pixels:[[0,2],[96,3]]},{pixels:Array(33).fill([0,2])}])
    await assert.rejects(run('inspect',{project,...args}))
})

test('review reports who appeared or disappeared and independently checks candidate playback',async()=>{
  const project='front'
  const start=await run('open',{project,example:'platform'})
  const change=await stage(start,[intensity(0)])
  const result=await run('review',{project,proposal:change.proposal,target:'reflection-14'})
  assert.ok(result.impact.length)
  for(const [i,entry] of result.impact.entries()) {
    assert.deepEqual(entry.pixel,result.regions[i].pixel)
    assert.ok(entry.before.find(l=>l.id==='reflection-14')?.material.source==='window-14')
    assert.ok(!entry.after.find(l=>l.id==='reflection-14'))
  }
  const {source}=await run('export',{project,proposal:change.proposal})
  const compare=await run('review',{project,candidates:[source],verifyPlayback:true})
  assert.equal(compare.alternatives[0].candidate,1)
  assert.ok(compare.playback.ok&&compare.alternatives[0].ok)
  assert.notEqual(compare.playback.witnesses[0].rgbaSha256,compare.alternatives[0].witnesses[0].rgbaSha256)
  await assert.rejects(run('review',{project,directions:[{
    id:'reflection-14',driver:'weather',motion:'smooth',tone:'bright'
  }]}),/authored pose/)
})

test('changing dormant paint or an event never masquerades as an unchanged source',async()=>{
  const project='dormant'
  const first=await run('open',{project,example:'platform'})
  const start=await accept(first,await stage(first,[intensity(0)]))
  for(const [id,field,value] of [['window-14','color','#ff0000'],['reflection-14','rect',[14,34,6,1]]]) {
    const {proposal,evidence}=await stage(start,[{op:'set',id,field,value}])
    const [diff]=evidence.comparisons
    assert.deepEqual(diff.authoredLayers,[id])
    assert.deepEqual(diff.changedLayers,[])
    assert.equal(diff.changedFrames,0)
    const {review}=await run('review',{project,proposal,target:'reflection-14'})
    assert.equal(review.dormant,true)
    assert.equal(review.coverage.visiblePixels,0)
  }
  const solo=await run('render',{project,target:'reflection-14'})
  assert.equal(solo.image.mimeType,'image/png')
  await assert.rejects(run('render',{project,target:'missing'}),/unknown/i)
  const {source}=await run('export',{project})
  source.scene.events[0].start=[1,8]
  const {review,alternatives,playback}=await run('review',{project,candidates:[source],verifyPlayback:true})
  const [diff]=review.comparisons
  assert.deepEqual(diff.changedEvents,['passing'])
  assert.equal(diff.eventFrames,24)
  assert.equal(diff.changedFrames,0)
  assert.deepEqual(diff.eventWitness.after,['passing'])
  assert.notDeepEqual(playback.witnesses[0].events,alternatives[0].witnesses[0].events)
})

test('every suggested inspection resolves when a layer vanishes and explicit playback adds to the witnesses',async()=>{
  const project='removed'
  const start=await run('open',{project,example:'harbour'})
  const {proposal}=await stage(start,[{op:'removeLayer',id:'lamp'}],{mode:'structure'})
  const result=await run('review',{project,proposal,target:'lamp'})
  for(const {tool,args} of result.suggestions) await run(tool,args)
  const clock=await stage(start,[{op:'set',id:'lamp',field:'clock',value:'watch'}])
  const phases={watch:[0,1],tide:[0,1]}
  const proof=await run('review',{project,proposal:clock.proposal,phases,verifyPlayback:true})
  assert.deepEqual(proof.playback.witnesses[0].phases,phases)
  assert.ok(proof.playback.witnesses.some(w=>JSON.stringify(w.phases)===JSON.stringify(proof.phases)))
})
