// Evaluator only. No answers, reference frames or decision fields belong in a sheet.
import {isDeepStrictEqual as same} from 'node:util'
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {prepare,renderValidated} from '../../../experiments/living/render.mjs'
import {validate} from '../../../experiments/living/validate.mjs'
import {example,inspect,validate as validateDrawing} from '../diagram.mjs'
import {station} from '../materials.mjs'

const canal = {
  version:2, id:'lockhouse', width:20, height:10,
  clocks:[{id:'current'},{id:'gate'}],
  layers:[
    {kind:'plate',id:'canal',rect:[0,0,20,10],color:'#163a56'},
    {kind:'pose',id:'stripe',rect:[0,8,2,1],color:'#a9e3eb',clock:'current',
      path:Array.from({length:8},(_,i)=>[i*2,0])},
    {kind:'pose',id:'float',rect:[1,3,2,2],color:'#f9a43c',clock:'current',
      path:Array.from({length:8},(_,i)=>[i*2,0])},
    {kind:'plate',id:'post',rect:[7,1,1,6],color:'#223043'}
  ],
  events:[{id:'opening',clock:'gate',start:[1,8],end:[5,8]}]
}

export const tasks = {
  canal:{
    kind:'painting',source:canal,
    brief:'The orange float marks the lock gate position. It must travel with the gate alone. The blue stripe follows the current. Repair only the incorrect binding. Keep every other field unchanged.'
  },
  dispatch:{
    kind:'diagram',source:example(),
    brief:'In every view rename the shared Worker box to Dispatcher. Keep all routes, periods, signals, labels elsewhere and geometry intact. Advance the drawing revision once.'
  },
  recovery:{
    kind:'painting',source:station({flakes:3}),
    brief:'Resume this station painting. Recolour the moving headlamp to #ffe2aa. Keep its travel, beam, weather, event and all other source properties intact. Return editable source for another session.'
  }
}

export function answer(task) {
  const source=structuredClone(tasks[task].source)
  if(task==='dispatch') {
    source.items.find(i=>i.id==='worker').text='Dispatcher'
    source.revision++
  } else if(task==='canal') source.layers.find(l=>l.id==='float').clock='gate'
  else source.layers.find(l=>l.id==='headlamp').color='#ffe2aa'
  return source
}

// Count changed leaves in the returned source, independent of author claims.
// A missing or added subtree is one structural change.
function edits(a,b) {
  if(a===b) return 0
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b)) return 1
  let count=0
  for(const key of new Set([...Object.keys(a),...Object.keys(b)])) count+=edits(a[key],b[key])
  return count
}

function compareFrames(source,expected,base) {
  const [a,b]=base.clocks.map(c=>c.id)
  const diagnostics={frames:64,mismatches:0,synchronizedMismatches:0,unintendedPixels:0}
  for(const scene of [source,expected,base]) prepare(scene)
  for(let i=0;i<8;i++) for(let j=0;j<8;j++) {
    const phases={[a]:[i,8],[b]:[j,8]}
    const [frame,target,original]=[source,expected,base].map(s=>{
      const rgba=renderValidated(s,phases)
      return new Uint32Array(rgba.buffer,rgba.byteOffset,rgba.length/4)
    })
    let different=false
    for(let k=0;k<frame.length;k++) {
      if(frame[k]!==target[k]) different=true
      if(frame[k]!==original[k]&&target[k]===original[k]) diagnostics.unintendedPixels++
    }
    if(different) {
      diagnostics.mismatches++
      if(i===j) diagnostics.synchronizedMismatches++
      diagnostics.firstMismatch ??= phases
    }
  }
  return diagnostics
}

// A real disk boundary: author data is one JSON argument, never executable code.
// Process A saves. Process B reopens, exports and stages a further edit.
function recover(source) {
  const home=mkdtempSync(join(tmpdir(),'phasepaint-recover-'))
  const cli=fileURLToPath(new URL('../cli.mjs',import.meta.url))
  const call=(tool,args)=>JSON.parse(execFileSync(process.execPath,[cli,tool,JSON.stringify(args)],{
    env:{...process.env,PHASEPAINT_HOME:home},timeout:30000
  }))
  try {
    const project='station'
    const {revision,digest}=call('open',{project,kind:'painting',source})
    const reopened=call('export',{project})
    const operation={op:'set',id:'headlamp',field:'color',value:'#ffffff'}
    const edit=call('edit',{project,revision,digest,intent:'Check continued editability',operations:[operation]})
    return reopened.digest===digest && same(reopened.source,source) && edit.candidateDigest!==digest
  } finally { rmSync(home,{recursive:true,force:true}) }
}

function diagramCheck(source) {
  const report=inspect(source,{snapshot:'retries'})
  const views=report.cues.filter(c=>c.visible.includes('worker')).length
  const routes=report.objects.filter(o=>o.description?.includes('Dispatcher')).map(o=>o.id)
  const queue=report.objects.find(o=>o.id==='inbox')?.value
  return {views,routes,queue,correct:views===3 && queue===57 &&
    same(routes,['take','deliver','hold','send-review'])}
}

export function grade(task,source) {
  if(!Object.hasOwn(tasks,task)) throw Error('Unknown task')
  const base=tasks[task].source, expected=answer(task)
  try {
    if(!source || JSON.stringify(source).length>65536) throw Error('Invalid source size')
    if(task==='dispatch') validateDrawing(source)
    else validate(source)
  } catch {
    return {accepted:false,unintended:null,edits:null,diagnostics:{error:'invalid source'}}
  }
  const count=edits(base,source)
  const normalized=structuredClone(source)
  if(task==='dispatch') {
    const worker=normalized.items.find(o=>o.id==='worker')
    if(worker) worker.text='Worker'
    if(normalized.revision===expected.revision) normalized.revision=base.revision
  } else {
    const id=task==='canal'?'float':'headlamp'
    const layer=normalized.layers.find(l=>l.id===id)
    const field=task==='canal'?'clock':'color'
    if(layer) layer[field]=base.layers.find(l=>l.id===id)[field]
  }
  const unintended=!same(normalized,base)
  let diagnostics, editable
  if(task==='dispatch') diagnostics=diagramCheck(source)
  else if(source.width===base.width && source.height===base.height && same(source.clocks,base.clocks)
      && source.version===2 && source.layers.every(l=>['plate','pose'].includes(l.kind))) {
    diagnostics=compareFrames(source,expected,base)
  } else diagnostics={error:'unexpected structure'}
  if(task==='recovery' && same(source,expected)) editable=recover(source)
  const accepted=same(source,expected) && !diagnostics.error && !diagnostics.mismatches &&
    diagnostics.correct!==false && editable!==false
  return {accepted,unintended,edits:count,diagnostics,...(editable===undefined?{}:{editable})}
}
