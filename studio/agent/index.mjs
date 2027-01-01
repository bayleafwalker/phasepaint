import {exportNative} from '../../experiments/living/native.mjs'
import * as painting from './painting.mjs'
import * as diagram from './diagram.mjs'
import {discover,station} from './materials.mjs'
import {transaction,digest} from './store.mjs'
import {check} from './schemas.mjs'
import {clockSteps} from './clocks.mjs'
import {packBundle,unpackBundle} from './bundle.mjs'
import {evidence} from './evidence.mjs'
import {verifyPlayback} from './parity.mjs'
export {schemas} from './schemas.mjs'

const adapters={painting,diagram}
const examples={harbour:painting.example,mail:diagram.example,blank:diagram.blank,station}
const handle=({project,kind,revision,digest})=>({project,kind,revision,digest})

function create(db,a,generate) {
  let {project,kind,source,example}=a
  if(generate) {
    if(!a.brief.trim()) throw Error('Describe the intended effect')
    source=station(a)
    kind='painting'
  } else if(example) {
    if(source || kind) throw Error('Choose an example or supply kind and source')
    source=examples[example]()
    kind=['mail','blank'].includes(example)?'diagram':'painting'
  }
  if(!kind || !source) throw Error('Structural creation requires kind and source')
  adapters[kind].validate(source)
  return db.append(project,kind,1,source,generate?{generator:a}:{example})
}

function compare(kind,before,after,options) {
  if(kind==='painting') return painting.review(before,{...options,candidates:[after]})
  return diagram.compare(before,after,options)
}

function requireBase(row,a) {
  if(row.revision!==a.revision || row.digest!==a.digest)
    throw Error('Stale revision or source digest. Reopen and inspect the current project.')
}

function prepareChange(row,a) {
  const {kind,source}=row
  requireBase(row,a)
  const {intent,operations,protect=[],cue,mode}=a
  if(!intent.trim()) throw Error('Describe the intended change')
  const next=adapters[kind].edit(source,operations,protect,{cue,mode})
  if(digest(next)===row.digest) throw Error('No change')
  const evidence=compare(kind,source,next,{cue})
  const details={intent,operations,protect,cue,mode,evidence,candidateDigest:digest(next)}
  return {source:next,details}
}

function change(db,row,a) {
  const {source,details}=prepareChange(row,a)
  const proposal=db.propose(row,source,details)
  return {...handle(row),proposal,...details}
}

function history(db,row,a) {
  const {project,kind,revision}=row
  const {action='list',actor='agent',reason}=a
  if(action==='list') return {...handle(row),...db.history(project)}
  requireBase(row,a)
  const note={action,actor,reason}
  if(action==='accept'||action==='reject') {
    if(!a.proposal) throw Error('Expected proposal')
    const p=db.proposal(project,a.proposal)
    if(p.decision) throw Error('Already decided')
    requireBase(row,p)
    db.decide(project,p.proposal,note)
    if(action==='reject') return {...handle(row),rejected:p.proposal}
    return db.append(project,kind,revision+1,p.source,{...note,proposal:p.proposal})
  }
  if(action==='branch'&&!a.destination) throw Error('Expected destination')
  const to=action==='undo'?revision-1:action==='branch'?a.to??revision:a.to
  if(!to) throw Error('Expected an existing revision to restore')
  const {source}=db.read(project,to)
  if(action==='branch') return db.append(a.destination,kind,1,source,{...note,from:project,to})
  if(kind==='diagram') source.revision=row.source.revision+1
  adapters[kind].validate(source)
  return db.append(project,kind,revision+1,source,{...note,to})
}

function select(db,a) {
  const p=a.proposal && db.proposal(a.project,a.proposal)
  const row=db.read(a.project,a.revision??p?.revision)
  if(p) requireBase(row,p)
  const before=a.before!==undefined?db.read(a.project,a.before).source:p?row.source:undefined
  return {row,source:p?p.source:row.source,before}
}

