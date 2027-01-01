import {isDeepStrictEqual as same} from 'node:util'
import {digest} from './store.mjs'
import {check} from './schemas.mjs'
import {validateProvider} from './jobs/mask.mjs'
import {living} from './composition.mjs'
import {gridWork} from './painting.mjs'
import {checkPlate} from './inputs.mjs'
import {verifyInput} from './lift-input.mjs'

const format='phasepaint.studio/1'
const maxBytes=64*1024*1024
const bytes=value=>Buffer.byteLength(JSON.stringify(value))

function requireThat(ok,message) {
  if(!ok) throw Error('Invalid Studio bundle: '+message)
}

function fields(record,keys) {
  const allowed=keys.split(' ')
  requireThat(record && typeof record==='object' && !Array.isArray(record) &&
    Object.keys(record).every(key=>allowed.includes(key)), 'unexpected fields')
}

function checkSize(body) {
  requireThat(Array.isArray(body.versions)&&body.versions.length>0&&Array.isArray(body.proposals) &&
    body.versions.length+body.proposals.length<=4096 && bytes(body)<=maxBytes,'transfer size')
}

function replayBudget() {
  let size=0,work=0
  return (source,details,before)=>{
    size+=bytes(source)
    requireThat(size<=maxBytes,'expanded source size')
    const frames=details?.evidence.frames
    if(frames) {
      // Replaying compares both versions. A rectangular protection runs
      // a second comparison. Use the same grid costs as the actual reader.
      const passes=details.protect?.some(Array.isArray)?2:1
      work+=passes*(gridWork(living(before),frames)+gridWork(living(source),frames))
      work+=details.evidence.verification?.layerPixels??0
      if(details.fit?.type==='lift') {
        // Verify the source, static repair and up to two complete cuts.
        const path=details.fit.selection?.path
        requireThat(Array.isArray(path)&&path.length<=384,'lift path')
        work+=gridWork(living(before),1)+gridWork(living(source),1)+
          2*Math.min(16_000_000,before.width*before.height*path.length)
      } else if(details.fit!==undefined) {
        const n=details.fit?.observations?.length
        requireThat(Array.isArray(details.fit?.observations)&&n>=1&&n<=768,'motion receipt')
        work+=gridWork(living(before),n)+gridWork(living(source),n)
        if(details.fit.selection!==undefined) work+=16_000_000
      }
      requireThat(work<=512_000_000,'replay work')
    }
  }
}

// One source plus its operation log. Recreate candidates, restored sources and
// evidence on import instead of trusting an archived claim that a lock passed.
export function packBundle(row,{versions,proposals}) {
  const body={
    format,project:row.project,kind:row.kind,source:versions[0].source,
    versions:versions.map(({revision,digest,note})=>({revision,digest,note})),
    proposals:proposals.map(({proposal,revision,digest,details,decision})=>{
      const {evidence,...edit}=details
      return {proposal,revision,digest,details:edit,decision}
    })
  }
  checkSize(body)
  const charge=replayBudget()
  for(const entry of versions) charge(entry.source)
  for(const p of proposals) charge(p.source,p.details,versions[p.revision-1].source)
  return {...body,checksum:digest(body)}
}

function decision(note,allowed) {
  requireThat(allowed.includes(note.action) && ['agent','synthetic','artist'].includes(note.actor) &&
    (note.reason===undefined||typeof note.reason==='string'), 'decision')
}

function initial(note,source) {
  if(note.action==='branch') {
    fields(note,'action actor reason from to')
    decision(note,['branch'])
    check('open',{project:note.from})
    requireThat(Number.isSafeInteger(note.to)&&note.to>0,'branch revision')
  } else if(note.plate!==undefined) {
    fields(note,'plate')
    checkPlate(note.plate,source)
  } else if(note.generator) {
    fields(note,'generator')
    check('generate',note.generator)
    requireThat(!['mask','plate','translation','lift'].includes(note.generator.recipe),'expected a built-in painting recipe')
  } else {
    fields(note,'example')
    if(note.example!==undefined) check('open',{project:'source',example:note.example})
  }
}

