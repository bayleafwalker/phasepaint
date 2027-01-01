import {isDeepStrictEqual as same} from 'node:util'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {readPlate} from './plates/import.mjs'
import {lift} from './plates/lift.mjs'
import {digest} from './store.mjs'
import {batchReaders,validate} from './painting.mjs'
import {rgb8,verifyMotion} from './inputs.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const raw=source=>{
  const [reader]=batchReaders([validate(source)],1)
  return rgb8(reader,Object.fromEntries(source.clocks.map(c=>[c.id,[0,1]])))
}

function request(row,{id,clock,path,rect,coverage},intent,protect,checks) {
  const {source}=row
  if(row.kind!=='painting'||source.version!==2||source.layers.some(l=>l.clock))
    throw Error('Lift requires a static Living v2 painting')
  if(!source.clocks.some(c=>c.id===clock)) throw Error('Unknown lift clock')
  if(!Array.isArray(protect)||protect.length>64) throw Error('Expected up to 64 protections')
  const {width,height}=source
  const selection={id,clock,path,rect,...(coverage!==undefined&&{coverage})}
  const options={...selection,width,height,baseLayers:source.layers.length,rgb:raw(source)}
  const {coverage:allowed,report}=lift(options)
  if(source.layers.some(l=>report.foregroundLayers.includes(l.id))) throw Error('Choose a new lift ID')
  for(const lock of protect) {
    if(typeof lock==='string') {
      if(!source.layers.some(l=>l.id===lock)) throw Error('Unknown protected layer '+lock)
      continue
    }
    const [x,y,w,h]=lock
    if(lock.length!==4||!lock.every(Number.isSafeInteger)||x<0||y<0||w<1||h<1||x+w>width||y+h>height)
      throw Error('Invalid lift protection')
    for(let j=y;j<y+h;j++) allowed.fill(0,j*width+x,j*width+x+w)
  }
  const writablePixels=allowed.reduce((n,byte)=>n+(byte===255),0)
  const maskDigest=hash(allowed)
  const requestDigest=digest({type:'lift',revision:row.revision,baseDigest:row.digest,
    selection,intent,protect,checks,maskDigest})
  const fit={type:'lift',baseDigest:row.digest,selection,requestDigest,maskDigest}
  return {options,allowed,report:{...report,writablePixels},fit}
}

// A provider may repaint the whole canvas. Copy only those samples which
// can become exposed and are outside every protected rectangle.
function complete({options,allowed,report,fit},rgb) {
  const replacement=Buffer.from(options.rgb)
  for(let p=0;p<allowed.length;p++) if(allowed[p])
    rgb.copy(replacement,p*3,p*3,p*3+3)
  const result=lift({...options,replacement})
  return {status:'fit',fit:{...fit,backingDigest:hash(replacement)},operations:result.operations,
    report:{...result.report,writablePixels:report.writablePixels}}
}

export async function liftPaint(row,{brief,lift:spec}) {
  const req=request(row,spec,brief,spec.protect??[],spec.checks)
  const {width,height}=req.options
  if(spec.png===undefined) {
    const data=await sharp(req.allowed,{raw:{width,height,channels:1}}).png().toBuffer()
    return {status:'needs-backing',requestDigest:req.fit.requestDigest,maskDigest:req.fit.maskDigest,
      sourceView:{project:row.project,revision:row.revision},report:req.report,
      image:{mimeType:'image/png',width,height,data:data.toString('base64')}}
  }
  if(req.fit.requestDigest!==spec.requestDigest) throw Error('Stale lift request. Request a new backing mask.')
  const plate=await readPlate(spec.png)
  if(width!==plate.width||height!==plate.height) throw Error('Replacement size must match the clean plate')
  return complete(req,plate.rgb)
}

// Recreate the sanitized repair from just the new static paint. Re-cut
// the moving inks from the original. No provider file is needed to replay.
export function verifyInput(row,candidate,fit) {
  if(fit?.type!=='lift') return verifyMotion(row,candidate,fit)
  const {intent,operations,protect,checks,mode}=candidate.details
  if(mode!=='structure'||!fit.selection||operations.some(op=>op.op!=='addLayer'))
    throw Error('Invalid lift operations')
  const req=request(row,fit.selection,intent,protect,checks)
  const layers=operations.map(op=>op.layer).filter(layer=>layer.kind==='mask')
  const background={...row.source,layers:[...row.source.layers,...layers]}
  const result=complete(req,raw(background))
  if(!same(fit,result.fit)||!same(operations,result.operations))
    throw Error('Lift receipt does not match the exposed region and original paint')
  return fit
}