export async function run(tool,args={}) {
  check(tool,args)
  const a=structuredClone(args)
  if(tool==='discover') {
    const materials=discover(a)
    const first=materials[0]
    let image
    if(first && a.preview) {
      if(first.kind==='diagram'&&a.preview==='loop') throw Error('Diagram supports frame only')
      const scale=first.example==='harbour'?12:3
      image=await adapters[first.kind].render(examples[first.example](),{mode:a.preview,scale})
    }
    return {materials,image,generators:[{
    recipe:'station',inputs:['brief (provenance)','light (#RRGGBB)','flakes (0..20)'],
    output:'Living v2',license:'MIT',cost:'local CPU, no service fees'
    }],targets:['source','portable','corpus','bundle']}
  }
  if(tool==='open'&&a.bundle) {
    if(a.source||a.kind||a.example) throw Error('Choose a bundle or a new source')
    return transaction(true,unpackBundle(a.bundle,a.project,adapters,prepareChange))
  }
  if(tool==='generate'||(tool==='open'&&(a.example||a.kind||a.source)))
    return transaction(true,db=>create(db,a,tool==='generate'))
  if(tool==='edit'||tool==='history') return transaction(true,db=>{
    const row=db.read(a.project)
    return tool==='edit'?change(db,row,a):history(db,row,a)
  })
  if(tool==='export'&&['bundle','corpus'].includes(a.format)) {
    if(a.proposal||a.revision!==undefined) throw Error('Export covers the whole project')
    return transaction(false,db=>{
      const row=handle(db.read(a.project)), log=db.history(a.project,true)
      return a.format==='bundle'?{...row,bundle:packBundle(row,log)}:{...row,...log}
    })
  }
  const {row,source,before}=transaction(false,db=>select(db,a))
  const result=handle(row)
  if(a.proposal) Object.assign(result,{proposal:a.proposal,candidateDigest:digest(source)})
  const adapter=adapters[row.kind]
  switch(tool) {
    case 'open': return result
    case 'inspect': return {...result,inspection:adapter.inspect(source,a)}
    case 'render': {
      if(row.kind==='painting') Object.assign(result,{
        clocks:source.clocks.map(c=>c.id),clockSteps:clockSteps(source),width:source.width,height:source.height
      })
      else if((a.mode&&a.mode!=='frame')||a.crop||a.scale) throw Error('Diagram supports frame only')
      return {...result,image:await adapter.render(source,{...a,before})}
    }
    case 'review': {
      if(before&&a.candidates) throw Error('Choose a comparison or a candidate set')
      if(row.kind==='diagram'&&a.candidates) throw Error('Compare diagram proposals or revisions')
      const review=before?compare(row.kind,before,source,a):
        row.kind==='painting'?painting.review(source,a):diagram.inspect(source,a)
      if(a.verifyPlayback) {
        if(row.kind!=='painting') throw Error('Playback parity requires a painting')
        const vectors=a.phases?[a.phases]:review.observations.map(o=>o.phases)
        if(!vectors.length) vectors.push(Object.fromEntries(source.clocks.map(c=>[c.id,[0,1]])))
        result.playback=await verifyPlayback(source,vectors)
        if(before) result.beforePlayback=await verifyPlayback(before,vectors)
      }
      if(before&&row.kind==='painting') {
        return {...result,review,...await evidence(before,source,review,a)}
      }
      // Return the first distinguishing frame in context. The report carries crop bounds.
      const phases=review.observations?.[0]?.phases
      if(phases) {
        const image=await painting.render(source,{phases})
        return {...result,review,image,phases}
      }
      return {...result,review}
    }
    case 'export': {
      if(a.format!=='portable') return {...result,source}
      const diagramMode=row.kind==='diagram'
      const bytes=diagramMode?Buffer.from(diagram.portable(source,a)):exportNative(source,{exact:true,hz:144}).pack
      return {...result,mimeType:diagramMode?'text/html':'application/octet-stream',data:bytes.toString('base64')}
    }
  }
}