// An undo is itself a saved revision, but is not a new edit to undo.
export function undoDestination(head,read) {
  let cursor=head
  while(cursor.note.action==='undo') {
    const to=cursor.note.to
    requireThat(Number.isSafeInteger(to)&&to>0&&to<cursor.revision,'undo link')
    cursor=read(to)
  }
  return cursor.revision-1
}

function restored(versions,note,kind) {
  fields(note,'action actor reason to')
  decision(note,['undo','restore'])
  requireThat(Number.isSafeInteger(note.to)&&note.to>=1&&note.to<=versions.length &&
    // Older Studio bundles always recorded the immediately previous revision.
    (note.action!=='undo'||note.to===versions.length-1||
      note.to===undoDestination(versions.at(-1),n=>versions[n-1])),'restore revision')
  const source=structuredClone(versions[note.to-1].source)
  if(kind==='diagram') source.revision=versions.at(-1).source.revision+1
  return source
}

// The checksum detects damaged transfers. It is not authority to replace
// a local project or proof of the identity of an artist.
export function unpackBundle(bundle,project,adapters,prepareChange) {
  const {checksum,...body}=bundle
  fields(body,'format project kind source versions proposals')
  const {kind,versions,proposals}=body
  requireThat(body.format===format && Object.hasOwn(adapters,kind),'format or kind')
  check('open',{project:body.project,kind,source:body.source})
  checkSize(body)
  requireThat(checksum===digest(body),'checksum')
  const replayed=[],pending=new Map(),approved=new Map()
  const charge=replayBudget()
  for(const [index,entry] of versions.entries()) {
    fields(entry,'revision digest note')
    const {revision,note}=entry
    requireThat(revision===index+1,'noncontiguous revision')
    let source
    if(index===0) {
      source=body.source
    } else if(note.action==='accept') {
      fields(note,'action actor reason proposal')
      const {proposal,...accepted}=note
      const candidate=approved.get(index)
      requireThat(candidate && candidate.proposal===proposal && same(candidate.decision,accepted),'acceptance')
      source=candidate.source
      approved.delete(index)
    } else source=restored(replayed,note,kind)
    adapters[kind].validate(source)
    if(index===0) initial(note,source)
    requireThat(digest(source)===entry.digest,'source digest at revision '+revision)
    charge(source)
    const row={...entry,kind,project,source}
    replayed.push(row)
    while(pending.size<proposals.length && proposals[pending.size]?.revision===revision) {
      const p=proposals[pending.size]
      fields(p,'proposal revision digest details decision')
      requireThat(typeof p.proposal==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(p.proposal)
        && !pending.has(p.proposal),'proposal ID')
      requireThat(p.digest===row.digest,'proposal base')
      fields(p.details,'intent cue mode operations protect candidateDigest provider checks fit')
      const {candidateDigest,provider,fit,...edit}=p.details
      requireThat(provider===undefined||fit===undefined,'multiple generators for one proposal')
      const args={project,revision,digest:p.digest,...edit}
      check('edit',args)
      const candidate=prepareChange(row,args)
      if(provider!==undefined) candidate.details.provider=validateProvider(provider,edit.operations,p.digest,row.source)
      if(fit!==undefined) candidate.details.fit=fit
      requireThat(candidate.details.candidateDigest===candidateDigest,'candidate digest')
      charge(candidate.source,candidate.details,row.source)
      if(fit!==undefined) verifyInput(row,candidate,fit)
      const result={...p,...candidate}
      pending.set(p.proposal,result)
      if(p.decision!==null) {
        fields(p.decision,'action actor reason')
        decision(p.decision,['accept','reject'])
        if(p.decision.action==='accept') {
          requireThat(!edit.checks||candidate.details.evidence.verification.ok,'accepted proposal fails checks')
          requireThat(!approved.has(revision),'duplicate acceptance')
          approved.set(revision,result)
        }
      }
    }
  }
  requireThat(pending.size===proposals.length && !approved.size,'orphaned proposal or acceptance')
  return db=>{
    let head
    for(const row of replayed) head=db.append(project,kind,row.revision,row.source,row.note)
    for(const p of pending.values()) {
      db.propose({project,revision:p.revision,digest:p.digest},p.source,p.details,p.proposal)
      if(p.decision) db.decide(project,p.proposal,p.decision)
    }
    return head
  }
}
