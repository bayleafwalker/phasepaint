import {exportNative} from '../../experiments/living/native.mjs'
import * as painting from './painting.mjs'
import * as composition from './composition.mjs'
import {living} from './composition.mjs'
import * as diagram from './diagram.mjs'
import {timing} from './timing.mjs'
import {discover,generators,recipes,paintings} from './materials.mjs'
import {capture,remember} from './library.mjs'
import {focus} from './focus.mjs'
import {transaction,digest} from './store.mjs'
import {check} from './schemas.mjs'
import {clockSteps} from './clocks.mjs'
import {packBundle,unpackBundle,undoDestination} from './bundle.mjs'
import {evidence} from './evidence.mjs'
import {comparisonSheet} from './comparison-sheet.mjs'
import {verifyPlayback} from './parity.mjs'
import {maskJob} from './jobs/mask.mjs'
export {schemas} from './schemas.mjs'

const adapters={painting:composition,diagram}
const examples={mail:diagram.example,blank:diagram.blank,timing,...paintings}
const handle=({project,kind,revision,digest})=>({project,kind,revision,digest})

function create(db,a,generate) {
  let {project,kind,source,example}=a
  if(generate) {
    if(!a.brief.trim()) throw Error('Describe the intended effect')
    source=recipes[a.recipe](a)
    kind='painting'
  } else if(example) {
    if(source || kind) throw Error('Choose an example or supply kind and source')
    source=examples[example]()
    kind=['mail','blank','timing'].includes(example)?'diagram':'painting'
  }
  if(!kind || !source) throw Error('Structural creation requires kind and source')
  adapters[kind].validate(source)
  return db.append(project,kind,1,source,generate?{generator:a}:{example})
}

function compare(kind,before,after,options) {
  if(kind==='painting') return reviewPaintings([before,after],options)
  return diagram.compare(before,after,options)
}

function hasTarget(source,target) {
  return (source.scene??source).layers.some(l=>l.id===target)
}

function reviewPaintings(sources,options,scenes=sources.map(living)) {
  const knownDormant=options.target!==undefined&&sources.some(s=>hasTarget(s,options.target))&&
    !scenes.some(s=>hasTarget(s,options.target))
  const report=painting.review(scenes[0],{...options,candidates:scenes.slice(1),knownDormant})
  if(knownDormant) report.dormant=true
  for(const pair of report.comparisons) {
    pair.changedBindings=composition.changedBindings(sources[0],sources[pair.candidate])
    const original=sources[0],next=sources[pair.candidate]
    pair.authoredLayers=painting.changes(original.scene??original,next.scene??next)
  }
  return report
}

function verificationVectors(scene,review,phases) {
  const vectors=[]
  function add(p) {
    if(p && !vectors.some(q=>scene.clocks.every(({id})=>p[id]?.[0]===q[id]?.[0]&&p[id]?.[1]===q[id]?.[1])))
      vectors.push(p)
  }
  add(phases)
  for(const observation of review.observations) add(observation.phases)
  // The largest visible change in a proposal may differ from the first
  // distinguishing turn. Check the actual sheet and any event-only delta.
  if(review.comparisons.length===1) {
    const [pair]=review.comparisons
    add(pair.witness?.phases)
    add(pair.eventWitness?.phases)
  }
  if(!vectors.length) add(Object.fromEntries(scene.clocks.map(c=>[c.id,[0,1]])))
  return vectors
}

// A difference map alone cannot identify newly exposed background paint.
// Return the actual composited stacks, even in a solo layer comparison.
function explainChanges(proof,before,after) {
  const pixels=proof.regions.map(r=>r.pixel)
  if(!pixels.length) return []
  const samples=source=>composition.inspect(source,{pixels,phases:proof.phases,traceLights:false}).samples
  const left=samples(before),right=samples(after)
  return pixels.map((pixel,i)=>({pixel,before:left[i].owners,after:right[i].owners}))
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
  if(kind==='painting' && cue!==undefined) throw Error('Cues require a diagram')
  const next=adapters[kind].edit(source,operations,protect,{cue,mode})
  if(digest(next)===row.digest) throw Error('No change')
  const evidence=compare(kind,source,next,{cue})
  const details={intent,operations,protect,cue,mode,evidence,candidateDigest:digest(next)}
  return {source:next,details}
}

