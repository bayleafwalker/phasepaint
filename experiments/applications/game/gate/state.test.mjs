import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,writeFileSync,rmSync,openSync,closeSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {watch,drivers} from './scene.mjs'
import {revision,empty,adjust,current,validate,backup,recover,vector} from './state.mjs'
import {openProgram} from '../../../living/lifeblood/program.mjs'
import {prepare,renderValidated} from '../../../living/render.mjs'
import {stream} from '../../../living/native-stream.mjs'
import {phaseRecords} from '../../../living/performance.mjs'
import {activeEvents} from '../../../living/drivers.mjs'
const file=n=>readFileSync(new URL(n,import.meta.url))
const pack=file('demo.qfp.gz')
const turn=(mask,on=true)=>({kind:'switch',mask,on})

test('distinct switch writes merge, undo branches discard redo and resets invalidate old intents',()=>{
  const base=empty(),lit=adjust(base,turn(1),base,100)
  assert.equal(adjust(lit,turn(1),base),lit)
  const both=adjust(lit,turn(2),base,20)
  assert.equal(current(both).bits,3)
  assert.throws(()=>adjust(both,{kind:'undo'},base),/elsewhere/)
  const undo=adjust(both,{kind:'undo'},both)
  assert.equal(current(undo).bits,1)
  const split=adjust(undo,turn(1,false),undo)
  assert.throws(()=>adjust(split,{kind:'redo'},split),/record/)
  const gone=adjust(split,{kind:'forget'},split)
  assert.throws(()=>adjust(gone,turn(1),lit),/reset/)
  let s=gone
  for(let i=0;i<100;i++)s=adjust(s,turn(1,i%2===0),s)
  assert.equal(s.history.length,33)
  for(const bad of [{version:0},{history:[{bits:4,at:0}]},{index:-1},{revision:'other'},{serial:0}]){
    assert.throws(()=>validate({...s,...bad}))
  }
})
test('receipt binds only the positions to this edition',async()=>{
  for(let i=0;i<4;i++)assert.equal(await recover(await backup(i)),i)
  const doc=JSON.parse(await backup(1))
  for(const delta of [{bits:0},{bits:9},{revision:'stale'},{extra:1}]){
    await assert.rejects(recover(JSON.stringify({...doc,...delta})))
  }
  await assert.rejects(recover('x'.repeat(513)))
  for(const t of [-1,0.5,NaN])assert.throws(()=>vector(t,1))
  assert.deepEqual(vector(36000,2),vector(0,2))
})
test('all four switch positions preserve other pixels at every pose',async t=>{
  assert.equal(createHash('sha256').update(pack).digest('hex'),revision)
  const p=await openProgram(file('../../../living/lifeblood/life.wasm'),gunzipSync(pack))
  const s=prepare(watch())
  let counts
  for(let tick=0;tick<432;tick++){
    const ms=Math.ceil(tick*1000/12),frames=[]
    for(let bits=0;bits<4;bits++){
      const v=vector(ms,bits)
      const inputs=Object.fromEntries(drivers.map(({id},i)=>[id,v[i]]))
      const frame=Buffer.from(p.drawPhases(v))
      if(tick%37===0)assert(frame.equals(Buffer.from(renderValidated(s,inputs))))
      assert.deepEqual(p.eventsAtPhases(v),activeEvents(s,inputs))
      frames.push(new Uint32Array(frame.buffer,frame.byteOffset,160*96))
    }
    const n=[0,0]
    for(let i=0;i<frames[0].length;i++){
      const x=i%160,y=Math.floor(i/160)
      const west=frames[0][i]!==frames[1][i],east=frames[0][i]!==frames[2][i]
      if(west){n[0]++;assert(x>=12&&x<24&&y>=32&&y<62)}
      if(east){n[1]++;assert(x>=136&&x<148&&y>=32&&y<62)}
      assert.equal(frames[3][i],frames[west?1:east?2:0][i])
    }
    if(!counts)counts=n
    assert.deepEqual(n,counts)
  }
  assert(counts.every(n=>n>80))
  t.diagnostic('Pixels per sconce '+counts.join(', '))
})
test('native Blood reproduces the authored pack and every 12 Hz visit and marker',
  {skip:!process.env.PLAYER},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'phasepaint-watch-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const scene=watch()
  writeFileSync(join(dir,'source'),JSON.stringify({scene,drivers}))
  const fd=openSync(join(dir,'source'),'r')
  try{
    const child=spawnSync(process.env.PLAYER,['--compile','144'],{stdio:[fd,'pipe','pipe']})
    assert.ifError(child.error)
    assert.equal(child.status,0,String(child.stderr))
    assert(child.stdout.equals(pack))
  }finally{closeSync(fd)}
  writeFileSync(join(dir,'demo.qfp.gz'),pack)
  const p=await openProgram(file('../../../living/lifeblood/life.wasm'),gunzipSync(pack))
  const vectors=[]
  for(let t=0;t<=432;t++)for(let bits=0;bits<4;bits++)vectors.push(vector(Math.ceil(t*1000/12),bits))
  const records=phaseRecords({clocks:drivers,frames:vectors.map(v=>[0,...v.flat()])})
  await stream(dir,vectors.length,160*96*4,(rgba,i)=>{
    assert(rgba.equals(Buffer.from(p.drawPhases(vectors[i]))),'frame '+i)
  },'--phase-stream',records)
  await stream(dir,vectors.length,8,(events,i)=>{
    const bits=i%4,marker=p.eventsAtPhases(vectors[i]).includes('lantern-pause')
    assert.equal(events.readBigUInt64LE(),BigInt(bits*2+Number(marker)))
  },'--membership-stream',records)
})
