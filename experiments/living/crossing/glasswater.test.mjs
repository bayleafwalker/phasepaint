import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,openSync,closeSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {prepare,renderValidated} from '../render.mjs'
import {activeEvents,poseCount,sample} from '../drivers.mjs'
import {owners} from '../direction.mjs'
import {phaseRecords} from '../performance.mjs'
import {openProgram} from '../lifeblood/program.mjs'
import {stream} from '../native-stream.mjs'
import {articulatedMask} from '../articulated.mjs'
import {glasswater,drivers} from './glasswater.mjs'

const scene=prepare(glasswater())
const phases=(b,f,g)=>({boat:[b,36],flight:[f,36],glint:[g,4]})
const sceneAt=(...poses)=>renderValidated(scene,phases(...poses))
const layer=id=>scene.layers.find(l=>l.id===id)

test('crossing hides and reveals distinct light and reflected paint',()=>{
  const top=(flight,y)=>owners(scene,phases(9,flight,0),80,y).map(o=>o.id)
  const v=sample(scene,27,drivers,12)
  assert.deepEqual(owners(scene,v,80,43).slice(0,2).map(o=>o.id),['egret','lamp'])
  assert.deepEqual(top(9,43).slice(0,2),['egret','lamp'])
  assert.deepEqual(top(9,71).slice(0,2),['egret-echo','lamp-echo-1'])
  assert.equal(top(14,43)[0],'lamp')
  assert.equal(top(14,71)[0],'lamp-echo-1')
  for(const y of [43,71]){
    const i=4*(80+y*160)
    assert.notDeepEqual(sceneAt(9,9,0).slice(i,i+4),sceneAt(9,14,0).slice(i,i+4))
  }
  for(const i of [17,18,19]){
    assert.deepEqual(sceneAt(i,10,1),sceneAt(18,10,1))
    assert.deepEqual(activeEvents(scene,phases(i,10,1)),['lantern-pause'])
  }
  assert.deepEqual(activeEvents(scene,phases(20,10,1)),[])
  assert.deepEqual(sceneAt(0,0,0),sceneAt(36,36,4))
})

test('wing reflection tracks each covered pixel and gate hides the return',()=>{
  for(let f=0;f<36;f++){
    const a=articulatedMask(scene,layer('egret'),f)
    const b=articulatedMask(scene,layer('egret-echo'),f)
    for(let i=0;i<a.length;i++){
      const reflected=i%160+(114-Math.floor(i/160))*160
      assert.equal(a[i],b[reflected]??0)
    }
  }
  const empty=prepare({...scene,layers:scene.layers.filter(l=>l.clock!=='flight')})
  for(const f of [26,27]){
    const ref=renderValidated(empty,phases(9,f,0))
    assert.deepEqual(sceneAt(9,f,0),ref)
    const bare=prepare({...scene,layers:scene.layers.filter(l=>!l.id.startsWith('gate-'))})
    const clear={...bare,layers:bare.layers.filter(l=>l.clock!=='flight')}
    assert.notDeepEqual(renderValidated(bare,phases(9,f,0)),renderValidated(clear,phases(9,f,0)))
  }
  const broken=glasswater()
  broken.layers.find(l=>l.id==='egret').joints[0].path[0][0]=200
  assert.throws(()=>prepare(broken),/outside/)
})

// Cache contiguous groups only. Opaque paint replaces the preceding pixel.
// This avoids decoding the same hill and pier masks for all 5,184 frames.
function source(){
  const groups=[]
  const sizes={boat:36,flight:36,glint:4}
  for(const l of scene.layers){
    if(l.clock)assert.equal(poseCount(l),sizes[l.clock])
    if(!groups.length||groups.at(-1).clock!==l.clock)groups.push({clock:l.clock,layers:[]})
    groups.at(-1).layers.push(l)
  }
  for(const group of groups){
    const part=prepare({...scene,layers:group.layers})
    group.poses=Array.from({length:sizes[group.clock]??1},(_,i)=>{
      const v=phases(0,0,0)
      if(group.clock)v[group.clock][0]=i
      return new Uint32Array(renderValidated(part,v).buffer)
    })
  }
  return p=>{
    const out=new Uint32Array(160*96)
    for(const {clock,poses} of groups){
      const fg=poses[p[clock]?.[0]??0]
      for(let j=0;j<out.length;j++)if(fg[j])out[j]=fg[j]
    }
    return Buffer.from(out.buffer)
  }
}

test('all 5,184 independent poses match source, Wasm and native Blood', {skip:!process.env.PLAYER},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'glasswater-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const input=join(dir,'source.json')
  writeFileSync(input,JSON.stringify({scene,drivers}))
  const fd=openSync(input,'r')
  let result
  try{
    result=spawnSync(process.env.PLAYER,['--compile','12'],{stdio:[fd,'pipe','pipe'],timeout:60000})
  }finally{closeSync(fd)}
  assert.ifError(result.error)
  assert.equal(result.status,0,String(result.stderr))
  writeFileSync(join(dir,'demo.qfp.gz'),result.stdout)
  const p=await openProgram(readFileSync(new URL('../lifeblood/life.wasm',import.meta.url)),gunzipSync(result.stdout))
  for(const tick of [0,1,18,36,71,107,108,431,432]){
    const ref=renderValidated(scene,sample(scene,tick,drivers,12))
    assert(Buffer.from(p.draw(tick)).equals(Buffer.from(ref)),'timeline '+tick)
  }
  const inputs=[]
  for(let b=0;b<36;b++)for(let f=0;f<36;f++)for(let g=0;g<4;g++)inputs.push(phases(b,f,g))
  const records=phaseRecords({clocks:scene.clocks,frames:inputs.map(v=>[0,...Object.values(v).flat()])})
  const ref=source()
  await stream(dir,inputs.length,160*96*4,(rgba,i)=>{
    const v=inputs[i],expected=ref(v)
    if(i%211===0)assert(expected.equals(Buffer.from(renderValidated(scene,v))))
    assert(expected.equals(rgba),'native '+i)
    assert(expected.equals(Buffer.from(p.drawPhases(Object.values(v)))),'Wasm '+i)
  },'--phase-stream',records)
  await stream(dir,inputs.length,8,(bits,i)=>{
    const v=inputs[i],names=activeEvents(scene,v)
    assert.deepEqual(p.eventsAtPhases(Object.values(v)),names)
    assert.equal(bits.readBigUInt64LE(),BigInt(names.length))
  },'--membership-stream',records)
  t.diagnostic('Native pack '+result.stdout.length+' bytes')
})
