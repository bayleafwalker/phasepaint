import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gzipSync,gunzipSync,crc32} from 'node:zlib'
import {openProgram} from '../program.mjs'
import {crc,openMedia,packMedia,spatialMedia,readDirectory,directoryBytes} from './index.mjs'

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

test('Saved requests bind the original private snapshot even if the caller reuses its buffer',async()=>{
  const {openEdition}=await import('../request.mjs')
  const {crc32}=await import('node:zlib')
  for(const payload of [mole,gunzipSync(mole)]){
    const wire=await packMedia(payload,names)
    const padded=Buffer.concat([Buffer.of(1),wire,Buffer.of(2)])
    const pending=openEdition(padded.subarray(1,-1),{life:file(fixture+'life.wasm')})
    padded.fill(0)
    const scene=await pending
    const saved=scene.save({sample:288n})
    assert.equal(new DataView(saved.buffer).getUint32(4,true),crc32(wire))
    const r=await scene.createRenderer()
    const frame=r.draw(scene.restore(saved))
    assert.ok(frame.length===96*48*4)
    r.close()
    scene.close()
  }
})

test('Reused panoramic geometry retains host budgets and validates package identity',async()=>{
  const {openEdition}=await import('../request.mjs')
  const raw=Buffer.from('PN01'+JSON.stringify(['a',8,8,1,[],[[1,1,0,0,255,-1,0]],
    [[-1,0,[0,0],[[0,2,0,0,7,0,7,7]]]],null,[]]))
  const wire=await packMedia(gzipSync(raw))
  for(const limits of [{maxSourceWrites:64},{maxEdges:20},{maxPixels:63}]){
    const scene=await openEdition(wire,{limits})
    const r=await scene.createRenderer()
    assert.throws(()=>r.draw({}),RangeError)
    r.close()
    scene.close()
  }
  const bad=Buffer.from(wire)
  const [meta]=readDirectory(wire.slice(0,48),wire.length)
  bad[bad.indexOf('"a"',meta.offset)+1]=98
  const {crc32}=await import('node:zlib')
  bad.writeUInt32LE(crc32(bad.subarray(meta.offset,meta.offset+meta.length)),28)
  await assert.rejects(openEdition(bad),/Conflicting panorama/)
})

test('raw layered framing snapshots a subarray before the caller reuses its buffer',async()=>{
  const raw=gunzipSync(mole)
  const backing=new Uint8Array(raw.length+19)
  const input=backing.subarray(7,7+raw.length)
  input.set(raw)
  const pending=packMedia(input,names)
  backing.fill(0)
  const restored=await openMedia(await pending)
  assert.deepEqual(restored.bytes,bytes(raw))
  assert.deepEqual(restored.clocks,names.clocks)
  await assert.rejects(packMedia(raw.subarray(0,31),names),/Truncated/)
  await assert.rejects(packMedia(raw,{...names,clocks:['turn']}),/bindings/)
})

test('bulk and small CRC paths agree with zlib across offsets and tails',()=>{
  let seed=519
  const data=Uint8Array.from({length:1048592},()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed>>>24
  })
  for(let offset=0;offset<8;offset++){
    for(const size of [0,1,7,8,1023,1024,16384,1048576]){
      for(let tail=0;tail<8;tail++){
        const part=data.subarray(offset,offset+size+tail)
        assert.equal(crc(part),crc32(part))
      }
    }
  }
})

test('PP01 request identity matches the complete wire across DATA lengths and alignments',async()=>{
  const {prepareMedia}=await import('./index.mjs')
  for(const n of [4092,4096,4100,8192,65532,65536,65540,1048588,4430000]){
    const data=new Uint8Array(n)
    data.set(gunzipSync(mole).subarray(0,32))
    for(let i=32;i<n;i++)data[i]=i*79+(i>>>7)
    for(const title of ['M','Mole','Ääni']){
      const wire=await packMedia(data,{...names,title})
      const identity={}
      await prepareMedia(wire,{},undefined,identity)
      assert.deepEqual(identity,{id:crc32(wire),size:wire.length})
      await assert.rejects(prepareMedia(mut(wire,wire.length-1),{},undefined,{}),/checksum/)
    }
  }
})

test('PP01 cooperative verification keeps one private snapshot through yields',async()=>{
  const {prepareMedia}=await import('./index.mjs')
  const {pattern}=await import('../layer-fixture.mjs')
  const raw=pattern(2),wire=await packMedia(raw,names)
  const verify=(source,step,identity={})=>prepareMedia(source,{},null,identity,null,null,step)
  const source=wire.slice(),id={}
  let calls=0
  const opened=await verify(source,async()=>{calls++;source.fill(0)},id)
  assert.equal(calls,Math.floor(raw.length/1048576))
  assert.deepEqual(opened.media.bytes,raw)
  assert.equal(id.id,crc32(wire))
  assert.equal(id.size,wire.length)
  const failed={}
  await assert.rejects(verify(wire,()=>{throw Error('interrupted')},failed),/interrupted/)
  assert.deepEqual(failed,{})
  for(const i of [wire.length-raw.length,wire.length-raw.length+1048576,wire.length-1]){
    await assert.rejects(verify(mut(wire,i),async()=>{},failed),/checksum mismatch/)
    assert.deepEqual(failed,{})
  }
  await verify(await packMedia(mole,names),()=>assert.fail('small package yielded'))
})
