import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {inflateSync} from 'node:zlib'
import sharp from 'sharp'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {open,project,resolve,restore,demo,unpack,lightAt,swatch} from './light.mjs'
import {surface,compress,png,pq} from './output.mjs'

const read=path=>readFileSync(new URL('../../experiments/living/'+path,import.meta.url))
const wasm=read('lifeblood/life.wasm')
const packs=await Promise.all(['north-mole','reed-light'].map(async name=>{
  const data=await unpack(new Blob([read('lifeblood/programs/'+name+'.qfp.gz')]))
  const pack=await open(wasm,data)
  const names=JSON.parse(read('collection.living')).entries.find(x=>x.scene.id===name).scene.layers.map(x=>x.id)
  return {pack,data,p:demo(pack,names)}
}))
const {pack,data,p}=packs[0]
const rgb=(owners,table)=>Buffer.from(Array.from(owners,i=>[...table[i].bytes,255]).flat())

test('original, held geometry and baked lights agree with Blood at seams and distant samples',async()=>{
  for (const {pack,data,p} of packs) {
    assert.deepEqual(pack.bake(resolve(pack,project(pack))),data)
    const table=resolve(pack,p)
    const baked=await openProgram(wasm,pack.bake(table))
    const source=await openProgram(wasm,data)
    for (const t of [0,1,191,192,719,720,0xffffffffffffffffn]) {
      const owners=pack.owners(t)
      assert.deepEqual(rgb(owners,table),Buffer.from(baked.draw(t)))
      assert.deepEqual(source.events(t),baked.events(t))
    }
  }
})

test('rejected inputs never silently rebind ink, clock, profile or program',async()=>{
  await assert.rejects(open(wasm,data.slice(0,-4)),/damaged/)
  for (const corrupt of [
    q=>q.digest=packs[1].pack.digest,q=>q.profile='new',q=>q.inks.reverse(),
    q=>q.inks[0].cycle='clock-2',q=>q.inks[0].weather='hail',q=>q.inks[0].base=[0,null,0],
    q=>q.curves[0].rain.push([300,[1,1,1]]),q=>q.strength=1.1,q=>q.sample='18446744073709551616',
    q=>q.inks[0].gains=[],q=>q.inks[0].offset=-1
  ]) {
    const q=structuredClone(p)
    corrupt(q)
    const result=restore(pack,JSON.stringify(q))
    assert.ok(result.warning)
    assert.deepEqual(result.project,project(pack))
  }
  assert.ok(restore(pack,'{').warning)
  assert.deepEqual(restore(pack,JSON.stringify(p)).project,p)
})

test('daylight wraps and mixes in linear light before a held chromatic cycle',()=>{
  const q=project(pack)
  q.curves[0].clear=[[360,[0,0,0]],[1080,[1,1,1]]]
  q.minute=0
  q.inks[1].base=[1,1,1]
  assert.deepEqual(resolve(pack,q)[1].bytes,[188,188,188])
  const keys=q.curves[0].clear
  assert.ok(lightAt(keys,[1439,1440])[0]>.5)
  assert.ok(lightAt(keys,[1,1440])[0]<.5)
  assert.equal(lightAt(keys,[0,1],360)[0],1)
  q.inks[1].gains=[1,[.25,.5,2]]
  q.shimmer=2047
  assert.equal(resolve(pack,q)[1].slot,0)
  q.shimmer=2048
  assert.deepEqual(resolve(pack,q)[1].linear,[.125,.25,1])
  q.shimmer=4095
  assert.equal(resolve(pack,q)[1].slot,1)
  q.shimmer=0
  assert.equal(resolve(pack,q)[1].slot,0)
})

test('equal pigments split, fixed weather overrides live mix and a pin preserves the master',()=>{
  const q=project(pack)
  const a=q.inks[11],b=q.inks[12]
  assert.deepEqual(a.base,b.base)
  q.weather='rain'
  q.strength=0
  a.weather='rain'
  a.wet=.5
  assert.notDeepEqual(...resolve(pack,q).slice(11,13))
  q.strength=1
  b.wet=.5
  assert.deepEqual(...resolve(pack,q).slice(11,13))
  a.pin=true
  a.emission=12
  q.exposure=-4
  assert.deepEqual(resolve(pack,q)[11].bytes,pack.original[11])
  b.gains=[1,2,3,4]
  b.cycle='clock-1'
  q.sample='18446744073709551615'
  assert.equal(resolve(pack,q)[12].slot,Math.floor(Number((18446744073709551615n+36n)%192n)/48))
})

