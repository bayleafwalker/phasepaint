// The workspace owns the source, scope, job state and operation. Workers
// receive only rendered RGB, prompt coordinates and the exact writable mask.
import {createHash, randomUUID} from 'node:crypto'
import {transaction, digest} from '../store.mjs'
import {living} from '../composition.mjs'
import {checkWork} from '../painting.mjs'
import {prepare, renderValidated} from '../../../experiments/living/render.mjs'
import {decodeCoverage} from '../../../experiments/living/masks.mjs'

const string={type:'string'}, integer={type:'integer'}, list=items=>({type:'array',items})
const phases={type:'object',additionalProperties:list(integer)}
const providers=['connected','difference','sam2']
export const maskSchema={
  type:'object',required:['provider','layer','box','phases'],additionalProperties:false,
  properties:{provider:{enum:providers},layer:string,color:string,box:list(integer),
    phases,alternate:phases,points:list(list(integer)),tolerance:integer,
    allowed:string,protect:list(list(integer)),maxPixels:integer}
}
export const resultSchema={
  type:'object',required:['claim','coverage'],additionalProperties:false,
  properties:{claim:string,coverage:string}
}

const uuid=id=>typeof id==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const fingerprint=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const range=(n,lo,hi)=>Number.isInteger(n) && n>=lo && n<=hi

function check(ok,message) {
  if(!ok) throw Error(message)
}

function exact(obj,keys) {
  const fields=keys.split(' ')
  check(obj && Object.keys(obj).length===fields.length && fields.every(k=>Object.hasOwn(obj,k)),
    'Unexpected mask job fields')
}

// Bundle import can verify the link to the source and staged operation. A
// recorded model name or RGB digest alone is not evidence of worker identity.
export function validateProvider(record,operations,sourceDigest,source) {
  exact(record,'type provider job layer sourceDigest requestDigest images coverageDigest changedPixels')
  const {provider,job,layer,images,changedPixels}=record
  const op=operations[0]
  const added=op?.op==='addLayer' && op.layer?.kind==='mask'
  const coverage=added?op.layer.coverage:op?.value
  check(record.type==='mask' && providers.includes(provider) && uuid(job) &&
    fingerprint(record.sourceDigest) && record.sourceDigest===sourceDigest &&
    fingerprint(record.requestDigest) && Array.isArray(images) &&
    images.length===(provider==='difference'?2:1) && images.every(fingerprint) &&
    range(changedPixels,1,65536) && operations.length===1 &&
    (added?op.layer.id===layer && !Object.hasOwn(op,'before'):
      op?.op==='set' && op.field==='coverage' && op.id===layer) &&
    typeof coverage==='string' && coverage.length<=4*Math.ceil(65536/3) &&
    record.coverageDigest===sha(Buffer.from(coverage,'base64')),
    'Invalid mask provider provenance')
  const previous=(source?.scene??source)?.layers.find(l=>l.id===layer)
  const before=previous?.coverage ? Buffer.from(previous.coverage,'base64') : null
  const after=Buffer.from(coverage,'base64')
  check(after.length<=65536 && (added?!previous:previous?.kind==='mask' && before?.length===after.length) &&
    after.reduce((n,value,i)=>n+Number(value!==(before?.[i]??0)),0)===changedPixels,
    'Incorrect mask provider change count')
  return record
}

function checkBase(row,base) {
  check(row.revision===base.revision && row.digest===base.digest,'Stale mask job revision or source digest')
}

function scope(row,mask) {
  check(row.kind==='painting','Mask jobs require a painting')
  const scene=living(row.source)
  const {width:w,height:h}=scene
  check(w<=1720 && h<=720 && w*h<=65536,'Mask canvas exceeds local worker limit')
  checkWork([scene],mask.provider==='difference'?2:1)
  check(/^[a-z][a-z0-9-]{0,47}$/.test(mask.layer),'Invalid mask layer ID')
  const target=(row.source.scene??row.source).layers.find(l=>l.id===mask.layer)
  if(target) {
    check(target.kind==='mask' && !row.source.reflections?.some(r=>r.id===target.id) &&
      mask.color===undefined,'Expected an existing static mask without recolouring')
  } else check(scene.layers.length<64 && /^#[0-9a-f]{6}$/i.test(mask.color),'New mask requires a free slot and colour')

  const {box,points=[],tolerance=0,protect=[],maxPixels=w*h}=mask
  const [x,y,right,bottom]=box
  check(box.length===4 && x>=0 && y>=0 && x<right && y<bottom && right<=w && bottom<=h,
    'Invalid mask box')
  check(range(tolerance,0,255) && range(maxPixels,1,w*h),'Invalid tolerance or pixel limit')
  if(mask.provider==='difference') check(mask.alternate && !points.length,'Difference needs an alternate view and no seeds')
  else check(!mask.alternate && range(points.length,1,8) &&
    points.every(p=>p.length===2 && range(p[0],x,right-1) && range(p[1],y,bottom-1)),
    'Expected 1–8 seeds inside box and no alternate view')
  for(const vector of [mask.phases,mask.alternate].filter(Boolean)) {
    check(Object.keys(vector).length===scene.clocks.length && scene.clocks.every(({id})=>{
      const p=vector[id]
      return Object.hasOwn(vector,id) && p.length===2 && p[0]>=0 && p[0]<p[1] && p[1]<=0xffffffff
    }),'Expected every clock as a canonical u32 turn')
  }
  const allowed=mask.allowed===undefined?Buffer.alloc(w*h,255):Buffer.from(decodeCoverage(mask.allowed,w,h))
  const rect=target?.rect??[x,y,right-x,bottom-y]
  const [tx,ty,tw,th]=rect
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    if(i<x||i>=right||j<y||j>=bottom||i<tx||i>=tx+tw||j<ty||j>=ty+th) allowed[j*w+i]=0
  }
  check(protect.length<=64,'Too many mask protections')
  for(const region of protect) {
    const [left,top,width,height]=region
    check(region.length===4 && left>=0 && top>=0 && width>0 && height>0 &&
      left+width<=w && top+height<=h,'Invalid protected region')
    for(let j=top;j<top+height;j++) allowed.fill(0,j*w+left,j*w+left+width)
  }
  check(allowed.includes(255),'No writable mask pixels')
  return {scene,allowed,target,rect}
}

