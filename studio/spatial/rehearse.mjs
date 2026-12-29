// Cost a camera export against its baked native frames with a local
// response fixture. No HTTP, disk cache, wall-clock scheduling or sleeps.
import assert from 'node:assert/strict'
import {readFileSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {openPages} from '../../blood-native/transport/pages.mjs'
import {phaseRecords} from '../../experiments/living/performance.mjs'
import {stream} from '../../experiments/living/native-stream.mjs'
import {cameraDelivery} from './glide.mjs'
import {readShot,shotAt} from './shots.mjs'

const [directory,folder,limit,shot]=process.argv.slice(2)
if(!process.env.PLAYER||!limit)throw Error('Set PLAYER. Run node rehearse.mjs CAMERA PAGES CACHE_BYTES [SHOT.json]')
const root=resolve(directory)
function read(path,max){
  if(statSync(path).size>max)throw Error('Oversized camera input')
  return readFileSync(path)
}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const spec=JSON.parse(read(join(root,'camera.json'),1<<20))
const n=spec.cameras.length,f=spec.frames
const pack=read(join(root,'demo.qfp.gz'),34<<20)
assert.equal(hash(pack),spec.pack,'Damaged pack')
const raw=gunzipSync(pack,{maxOutputLength:32<<20})
const manifest=read(join(folder,'pages.json'),65536)
const layout=JSON.parse(manifest)
assert.equal(layout.raw.sha256,hash(raw),'Wrong page set')
assert.equal(raw.readUInt32LE(4),spec.width)
assert.equal(raw.readUInt32LE(8),spec.height)
assert(n>=3&&Number.isInteger(f)&&f>=1&&n*f<=4096&&spec.rgb.length===n*f)
const wasm=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const id=({slot,t})=>t*n+slot
const poses=Array.from({length:n*f},(_,i)=>({slot:i%n,t:Math.floor(i/n)}))
const input=phaseRecords({clocks:[0,1],frames:poses.map(p=>[0,id(p),n*f,p.slot,n])})
const native=[]
await stream(root,poses.length,4*spec.width*spec.height,(rgba,i)=>{
  const rgb=Buffer.alloc(3*spec.width*spec.height)
  for(let j=0,k=0;j<rgba.length;j+=4){
    rgb[k++]=rgba[j];rgb[k++]=rgba[j+1];rgb[k++]=rgba[j+2]
    assert.equal(rgba[j+3],255)
  }
  assert.equal(hash(rgb),spec.rgb[i],'Native differs from painted reference')
  native.push(hash(rgba))
},'--phase-stream',input)

globalThis.location=new URL('https://camera.invalid/')
let stall=false,damage=false,partial=0,traffic=[]
globalThis.fetch=async (url,{signal})=>{
  const file=url.pathname.slice(1)
  assert.match(file,/^(pages\.json|[0-9]{1,3}\.gz)$/)
  const data=read(join(folder,file),34<<20)
  if(damage)data[0]^=1
  if(stall){
    const chunk=data.subarray(0,Math.floor(data.length/2))
    return new Response(new ReadableStream({
      start(c){
        c.enqueue(chunk)
        partial+=chunk.length
        signal.addEventListener('abort',()=>c.error(signal.reason),{once:true})
      }
    }))
  }
  traffic.push(data.length)
  return new Response(data)
}
const reader=()=>openPages(wasm,'/pages.json',hash(manifest),{cacheBytes:Number(limit)})
const open=async()=>cameraDelivery(await reader(),spec)
async function display(view,pose){
  const pixels=await view.seek(pose)
  assert.equal(hash(pixels),native[id(pose)],'Mismatch at '+id(pose))
  assert(view.stats.resident<=Number(limit))
}
const check=await open()
for(const pose of poses)await display(check,pose)
let route=[]
if(shot){
  const {line,at}=await readShot(read(shot,128<<10).toString('utf8'),spec)
  // Follow the saved direction, then scrub backwards through the same poses.
  for(let i=0;i<120;i++)route.push(shotAt(line,BigInt(at)+BigInt(Math.floor(1000*i/spec.hz)),spec))
  route.push(...route.slice(0,-1).reverse())
}else{
  for(const slot of [0,n-1,Math.floor(n/3),Math.floor(2*n/3),0,n-1,Math.floor(n/2),n-2,1,n-1,0]){
    const start=route.at(-1)?.slot??-1,direction=Math.sign(slot-start)
    for(let i=start;i!==slot;)route.push({slot:i+=direction,t:Math.floor(route.length/4)%f})
  }
}
async function tour(ahead){
  const view=await open()
  let wait=0,used=0,miss=0,peak=0
  for(const [i,p] of route.entries()){
    traffic=[]
    await display(view,p)
    // A cold seek requests at most two pages concurrently, one per clock.
    if(traffic.length)wait+=20+1000*Math.max(...traffic)/1048576
    peak=Math.max(peak,view.stats.resident)
    if(!ahead||!i||!route[i+1])continue
    const direction=Math.sign(p.slot-route[i-1].slot)
    const prediction=shot?route[i+1]:{slot:p.slot+direction,t:(p.t+(i%4===3?1:0))%f}
    if(prediction.slot<0||prediction.slot>=n)continue
    const before=view.stats.bytes
    await view.anticipate(prediction)
    const bytes=view.stats.bytes-before
    if(id(prediction)===id(route[i+1]))used+=bytes
    else miss+=bytes
    peak=Math.max(peak,view.stats.resident)
  }
  return {...view.stats,peak,immediatePredictionBytes:used,otherPredictionBytes:miss,modelWaitMs:Math.round(wait)}
}
const baseline=await tour(false),predicted=await tour(true)
const cold=await reader()
const view=cameraDelivery(cold,spec)
await display(view,poses[0])
const far=poses.findLast(p=>cold.requiredBytes({phases:[[[id(p),n*f],[p.slot,n]]]})>cold.residentBytes)
const stress={}
// With one giant page there is no cold request to cancel.
if(far){
  const before=view.stats.bytes
  stall=true
  const abandoned=view.anticipate(far)
  await new Promise(resolve=>setImmediate(resolve))
  if(partial){
    stall=false
    await display(view,poses[0])
    assert.equal(await abandoned,false)
    assert.equal(view.stats.bytes-before,partial)
    stress.abandonedPredictionBytes=partial
  }else assert.equal(await abandoned,false)
  stall=true
  const old=view.seek(far)
  await new Promise(resolve=>setImmediate(resolve))
  stall=false
  await display(view,poses[0])
  assert.equal(await old,null)
  assert.equal(view.stats.bytes-before,partial)
  stress.abandonedTotalBytes=partial
  damage=true
  await assert.rejects(view.seek(far),/Invalid download/)
  damage=false
  await display(view,poses[0])
  await display(view,far)
  stress.recovered=true
}
console.log(JSON.stringify({nativeViews:poses.length,cacheBytes:Number(limit),baseline,predicted,stress},null,2))