function change(a) {
  const row=transaction(false,db=>db.read(a.project))
  const {source,details}=prepareChange(row,a)
  // Another session may accept a revision while we enumerate phases. Keep
  // expensive rendering outside the write lock and check again at commit.
  return transaction(true,db=>{
    requireBase(db.read(a.project),row)
    const proposal=db.propose(row,source,details)
    return {...handle(row),proposal,...details}
  })
}

function history(db,row,a) {
  const {project,kind,revision}=row
  const {action='list',actor='agent',reason}=a
  if(action==='list') return {...handle(row),...db.history(project)}
  requireBase(row,a)
  if(action==='remember'||action==='forget') return {...handle(row),...remember(db,row,a)}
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
  const to=action==='undo'?undoDestination(row,n=>db.read(project,n)):action==='branch'?a.to??revision:a.to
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
    const saved=['saved','all'].includes(a.scope)?transaction(false,db=>db.materials()):[]
    const materials=discover(a,saved)
    const first=materials[0]
    let image
    if(first && a.preview) {
      if(first.kind==='diagram'&&a.preview==='loop') throw Error('Diagram supports frame only')
      if(first.example) {
        const scale=first.example==='harbour'?12:3
        const source=examples[first.example]()
        image=first.kind==='painting'?await painting.render(living(source),{mode:a.preview,scale}):await diagram.render(source)
      } else {
        const preview=await run('render',{...first.preview,mode:a.preview})
        if(preview.digest!==first.sourceDigest) throw Error('Saved material source digest changed')
        image=preview.image
      }
    }
    return {materials,image,generators:generators(),targets:['source','portable','corpus','bundle','living','player','material']}
  }
  if(tool==='open'&&a.bundle) {
    if(a.source||a.kind||a.example) throw Error('Choose a bundle or a new source')
    return transaction(true,unpackBundle(a.bundle,a.project,adapters,prepareChange))
  }
  if(tool==='generate'&&a.recipe==='mask') return maskJob(a,prepareChange)
  if(tool==='generate'||(tool==='open'&&(a.example||a.kind||a.source)))
    return transaction(true,db=>create(db,a,tool==='generate'))
  if(tool==='edit') return change(a)
  if(tool==='history') return transaction((a.action??'list')!=='list',db=>history(db,db.read(a.project),a))
  if(tool==='export'&&['bundle','corpus'].includes(a.format)) {
    if(a.proposal||a.revision!==undefined) throw Error('Export covers the whole project')
    return transaction(false,db=>{
      const row=handle(db.read(a.project)), log=db.history(a.project,true)
      return a.format==='bundle'?{...row,bundle:packBundle(row,log)}:{...row,...log}
    })
  }
  const {row,source,before}=transaction(false,db=>select(db,a))
  if(a.state!==undefined&&source.format!=='phasepaint.timing/1') throw Error('State requires a timing diagram')
  const result=handle(row)
  if(a.proposal) Object.assign(result,{proposal:a.proposal,candidateDigest:digest(source)})
  const adapter=adapters[row.kind]
  switch(tool) {
    case 'open': return result
    case 'inspect': {
      if(row.kind==='diagram'&&a.pixels) throw Error('Pixel stacks require a painting')
      const report=adapter.inspect(source,a)
      return {...result,inspection:a.detail==='focus'?focus(report,a):report}
    }
    case 'render': {
      if(row.kind==='diagram') {
        if((a.mode&&a.mode!=='frame')||a.crop||a.scale||a.moments||a.delay!==undefined) throw Error('Diagram supports frame only')
        return {...result,image:await diagram.render(source,a)}
      }
      const scene=living(source)
      const knownDormant=a.target!==undefined&&hasTarget(source,a.target)&&!hasTarget(scene,a.target)
      const image=await painting.render(scene,{...a,before:before&&living(before),knownDormant})
      return {...result,clocks:scene.clocks.map(c=>c.id),clockSteps:clockSteps(scene),
        width:scene.width,height:scene.height,image}
    }
    case 'review': {
      if(before&&a.candidates) throw Error('Choose a comparison or a candidate set')
      if(row.kind==='diagram'&&a.candidates) throw Error('Compare diagram proposals or revisions')
      if(row.kind==='diagram') {
        if(a.estimate) throw Error('Grid estimates require a painting')
        if(a.verifyPlayback) throw Error('Playback parity requires a painting')
        if(a.directions) throw Error('Repair directions require a painting')
        return {...result,review:before?compare(row.kind,before,source,a):diagram.inspect(source,a)}
      }
      if(a.candidates?.length>15) throw Error('Expected up to 15 alternatives')
      const inputs=before?[before,source]:[source,...(a.candidates??[])]
      const candidates=inputs.map(living)
      if(a.estimate) {
        if(a.directions||a.verifyPlayback) throw Error('An estimate skips playback and advice')
        if(a.target!==undefined&&!inputs.some(input=>hasTarget(input,a.target))) throw Error('Unknown layer '+a.target)
        return {...result,estimate:painting.estimate(candidates,a.target)}
      }
      const scene=candidates[before?1:0],previous=before&&candidates[0]
      const review=reviewPaintings(inputs,a,candidates)
      if(a.directions) {
        const {advise}=await import('./repair/advice.mjs')
        result.advice=advise(source,scene,a.directions)
      }
      if(a.verifyPlayback) {
        const vectors=verificationVectors(scene,review,a.phases)
        result.playback=await verifyPlayback(scene,vectors)
        if(previous) result.beforePlayback=await verifyPlayback(previous,vectors)
        else if(a.candidates?.length) {
          result.alternatives=[]
          for(const [i,candidate] of candidates.slice(1).entries())
            result.alternatives.push({candidate:i+1,...await verifyPlayback(candidate,vectors)})
        }
      }
      if(previous) {
        const proof=await evidence(previous,scene,review,a)
        proof.impact=explainChanges(proof,before,source)
        const select={project:row.project,revision:row.revision,...(a.proposal&&{proposal:a.proposal})}
        proof.suggestions=proof.suggestions.map(({tool,...params})=>({
          tool,...params,args:{...select,...params,...(tool==='inspect'&&a.target&&hasTarget(source,a.target)&&{target:a.target})}
        }))
        return {...result,review,...proof}
      }
      const phases=review.observations?.[0]?.phases
      if(phases) return {...result,review,phases,...await comparisonSheet(candidates,review)}
      return {...result,review}
    }
    case 'export': {
      if(a.format==='material') {
        if(row.kind!=='painting') throw Error('Material export requires a painting')
        return {...result,material:capture(source,a.target)}
      }
      if(a.target!==undefined) throw Error('A target requires a material export')
      if(a.format==='player') {
        const html=row.kind==='diagram'?diagram.portable(source,a):
          await (await import('./player.mjs')).player(living(source))
        return {...result,mimeType:'text/html',data:Buffer.from(html).toString('base64')}
      }
      if(a.format==='living') {
        if(row.kind!=='painting') throw Error('Living export requires a painting')
        return {...result,source:living(source)}
      }
      if(a.format!=='portable') return {...result,source}
      const diagramMode=row.kind==='diagram'
      const bytes=diagramMode?Buffer.from(diagram.portable(source,a)):exportNative(living(source),{exact:true,hz:144}).pack
      return {...result,mimeType:diagramMode?'text/html':'application/octet-stream',data:bytes.toString('base64')}
    }
  }
}
