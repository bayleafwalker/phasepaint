// Supplied PNGs stay outside the project. The accepted sources are ordinary
// Living paint. A motion receipt can be rechecked from those sources alone.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual as same} from 'node:util'
import {digest} from './store.mjs'
import {living} from './composition.mjs'
import {batchReaders,render} from './painting.mjs'
import {checkTurns} from './grid-renderer.mjs'
import {importPlate,readPlate} from './plates/import.mjs'
import {fitTranslation} from './fitting/translation.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const pin=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)
const range=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max

export async function plateSource({brief,plate}) {
  const {source,report}=await importPlate(plate)
  const note={plate:{brief,inputDigest:sha(Buffer.from(plate.png,'base64')),sourceDigest:digest(source),
    inputSize:report.originalSize,inputBytes:report.inputBytes,colors:plate.colors,size:plate.size}}
  return {source,note,report,image:await render(source,{})}
}

// The output can be checked locally. A digest of the original file is for
// matching a separately held input, not a certificate of its origin.
export function checkPlate(record,source) {
  const {brief,inputDigest,sourceDigest,inputSize,inputBytes,colors,size}=record??{}
  const pair=a=>Array.isArray(a)&&a.length===2&&a.every(n=>range(n,1,4096))
  const invalid=()=>{throw Error('Invalid Studio bundle: plate receipt')}
  if(!record || Object.keys(record).some(k=>!['brief','inputDigest','sourceDigest','inputSize','inputBytes','colors','size'].includes(k)) ||
     typeof brief!=='string'||!brief.trim()||brief.length>1024||!pin(inputDigest)||sourceDigest!==digest(source) ||
     !range(inputBytes,1,4*1024*1024)||!pair(inputSize)||inputSize[0]*inputSize[1]>4_194_304 ||
     (size!==undefined&&!pair(size))||(colors!==undefined&&!range(colors,2,64))) invalid()
  const [w,h]=inputSize
  const ratio=size?Math.min(1,size[0]/w,size[1]/h):1
  const {width,height,layers}=source
  if(source.version!==2||width!==Math.max(1,Math.round(w*ratio))||height!==Math.max(1,Math.round(h*ratio))||
     width*height>262144||!range(layers?.length,1,colors??64)||source.events?.length!==0||
     layers[0].kind!=='plate'||!same(layers[0].rect,[0,0,width,height])||
     layers.some(l=>!['plate','mask'].includes(l.kind)||l.id!=='plate-'+l.color.slice(1))) invalid()
}

export function rgb8(reader,phases) {
  const rgba=reader.composite(phases)
  const bytes=Buffer.alloc(rgba.length/4*3)
  for(let i=0,j=0;i<rgba.length;i+=4) {
    if(rgba[i+3]!==255) throw Error('A clean plate must cover every pixel at each observation')
    bytes[j++]=rgba[i]
    bytes[j++]=rgba[i+1]
    bytes[j++]=rgba[i+2]
  }
  return bytes
}

function samplePlan(scene,id,slots,observations) {
  const {width,height}=scene
  if(typeof id!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(id)||scene.layers.some(l=>l.id===id))
    throw Error('Expected a new layer ID for the moving stencil')
  if(!range(slots,2,384)) throw Error('Expected 2–384 pose slots')
  if(!Array.isArray(observations)||!range(observations.length,1,768)||width*height*observations.length>16_000_000)
    throw Error('Expected 1–768 samples within 16 million pixels')
  for(const sample of observations) checkTurns(scene,sample?.phases)
  return {width,height,id,slots,clocks:scene.clocks.map(c=>c.id),baseLayers:scene.layers.length}
}

const receipt=(baseDigest,observations,selection)=>({
  type:'translation',baseDigest,...(selection!==undefined&&{selection}),
  observations:observations.map(({phases,rgb})=>({phases,rgbDigest:sha(rgb)}))
})

export async function observeMotion(row,{id,slots,selection,observations}) {
  if(row.kind!=='painting') throw Error('Motion fitting requires a painting')
  const scene=living(row.source)
  const plan=samplePlan(scene,id,slots,observations)
  if(observations.reduce((n,o)=>n+Buffer.byteLength(o.png,'base64'),0)>4*1024*1024)
    throw Error('Motion observations exceed 4 MiB total')
  const [reader]=batchReaders([scene],observations.length)
  const samples=[]
  for(const {phases,png} of observations) {
    const {width,height,rgb}=await readPlate(png)
    if(width!==plan.width||height!==plan.height) throw Error('Observation size must match the clean plate')
    samples.push({phases,rgb,background:rgb8(reader,phases)})
  }
  const result=fitTranslation({...plan,observations:samples,selection})
  if(result.status==='fit') result.fit=receipt(row.digest,samples,selection)
  return result
}

// Recreate the samples and repeat identification. Even an edited receipt
// containing real frames must still distinguish the recorded driver.
export function verifyMotion(row,candidate,fit) {
  const invalid=()=>{throw Error('Motion receipt does not identify this exact proposal')}
  const {operations,mode}=candidate.details
  const {observations,selection}=fit??{}
  if(row.kind!=='painting'||mode!=='structure'||operations.some(op=>op.op!=='addLayer'||op.layer?.kind!=='pose')||
     fit?.baseDigest!==row.digest) invalid()
  const scene=living(row.source),layer=operations[0].layer
  const plan=samplePlan(scene,layer.id,layer.path.length,observations)
  const [base,next]=batchReaders([scene,living(candidate.source)],observations.length)
  const samples=observations.map(({phases})=>({phases,rgb:rgb8(next,phases),background:rgb8(base,phases)}))
  if(!same(fit,receipt(row.digest,samples,selection))) invalid()
  const result=fitTranslation({...plan,observations:samples,selection})
  if(result.status!=='fit'||!same(result.operations,operations)) invalid()
  return fit
}
