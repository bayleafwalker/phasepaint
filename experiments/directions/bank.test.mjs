import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {addresses,decode,player,phaseAt,timeKeys,weatherFor,seam,width,height} from './bank.mjs'
import {bake} from './export-day.mjs'
const file=n=>readFile(new URL(n,import.meta.url))
const wasm=await file('bank.wasm'),day=gunzipSync(await file('orchard.day.gz'))
test('bank boundaries, wrapping, rational rate and seekable daily weather',()=>{
  assert.deepEqual(timeKeys(1440),[0,1,0])
  assert.deepEqual(timeKeys(-120),[11,0,2048])
  assert.deepEqual(timeKeys(720),[6,7,0])
  for(const length of [5,8,16])for(const ms of [0,1,100,356,4191,32000,900000]){
    const target=Math.round(ms/1000*4914/280/length*65536)&65535
    assert.equal(phaseAt(ms,4914,length),target)
  }
  assert.throws(()=>phaseAt(3,4914,0))
  assert.equal(weatherFor(10293),weatherFor(10293n))
  assert.equal(new Set(Array.from({length:36},(_,i)=>weatherFor(i))).size,3)
  assert(seam(Uint32Array.from({length:16},(_,i)=>i*9)).suspect)
  const data=decode(day)
  for(const v of ['clear','storm','flurry'])for(let k=0;k<12;k++){
    const ramp=data.palette(v,k)
    for(let i=190;i<256;i++)assert(!seam(ramp.subarray(i*16,i*16+16)).suspect)
  }
})
test('malformed paintings fail before scatter',async()=>{
  assert.throws(()=>decode(day.subarray(1)))
  const bad=Uint8Array.from(day);bad[9]=212;assert.throws(()=>decode(bad))
  assert.throws(()=>addresses(decode(day).ink,'rolling'))
  const e=(await WebAssembly.instantiate(wasm)).instance.exports
  e.__wasm_call_ctors()
  assert.equal(e.bank(1024,16,2048,16,3072,16,4096,1,4097),0)
})
test('two clocks, exact key interpolation, immutable ink and independent wave layouts',async()=>{
  const p=await player(wasm,day),data=decode(day)
  const a=p.draw(720,0).slice(),keys=p.keys.slice()
  const b=p.draw(720,300).slice()
  assert.notDeepEqual(a,b)
  const c=p.draw(720,300,'storm').slice()
  assert.notDeepEqual(b,c)
  assert.deepEqual(keys,p.keys)
  const mid=p.update(600,0)
  const morning=data.palette('clear',5),noon=data.palette('clear',6)
  for(let i=0;i<4096;i++)for(const shift of [0,8,16]){
    const channel=v=>v>>>shift&255
    assert.equal(channel(mid[i]),Math.round((channel(morning[i])+channel(noon[i]))/2))
  }
  for(const mode of ['round','weave']){
    p.draw(720,0,'clear',mode)
    assert(p.keys.some((v,i)=>v!==keys[i]))
    assert(!p.keys.some((v,i)=>data.ink[i]<190&&v!==keys[i]))
  }
  assert.deepEqual(a,p.draw(720,0))
})
test('portable loop equals live Blood scatter on native seeks',{skip:!process.env.PLAYER},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'phase-day-'))
  try{
    const pack=await bake(wasm,day)
    assert(pack.equals(await file('orchard.qfp.gz')))
    await writeFile(join(dir,'demo.qfp.gz'),pack)
    const p=await player(wasm,day)
    for(const t of [0,1,91,96,192,302,383,384,1000000000000]){
      const raw=execFileSync(process.env.PLAYER,['--seek','demo',String(t)],{env:{...process.env,PP_PACK_DIR:dir},maxBuffer:6000000})
      const ref=p.draw((t%384)*1440/384,(t%384)*32000/384,'clear','ordered','loop')
      for(let i=0;i<width*height*4;i++)if(raw.readUInt32LE(4*i)!==ref[(i%(width*2)>>1)+Math.floor(i/(width*4))*width])
        assert.fail('native mismatch at tick '+t+' pixel '+i)
    }
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('overcast lights reserved rows without changing positions or retaining a solar disc',async()=>{
  const p=await player(wasm,day)
  p.draw(720,0)
  const keys=p.keys.slice()
  const a=p.draw(720,0,'storm').slice()
  const b=p.draw(720,40,'storm')
  assert.deepEqual(p.keys,keys)
  let rain=0
  for(let i=0;i<keys.length;i++)if(keys[i]<190*16&&a[i]!==b[i]){
    assert((keys[i]&15)>0&&(keys[i]&15)<9)
    rain++
  }
  assert(rain>100)
  for(const sky of ['storm','flurry']){
    const c=p.draw(720,0,sky)
    const green=(x,y)=>(c[y*width+x]>>>8)&255
    for(const y of [92,100,108,116,124]){
      const flank=(green(322,y)+green(393,y))/2
      assert(Math.abs(green(357,y)-flank)<18,'limb visible at '+sky+' '+y)
    }
  }
})
