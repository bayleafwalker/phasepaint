import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {gzipSync,crc32} from 'node:zlib'
import {openMedia,packMedia} from '../media/index.mjs'
import {painting} from '../panorama/painting.mjs'

const bin=process.env.PP_CHECK_DIR??'out'
const file=process.argv[2]+'/input'
const native=b=>{
  writeFileSync(file,b)
  const r=spawnSync(bin+'/check-media',[file],{encoding:'utf8'})
  assert.equal(r.signal,null,r.stderr)
  return r
}
let valid=0,invalid=0
async function compare(b){
  const scene=await openMedia(b)
  const r=native(b)
  assert.equal(r.status,0,r.stderr)
  const start=scene.packaged?Buffer.from(b).readUInt32LE(36):0
  assert.deepEqual(r.stdout.split('\n'),[
    [scene.format,scene.bytes.length,+scene.packaged,+(b[start]===31)].join(' '),
    scene.title,...scene.clocks,''])
  valid++
}
async function reject(b){
  await assert.rejects(openMedia(b))
  assert.ok([1,2,3].includes(native(b).status))
  invalid++
}
function change(b,offset){
  const out=Buffer.from(b)
  out[offset]^=1
  return out
}
function replaceMeta(b,fn){
  const out=Buffer.from(b)
  const end=out.readUInt32LE(36)
  const meta=Buffer.from(fn(out.toString('utf8',48,end)))
  assert.equal(meta.length,end-48)
  meta.copy(out,48)
  out.writeUInt32LE(crc32(meta),28)
  return out
}
for(const bytes of [readFileSync(bin+'/north-mole.lfb'),readFileSync(bin+'/north-mole.lfd'),painting()]){
  const gzip=gzipSync(bytes)
  const pn=bytes[0]===80
  const options=pn?{}:{title:'Möle 🌊 "霧"',clocks:['turn','swell']}
  const pkg=await packMedia(gzip,options)
  for(const b of [bytes,gzip,pkg,await packMedia(bytes,options)])await compare(b)
  for(const i of [4,8,12,16,20,24,28,32,36,40,44,48,pkg.length-1])await reject(change(pkg,i))
  for(const b of [gzipSync(pkg),gzip.subarray(0,-1),change(gzip,gzip.length-8),
      Buffer.concat([gzip,gzip]),Buffer.concat([pkg,Buffer.of(0)])])await reject(b)
  for(const size of [4,bytes.length-1,bytes.length+1,0xffffffff]){
    const bad=Buffer.from(gzip)
    bad.writeUInt32LE(size,bad.length-4)
    await reject(bad)
  }
  await reject(replaceMeta(pkg,s=>s.replace('title','other')))
  if(pn){
    await reject(replaceMeta(pkg,s=>s.replace('Bells','Walls')))
    await reject(replaceMeta(pkg,s=>s.replace('tide','wave')))
  }else await reject(replaceMeta(pkg,s=>s.replace('turn','Turn')))
}
const sample=await packMedia(readFileSync(bin+'/north-mole.lfb'),{title:'a'.repeat(64)})
const rewrite=json=>replaceMeta(sample,s=>json.padEnd(Buffer.byteLength(s)))
await compare(rewrite(String.raw`{"clocks":["a","b"],"title":"\ud83c\udf0a: \"ok\""}`))
for(const bad of ['{"title":"one","title":"two"}',String.raw`{"title":"\ud800"}`,
    '{"clocks":["same","same"]}','{"clocks":["one"]}','{"title":"bad",}'])await reject(rewrite(bad))
// Split real tokens across every possible internal byte boundary of the
// native panorama refill. The independent JS reader receives whole JSON.
const windowSize=16384
const title=String.raw`🌊\ud83c\udf0a`
const json=Buffer.from(`["${title}",68800,28800,24,[["tide",257]],[[16777215,0,-12,1,255,-1,0]],[],null,[]]`)
const pn=Buffer.from('PN01')
for(const token of ['🌊',String.raw`\ud83c\udf0a`,'68800','tide','16777215','-12','null']){
  const start=json.indexOf(token)
  assert.ok(start>=0)
  for(let i=1;i<Buffer.byteLength(token);i++){
    const padding=Buffer.alloc(4*windowSize-start-i,32)
    const b=Buffer.concat([pn,padding,json])
    await compare(gzipSync(b))
    const broken=Buffer.from(b)
    broken[4+4*windowSize]=0
    await reject(gzipSync(broken))
  }
}
for(const size of [54*1024-5,54*1024-4,54*1024-3,4*windowSize-1,4*windowSize,4*windowSize+1,3*1024*1024-4]){
  const body=Buffer.concat([pn,json,Buffer.alloc(size-json.length,32)])
  const valid=gzipSync(body)
  await compare(valid)
  await reject(change(valid,valid.length-8))
  body[body.length-1]=93
  await reject(gzipSync(body))
}
console.log({valid,invalid})