test('P3, PQ and byte PNGs preserve sample depth, primaries and actual raster',async t=>{
  const q=project(pack)
  q.inks[1].base=[1,0,0]
  q.inks[2].base=[.0001,.0002,.0003]
  q.inks[3].base=[2,2,2]
  const table=resolve(pack,q)
  assert.equal(swatch(table[1].linear),'#ff0000')
  assert.ok(table[1].sdr[1]<0)
  assert.ok(Math.abs(pq(1)-.58069)<.00001)
  for (const [mode,code] of [['srgb',[1,13,0,1]],['p3',[12,13,0,1]],['hdr',[9,16,0,1]]]) {
    const bytes=Buffer.from(await (await png({width:3,height:1},[1,2,3],table,mode)).arrayBuffer())
    const file=sharp(bytes)
    const meta=await file.metadata()
    assert.equal(meta.bitsPerSample,mode==='srgb'?8:16)
    assert.equal(meta.width,3)
    await file.raw().toBuffer()
    assert.deepEqual([...bytes.subarray(41,45)],code)
    const i=bytes.indexOf('IDAT')
    const row=inflateSync(bytes.subarray(i+4,i+4+bytes.readUInt32BE(i-4)))
    t.diagnostic(mode+' '+row.toString('hex'))
    if (mode==='srgb') assert.deepEqual([...row],[0,255,0,0,0,1,1,255,255,255])
    if (mode==='p3') assert.deepEqual([1,3,5,7,9,11].map(i=>row.readUInt16BE(i)),[65535,0,0,85,169,254])
    if (mode==='hdr') assert.equal(row.readUInt16BE(13),Math.round(65535*pq(2)))
  }
})

test('failed P3 negotiation explicitly uses SDR',()=>{
  const out=surface('p3',()=>({getContext:()=>({getContextAttributes:()=>({colorSpace:'srgb'})})}))
  assert.equal(out.mode,'srgb')
  assert.match(out.label,/fallback/)
})

test('native player reads baked SDR spans unchanged',{skip:!process.env.PLAYER},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'light-'))
  t.after(()=>rmSync(dir,{recursive:true}))
  const table=resolve(pack,p)
  writeFileSync(join(dir,'demo.qfp.gz'),new Uint8Array(await compress(pack.bake(table))))
  const frames=execFileSync(process.env.PLAYER,['--crop-stream','demo','48'],
    {env:{...process.env,PP_PACK_DIR:dir}})
  assert.deepEqual(frames,Buffer.concat(Array.from({length:48},(_,i)=>rgb(pack.owners(i),table))))
})

test('night glints stay cooler and dimmer than the disc, with depth-selective fog',()=>{
  const night=resolve(pack,{...p,minute:0})
  assert.ok(night[15].linear[2]>night[15].linear[0])
  assert.ok(night[15].linear.every((v,i)=>v<night[11].linear[i]))
  const q=project(pack)
  q.weather='fog'
  q.inks[11].haze=.8
  q.strength=0
  const clear=resolve(pack,q)
  assert.deepEqual(clear[11],clear[12])
  q.strength=1
  const fog=resolve(pack,q)
  assert.notDeepEqual(fog[11],fog[12])
  q.inks[11].pin=true
  assert.deepEqual(resolve(pack,q)[11].bytes,pack.original[11])
})

test('older lighting profiles preserve their existing grade and can acquire snow keys',()=>{
  const legacy=structuredClone(p)
  for(const c of legacy.curves){delete c.cloud;delete c.snow}
  const {project:q,warning}=restore(pack,JSON.stringify(legacy))
  assert.equal(warning,'')
  assert.deepEqual(resolve(pack,q),resolve(pack,p))
  q.curves[0].snow[0][1][0]=7
  assert.notEqual(q.curves[0].cloud[0][1][0],7)
  const updated=project(pack)
  updated.weather='snow'
  const snow=resolve(pack,updated)
  updated.weather='cloud'
  assert.notDeepEqual(resolve(pack,updated),snow)
})
