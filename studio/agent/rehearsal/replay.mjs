// Reopen actual accepted changes without the original author's database.
// Keep the two small decision logs and rebuild their exact original sources.
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {run} from '../index.mjs'
import {nightTrain} from '../night-train.mjs'
import {timing} from '../timing.mjs'
import {reachDraft,lastReach} from '../last-reach.mjs'
import {living} from '../composition.mjs'
import {prepare,renderValidated} from '../../../experiments/living/render.mjs'
import {compilePainting} from '../../../experiments/living/lifeblood/painting.mjs'
import {createHash} from 'node:crypto'

const read=path=>JSON.parse(readFileSync(path,'utf8'))
const base=({project,revision,digest})=>({project,revision,digest})
const projects=['last-service','controller']
function starter(project) {
  if(project==='last-reach') return reachDraft().scene
  if(project==='controller') {
    const source=timing()
    Object.assign(source.state,{delay:3,freeze:true})
    return source
  }
  const doc=nightTrain()
  doc.lights.find(l=>l.id==='waiting-room').intensity=0
  doc.reflections=doc.reflections.filter(r=>r.id!=='window-spill')
  return doc
}

export function archive(project,directory) {
  if(directory) {
    const result=read(join(directory,project==='controller'?'diagram-transfer.json':'transfer.json'))
    return result.bundle??result
  }
  assert.ok([...projects,'last-reach'].includes(project))
  const {format,project:name,kind,...history}=read(new URL('./'+project+'.json',import.meta.url))
  return {format,project:name,kind,source:starter(project),...history}
}

async function frame(project,phases,proposal) {
  const {image}=await run('render',{project,phases,...(proposal&&{proposal})})
  return sharp(Buffer.from(image.data,'base64')).ensureAlpha().raw().toBuffer()
}

async function checkPainting(head,source) {
  const {project}=head
  const ideal=nightTrain()
  const lit=prepare(living(ideal))
  ideal.lights.find(l=>l.id==='waiting-room').intensity=0
  const dark=prepare(living(ideal))
  // Geometry, emitters, controls and unrelated effects must survive. The
  // artist may select a new attenuation for the previously unbound streak.
  const baseline=starter('last-service')
  const spill=source.reflections.find(r=>r.id==='window-spill')
  assert.ok(spill&&spill.source==='waiting-room'&&spill.receiver==='platform'&&spill.attenuation>0)
  assert.deepEqual({...source,reflections:source.reflections.filter(r=>r!==spill)},baseline)
  const {proposal}=await run('edit',{...base(head),intent:'Test the switch after recovery',
    operations:[{op:'set',id:'waiting-room',field:'intensity',value:1}]})
  const result=await run('review',{project,proposal,verifyPlayback:true})
  const [change]=result.review.comparisons
  assert.ok(result.beforePlayback.ok&&result.playback.ok)
  assert.equal(change.changedFrames,48)
  assert.deepEqual(change.changedLayers.sort(),['waiting-room','window-reflection','window-spill'])
  const points=[[38,56],[79,56],[74,55],[36,60]]
  let changes=0,covered=0,frames=0
  for(let train=0;train<12;train++) for(let weather=0;weather<4;weather++) {
    const phases={train:[train,12],weather:[weather,4]}
    const off=await frame(project,phases)
    const on=await frame(project,phases,proposal)
    const expectedOff=Buffer.from(renderValidated(dark,phases))
    const expectedOn=Buffer.from(renderValidated(lit,phases))
    assert.ok(off.equals(expectedOff),'Unexpected paint in the dark scene')
    // Compare the entire off/on difference mask with the known-good
    // reference, including its foreground pixels. No cached review grids.
    for(let i=0;i<off.length;i+=4) {
      const expected=expectedOff.readUInt32LE(i)!==expectedOn.readUInt32LE(i)
      const actual=off.readUInt32LE(i)!==on.readUInt32LE(i)
      assert.equal(actual,expected,'Wrong response at pixel '+i/4+' in cell '+frames)
      if(actual) changes++
    }
    const {inspection:{samples}}=await run('inspect',{project,target:'waiting-room',phases,pixels:points})
    for(const {pixel:[x,y],lightTest:t} of samples) {
      const i=4*(160*y+x)
      assert.equal(t.off,'#'+off.toString('hex',i,i+4))
      assert.equal(t.on,'#'+on.toString('hex',i,i+4))
      if(t.reason==='covered') covered++
    }
    frames++
  }
  return {frames:2*frames,changes,covered,checks:frames*points.length}
}

async function checkDiagram(head,source) {
  const {project,revision}=head
  const expected=starter('controller')
  expected.state.freeze=false
  expected.revision=revision
  assert.deepEqual(source,expected)
  const {proposal}=await run('edit',{...base(head),intent:'Try the exact deadline after recovery',
    operations:[{id:'path',set:{delay:2}}]})
  const deadline=await run('inspect',{project,proposal})
  assert.equal(deadline.inspection.signals.margin,0)
  assert.equal(deadline.inspection.signals.recovery,'Idle')
  let cases=0
  for(let delay=0;delay<=6;delay++) for(const monitor of [{},{freeze:true,heldMargin:1},{freeze:true,heldMargin:-2}])
    for(const {id:cue} of source.cues) for(const ms of [0,620,1420,2999,3000,3777]) {
      const {inspection:{signals:s}}=await run('inspect',{project,state:{delay,...monitor},cue,ms})
      const margin=2-delay,measured=monitor.freeze?monitor.heldMargin:margin
      assert.equal(s.margin,margin)
      assert.equal(s.measuredMargin,measured)
      assert.equal(s.nextVoltage,measured<0?4:measured>=2?2:3)
      assert.equal(s.recovery,delay>2?'Retry':'Idle')
      cases++
    }
  return {cases}
}

