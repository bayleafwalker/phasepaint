import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {openEdition} from '../request.mjs'
import {packMedia} from '../media/index.mjs'

const dir=process.argv[2],file=dir+'/demo.qfp.gz',pr=dir+'/q.pr'
const indexed=readFileSync('../../web/runtime.wasm')
const area=1720*720,max=2n**64n-1n
const words=(...values)=>Buffer.from(Uint32Array.from(values).buffer)
const header=words(0x31504651,1720,720,384,0,1)
const plate=Buffer.alloc(area*4,words(0xff332211))
const cmds=Buffer.alloc(384*4)
const sprite=words(2,1,0xffff0000,0xff00ff00)
// Clip a sprite across the left edge, then remove it on sample 1.
const raw=Buffer.concat([header,plate,sprite,words(1,0,-1,0,255),cmds.subarray(4)])
// A reference covers all but 385 plate words and a transposed block
// holds the sprite command. Nonzero rotation exercises the tail wrap.
const compressed=Buffer.concat([words(0x32504651,5,0,6),header,
  words(0,area-385),plate.subarray(385*4),words(6,385,6,137),
  words(0,5),sprite,words(1),words(4,4),words(0,-1,0,255)])
const packed=Buffer.concat([compressed,words(0,383),cmds.subarray(4)])
packed.writeUInt32LE(6,4)
function run(command,args){
  const n=spawnSync(command,args,{maxBuffer:6*1024*1024,env:{...process.env,PP_PACK_DIR:dir}})
  assert.equal(n.status,0,n.stderr?.toString())
  return n.stdout
}
let comparisons=0,desktop=0,invalid=0
for(const [id,bytes,hz] of [
  ['sprite',raw,12],['reference',packed,12],
  ['demo',gunzipSync(readFileSync('../../blood-native/packs/demo.qfp.gz')),12],
  ['light',gunzipSync(readFileSync('../../experiments/longform/demo.qfp.gz')),12],
  ['mole',gunzipSync(readFileSync('../../experiments/living/lifeblood/packs/north-mole.qfp.gz')),144]
]){
  const gzip=gzipSync(bytes),wire=await packMedia(gzip)
  const scene=await openEdition(wire,{indexed})
  const {cost}=scene.info
  assert.equal(scene.info.hz,hz)
  await assert.rejects(openEdition(wire,{indexed,limits:{maxSourceWrites:cost.maxSourceWrites-1}}),/budget/)
  const a=await scene.createRenderer(),b=await scene.createRenderer()
  for(const sample of [0n,1n,383n,384n,1000000000n,max,0n]){
    const pixels=a.draw({sample})
    if(process.env.INJECT_INDEXED_PIXEL==='1')pixels[100]^=1
    if(id==='sprite'||id==='reference')
      assert.equal(Buffer.from(pixels).readUInt32LE(),sample%384n===0n?0xff00ff00:0xff332211)
    if(process.env.PLAYER&&sample<=9007199254740991n){
      writeFileSync(file,gzip)
      assert.ok(run(process.env.PLAYER,['--seek','demo',String(sample)]).equals(Buffer.from(pixels)),id)
      desktop++
    }
    writeFileSync(file,sample===1n?bytes:wire)
    assert.ok(run('out/mole',[file,String(sample)]).equals(Buffer.from(pixels)),id)
    const q={sample,viewport:{x:13,y:2,width:1663,height:715},outputWidth:137,outputHeight:55}
    const record=scene.save(q)
    writeFileSync(pr,record)
    writeFileSync(file,wire)
    const result=run('out/check-request',[file,pr])
    assert.deepEqual(result.subarray(0,48),Buffer.from(record))
    const target=new Uint8Array(137*55*4)
    assert.equal(b.draw(scene.restore(record),target),target)
    assert.ok(result.subarray(48).equals(target))
    assert.equal(a.nextChange({sample}),sample===max?null:sample+1n)
    comparisons+=2
  }
  a.close();b.close();scene.close()
}
const huge=Buffer.concat([header,plate,words(1720,720),plate,words(54),Buffer.alloc(54*16,words(0,0,0,255)),cmds.subarray(4)])
async function reject(bytes){
  await assert.rejects(openEdition(bytes,{indexed}))
  writeFileSync(file,bytes)
  const n=spawnSync('out/mole',[file,'0'])
  assert.equal(n.status,1,n.stderr?.toString())
  invalid++
}
await reject(huge)
await reject(raw.subarray(0,-4))
await reject(Buffer.concat([packed,words(0)]))
for(const [i,v] of [[4,2049],[8,7],[12,0],[12,8388609],[packed.length-383*4-4,382]]){
  const bad=Buffer.from(packed)
  bad.writeUInt32LE(v,i)
  await reject(bad)
}
for(const [i,v] of [[6+area,0],[6+area+4,2049],[6+area+5,1],[6+area+8,256]]){
  const bad=Buffer.from(raw)
  bad.writeUInt32LE(v,i*4)
  await reject(bad)
}
for(const gap of [0,0xffffffff])
  await reject(Buffer.concat([words(0x32504651,2,0,raw.length/4-2),raw.subarray(0,-8),words(5,2,1,gap)]))
console.log({comparisons,desktop,invalid})
