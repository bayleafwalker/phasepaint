import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {openProgram} from '../program.mjs'
import {openMedia,packMedia,spatialMedia,readDirectory,directoryBytes} from './index.mjs'

const file=path=>readFileSync(new URL('../../'+path,import.meta.url))
const fixture='experiments/living/lifeblood/'
const mole=file(fixture+'programs/north-mole.qfp.gz')
const names={title:'North Mole',clocks:['turn','swell']}
const bytes=buffer=>new Uint8Array(buffer)
const mut=(src,i)=>{const copy=bytes(src);copy[i]^=1;return copy}

test('Two files called north-mole.qfp.gz route by content',async()=>{
  const layers=await openMedia(mole)
  assert.deepEqual([layers.profile,layers.format,layers.width,layers.height,layers.hz,layers.clockCount],
    ['layers','LFB1',96,48,144,2])
  assert.deepEqual(layers.bytes,bytes(gunzipSync(mole)))
  assert.deepEqual(layers.clocks,['clock-0','clock-1'])
  const qfp=await openMedia(file(fixture+'packs/north-mole.qfp.gz'))
  assert.equal(qfp.hz,144)
  assert.deepEqual([qfp.profile,qfp.format,qfp.width,qfp.height,qfp.tracks],['indexed','QFP1',1720,720,9])
})

test('QFP2 block limits apply to logical words as well as downloaded bytes',async()=>{
  const image=file('blood-native/packs/demo.qfp.gz')
  const compact=await openMedia(image)
  assert.equal(compact.format,'QFP2')
  assert.equal(compact.tracks,3)
  await assert.rejects(openMedia(image,{maxDecodedBytes:compact.bytes.length}),/expansion/)
  await assert.rejects(openMedia(compact.bytes.subarray(0,-1)),/Truncated/)
  const long=await openMedia(file('experiments/longform/demo.qfp.gz'))
  assert.equal(long.tracks,7)
})

test('LFD1 forwards compressed spans to the shipped Blood decoder',async()=>{
  const data=Buffer.alloc(60)
  const words=[0x3144464c,1,1,1,0,1,0,0xff000000,0xff332211,64,1,13,15,0,0x01010000]
  words.forEach((v,i)=>data.writeUInt32LE(v,4*i))
  const opened=await openMedia(await packMedia(gzipSync(data)))
  assert.equal(opened.format,'LFD1')
  const p=await openProgram(file(fixture+'life.wasm'),opened.bytes)
  assert.deepEqual([...p.draw(0)],[17,34,51,255])
})

test('Spatial descriptors select host code by known numeric ID only',async()=>{
  for(const [id,w,h,hz] of [['mail',68800,28800,240],['field',3440000,1440000,12]]){
    const raw=spatialMedia(id)
    const m=await openMedia(await packMedia(raw))
    assert.deepEqual([m.profile,m.renderer,m.width,m.height,m.hz],['spatial',id,w,h,hz])
    await assert.rejects(openMedia(raw,{maxWidth:w-1}),/World/)
    await assert.rejects(openMedia(mut(raw,7)),/renderer/)
  }
  assert.throws(()=>spatialMedia('https://example.test/evil.frag'),/renderer/)
})

test('Named bindings survive insertion in a larger byte view and subsequent edits',async()=>{
  const wire=await packMedia(mole,names)
  assert.deepEqual(wire.slice(-mole.length),bytes(mole))
  const host=Buffer.concat([Buffer.of(1),wire,Buffer.of(2)])
  const pending=openMedia(host.subarray(1,-1))
  host.fill(0)
  const m=await pending
  assert.equal(m.packaged,true)
  assert.equal(m.title,names.title)
  assert.deepEqual(m.clocks,names.clocks)
  assert.deepEqual(m.bytes,bytes(gunzipSync(mole)))
  assert.throws(()=>m.clocks.reverse(),TypeError)
  await assert.rejects(packMedia(wire),/Nested/)
  await assert.rejects(packMedia(mole,{clocks:['turn','turn']}),/bindings/)
  await assert.rejects(packMedia(mole,{clocks:['turn']}),/bindings/)
  await assert.rejects(packMedia(mole,{title:null}),/title/)
  await assert.rejects(packMedia(mole,{script:'x'}),/metadata/)
  await assert.rejects(packMedia(mole,{clocks:['turn','*']}),/name/)
})

test('Corrupt index and sections fail before dispatch',async()=>{
  const wire=await packMedia(mole,names)
  for(const at of [0,3,4,8,12,16,20,24,28,32,36,40,44,48,wire.length-1]){
    await assert.rejects(openMedia(mut(wire,at)),undefined,String(at))
  }
  for(const cut of [0,1,4,47,wire.length-1])await assert.rejects(openMedia(wire.slice(0,cut)))
  await assert.rejects(openMedia(gzipSync(wire)),/Unknown/)
})

test('Wire, decoded size, malformed gzip and forged trailer checks',async()=>{
  await assert.rejects(openMedia(mole,{maxBytes:mole.length-1}),/length/)
  await assert.rejects(openMedia(mole,{maxDecodedBytes:6259}),/decoded size/)
  await assert.rejects(openMedia(mole,{maxHeight:0}),/limit/)
  await assert.rejects(openMedia(mole,{typo:100}),/limit/)
  await assert.rejects(openMedia(mole.subarray(0,-1)))
  await assert.rejects(openMedia(mut(mole,mole.length-8)))
  await assert.rejects(openMedia(Buffer.concat([mole,mole])))
  const forged=gzipSync(new Uint8Array(100000))
  forged.writeUInt32LE(32,forged.length-4)
  await assert.rejects(openMedia(forged,{maxDecodedBytes:32}))
})

test('An isolated directory validates both ranges against the host length',async()=>{
  const wire=await packMedia(mole,names)
  const prefix=wire.slice(0,directoryBytes)
  const [meta,data]=readDirectory(prefix,wire.length)
  assert.equal(meta.offset,directoryBytes)
  assert.equal(meta.offset+meta.length,data.offset)
  assert.equal(data.offset+data.length,wire.length)
  assert.equal(data.length,mole.length)
  assert.deepEqual(JSON.parse(new TextDecoder().decode(wire.slice(meta.offset,data.offset))),names)
  assert.throws(()=>readDirectory(prefix,wire.length-1),/header/)
  assert.throws(()=>readDirectory(mut(prefix,36),wire.length),/directory/)
})

test('LF01 rate follows structural offsets through a packed terminal directory',async()=>{
  const data=gunzipSync(file(fixture+'packs/north-mole.qfp.gz'))
  const marker=data.lastIndexOf('LF01')
  const header=Buffer.alloc(16)
  header.write('QFP2')
  header.writeUInt32LE(2,4)
  header.writeUInt32LE(marker/4,12)
  const tail=Buffer.alloc(8)
  tail.writeUInt32LE((data.length-marker)/4,4)
  const wire=Buffer.concat([header,data.subarray(0,marker),tail,data.subarray(marker)])
  assert.equal((await openMedia(wire)).hz,144)
  wire.writeUInt32LE(0,marker+28)
  await assert.rejects(openMedia(wire),/LF01 rate/)
})