function pull(row,record) {
  const {mask}=record
  const {scene,allowed}=scope(row,mask)
  prepare(scene)
  const {width,height}=scene
  const images=[mask.phases,mask.alternate].filter(Boolean).map(turns=>{
    const rgba=renderValidated(scene,turns)
    const rgb=Buffer.alloc(width*height*3)
    for(let p=0;p<width*height;p++) {
      check(rgba[4*p+3]===255,'Mask worker needs opaque frames')
      rgb.set(rgba.subarray(4*p,4*p+3),3*p)
    }
    return rgb
  })
  record.state='claimed'
  record.claim=randomUUID()
  record.images=images.map(sha)
  const {provider,box,points=[],tolerance=0}=mask
  return {claim:record.claim,width,height,provider,box,points,tolerance,
    allowed:allowed.toString('base64'),images:images.map(b=>b.toString('base64'))}
}

function finish(row,record,result,prepareChange) {
  check(record.state==='claimed' && record.claim===result.claim,'Inactive or wrong mask claim')
  const {job,mask,brief,images}=record
  const {scene,allowed,target,rect}=scope(row,mask)
  const {width,height}=scene
  const selected=decodeCoverage(result.coverage,width,height)
  check(!selected.some((value,i)=>value && !allowed[i]),'Worker crossed mask scope or lock')
  const [x,y,w,h]=rect
  const bytes=target?Buffer.from(target.coverage,'base64'):Buffer.alloc(w*h)
  let changedPixels=0
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
    const p=(j+y)*width+x+i, k=j*w+i
    if(allowed[p] && selected[p]!==bytes[k]) {
      bytes[k]=selected[p]
      changedPixels++
    }
  }
  check(changedPixels && changedPixels<=(mask.maxPixels??width*height),'Unchanged or over-budget mask')
  const coverage=bytes.toString('base64')
  const operations=[target?{op:'set',id:target.id,field:'coverage',value:coverage}:
    {op:'addLayer',layer:{id:mask.layer,kind:'mask',rect,color:mask.color,coverage}}]
  const {source,details}=prepareChange(row,{...record.base,operations,intent:brief,
    mode:target?'restricted':'structure',protect:mask.protect??[]})
  details.provider=validateProvider({type:'mask',provider:mask.provider,job,layer:mask.layer,
    sourceDigest:row.digest,requestDigest:digest(mask),images,coverageDigest:sha(bytes),changedPixels},
    operations,row.digest,row.source)
  return {source,details}
}

function status(record) {
  const {job,base,state,proposal,provider}=record
  return {job,...base,state,proposal,provider}
}

function read(db,project,job) {
  const record=db.maskJob(project,job)
  check(record && record.base.project===project && record.job===job,'Unknown mask job')
  return record
}

export function maskJob(a,prepareChange) {
  const {project,action}=a
  if(action==='queue') {
    exact(a,'project recipe action revision digest brief mask')
    check(a.brief.trim() && a.brief.length<=1024,'Expected a short mask brief')
    const row=transaction(false,db=>db.read(project))
    checkBase(row,a)
    scope(row,a.mask)
    const base={project,revision:row.revision,digest:row.digest}
    const record={job:randomUUID(),base,mask:a.mask,brief:a.brief,state:'queued'}
    return transaction(true,db=>{
      checkBase(db.read(project),base)
      db.saveMaskJob(project,record.job,record)
      return status(record)
    })
  }
  exact(a,action==='finish'?'project recipe action job result':'project recipe action job')
  check(uuid(a.job),'Expected mask job ID')
  const {record,row}=transaction(false,db=>({record:read(db,project,a.job),row:db.read(project)}))
  if(action==='status') return status(record)
  const {state,claim}=record
  if(action!=='cancel') checkBase(row,record.base)
  let packet,staged
  if(action==='pull') {
    check(state==='queued','Mask job is not queued')
    packet=pull(row,record)
  } else if(action==='finish') {
    staged=finish(row,record,a.result,prepareChange)
    record.state='staged'
    record.provider=staged.details.provider
  } else if(action==='retry'||action==='cancel') {
    check(state==='claimed'||(state==='queued'&&action==='cancel'),'Cannot retry or cancel this mask job')
    record.state=action==='cancel'?'cancelled':'queued'
  } else throw Error('Unknown mask job action')
  if(record.state!=='claimed') delete record.claim

  // Rendering and phase checks run outside the write transaction. Recheck
  // both base and claim before staging the sole reversible operation.
  return transaction(true,db=>{
    const current=read(db,project,a.job)
    check(current.state===state && current.claim===claim,'Mask job changed during processing')
    if(action!=='cancel') checkBase(db.read(project),record.base)
    if(staged) record.proposal=db.propose(row,staged.source,staged.details)
    db.saveMaskJob(project,a.job,record)
    return {...status(record),...(packet?{packet}:{})}
  })
}
