import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,openSync,closeSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../../../experiments/living/lifeblood/program.mjs'
import {stream} from '../../../experiments/living/native-stream.mjs'
import {prepare,renderValidated} from '../../../experiments/living/render.mjs'
import {simulate} from '../../../experiments/materials/queue/model.mjs'
import {harbour,drivers,countPhase} from './scene.mjs'
import {waiting} from './bind.mjs'

const file=path=>readFileSync(new URL(path,import.meta.url))
const pack=file('last-collection.qfp.gz'),wasm=file('../../../experiments/living/lifeblood/life.wasm')
const p=await openProgram(wasm,gunzipSync(pack))
const {width,height}=p
const vectors=waiting().values.map((n,i)=>[countPhase(n),[i%32,32],[i%60,60]])
const at=(x,y)=>(x+y*width)*4
function checkRack(bytes,n){
  for(let i=0;i<60;i++){
    const x=19+9*(i%10),y=38+9*Math.floor(i/10),offset=at(x,y)
    assert.deepEqual([...bytes.subarray(offset,offset+4)],i<n?[255,239,182,255]:[17,24,49,255],'slot '+i)
  }
}
test('all 171 recorded counts read back from the painted pigeonholes',()=>{
  const {samples}=simulate()
  assert.equal(vectors.length,171)
  assert.deepEqual(vectors.slice(100,102).map(v=>v[0]),[[57,61],[49,61]])
  assert.equal(waiting().hz,10)
  vectors.forEach((v,i)=>checkRack(p.drawPhases(v),samples[i][1]))
  for(let n=0;n<=60;n++)checkRack(p.drawPhases([countPhase(n),[0,1],[0,1]]),n)
  assert.throws(()=>checkRack(p.drawPhases(vectors[100]),56),/slot 56/)
  for(const n of [61,-1,0.5,undefined])assert.throws(()=>countPhase(n))
})
test('holding the queue never pins the lantern or its reflected path',()=>{
  const source=prepare(harbour())
  function landmarks(frozen){
    const peaks=new Set(),reflections=new Set()
    for(let i=0;i<32;i++){
      const mail=countPhase(57),lamp=[frozen?0:i,32],water=[0,1]
      const bytes=p.drawPhases([mail,lamp,water])
      checkRack(bytes,57)
      assert.deepEqual(bytes,renderValidated(source,{mail,lamp,water}))
      let x=207
      while(x<=221&&bytes[at(x,24)+1]!==249)x++
      assert.ok(x<=221)
      for(const bar of [210,214,218])assert.equal(bytes[at(bar,24)],17)
      peaks.add(x)
      let r=206
      while(r<227&&bytes[at(r,72)]!==255)r++
      assert.ok(r<227)
      assert.ok(Math.abs((x-207)-(r-207))<=1)
      reflections.add(r)
    }
    assert.ok(peaks.size>=10&&reflections.size>=10,'frozen light')
  }
  landmarks(false)
  assert.throws(()=>landmarks(true),/frozen light/)
})
test('native Blood rebuilds the exact pack and matches every recorded view and event',{skip:!process.env.PLAYER},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'collection-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const input=join(dir,'scene.json')
  writeFileSync(input,JSON.stringify({scene:harbour(),drivers}))
  const fd=openSync(input,'r')
  try{
    const r=spawnSync(process.env.PLAYER,['--compile','144'],{stdio:[fd,'pipe','pipe'],timeout:15000})
    assert.equal(r.status,0,String(r.stderr))
    assert.deepEqual(r.stdout,pack)
  }finally{closeSync(fd)}
  writeFileSync(join(dir,'demo.qfp.gz'),pack)
  const words=vectors.flat(2),data=Buffer.alloc(4*words.length)
  words.forEach((w,i)=>data.writeUInt32LE(w,4*i))
  await stream(dir,vectors.length,width*height*4,(frame,i)=>{
    assert.ok(frame.equals(Buffer.from(p.drawPhases(vectors[i]))),'mismatch at sample '+i)
  },'--phase-stream',data)
  await stream(dir,vectors.length,8,(frame,i)=>{
    const events=p.eventsAtPhases(vectors[i])
    assert.equal(frame.readBigUInt64LE(),BigInt(+events.includes('rush')+2*events.includes('flash')))
  },'--membership-stream',data)
})