async function checkReach() {
  const project='received-last-reach'
  const bundle=archive('last-reach')
  const carried=bundle.proposals[0].details.operations.find(op=>op.op==='useMaterial')
  const {material}=await run('export',{project:'received-last-service',target:'beam',format:'material'})
  assert.deepEqual(carried.material,material)
  const head=await run('open',{project,bundle})
  const {source}=await run('export',{project})
  assert.deepEqual(source,lastReach())
  const scene=prepare(living(source))
  const wasm=readFileSync(new URL('../../../experiments/living/lifeblood/life.wasm',import.meta.url))
  const paint=compilePainting(scene,new WebAssembly.Module(wasm))
  assert.ok(paint)
  const test=await run('edit',{...base(head),intent:'Extinguish the beacon after transfer',
    operations:[{op:'set',id:'lantern',field:'intensity',value:0}],protect:['heron','skiff','shore']})
  const [change]=test.evidence.comparisons
  assert.equal(change.changedFrames,96)
  assert.deepEqual(change.changedLayers.sort(),['lantern',...source.reflections.map(r=>r.id)].sort())
  const {source:off}=await run('export',{project,proposal:test.proposal,format:'living'})
  prepare(off)
  const seen=new Set()
  const masks=[]
  const heron=[]
  let changes=0
  for(let i=0;i<12;i++) for(let j=0;j<8;j++) {
    const phases={current:[i,12],boat:[j,8]}
    const frame=renderValidated(scene,phases)
    assert.ok(Buffer.from(frame).equals(Buffer.from(paint(phases))),'Different Wasm pixels at '+i+','+j)
    seen.add(createHash('sha256').update(frame).digest('hex'))
    const lit=new Uint32Array(frame.buffer)
    if(!i&&!j) {
      const bird=renderValidated(scene,phases,'heron')
      for(let k=0;k<lit.length;k++) if(bird[k*4+3]) heron.push([k,lit[k]])
    }
    if(!j) {
      // The beacon and all its footprints depend only on the current.
      masks[i]=new Uint8Array(lit.length)
      for(const id of change.changedLayers) {
        assert.notEqual(scene.layers.find(l=>l.id===id).clock,'boat')
        const rgba=renderValidated(scene,phases,id)
        for(let k=0;k<lit.length;k++) if(rgba[k*4+3]) masks[i][k]=1
      }
    }
    const dark=new Uint32Array(renderValidated(off,phases).buffer)
    for(let k=0;k<lit.length;k++) if(lit[k]!==dark[k]) {
      assert.equal(masks[i][k],1,'Light leaked outside its footprints')
      changes++
    }
    for(const [k,value] of heron) assert.ok(lit[k]===value&&dark[k]===value,'Moving foreground silhouette')
  }
  assert.equal((await run('open',{project})).digest,head.digest)
  return {digest:head.digest,source:material.sourceDigest,wasmFrames:96,distinct:seen.size,
    changed:change.changedFrames,changes,heron:heron.length}
}

export async function replay(directory) {
  const home=process.env.PHASEPAINT_HOME
  const fresh=mkdtempSync(join(tmpdir(),'studio-replay-'))
  process.env.PHASEPAINT_HOME=fresh
  try {
    const report={}
    for(const original of projects) {
      const bundle=archive(original,directory)
      assert.deepEqual(bundle.source,starter(original))
      const project='received-'+original
      const head=await run('open',{project,bundle})
      assert.ok(head.revision>1,'Expected an accepted change')
      const {source}=await run('export',{project})
      const check=head.kind==='painting'?checkPainting:checkDiagram
      report[original]={digest:head.digest,...await check(head,source)}
      assert.deepEqual(await run('open',{project}),head)
    }
    if(!directory) report['last-reach']=await checkReach()
    return report
  } finally {
    if(home===undefined) delete process.env.PHASEPAINT_HOME
    else process.env.PHASEPAINT_HOME=home
    rmSync(fresh,{recursive:true,force:true})
  }
}

if(import.meta.main) {
  const [mode,directory]=process.argv.slice(2)
  if(mode==='seed'&&directory) {
    mkdirSync(directory,{mode:0o700})
    process.env.PHASEPAINT_HOME=directory
    for(const project of projects)
      console.log(await run('open',{project,kind:project==='controller'?'diagram':'painting',source:starter(project)}))
  } else if(!mode||(mode==='check'&&directory)) console.log(JSON.stringify(await replay(directory),null,2))
  else throw Error('Use no arguments, seed NEW_HOME or check EXPORT_DIRECTORY')
}
