import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,openSync,closeSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {editionSource} from './scene.mjs'
import {adjust,empty,current,backup,inspectReceipt,recover,vector} from './state.mjs'
import {editions,compare,merge} from './editions.mjs'
import {openProgram} from '../../../living/lifeblood/program.mjs'
import {stream} from '../../../living/native-stream.mjs'
import {phaseRecords} from '../../../living/performance.mjs'
import {phaseIndex} from '../../../living/phases.mjs'
import {sample} from '../../../living/drivers.mjs'
import {prepare,renderValidated} from '../../../living/render.mjs'

const [dusk,moon,warning]=editions
const hash=data=>createHash('sha256').update(data).digest('hex')
const file=n=>readFileSync(new URL(n,import.meta.url))

test('choice meanings are determined by the receiving edition',async()=>{
  for(const a of editions)for(const b of editions){
    const conflict=(a===warning)!==(b===warning)
    for(let src=0;src<4;src++)for(let dest=0;dest<4;dest++){
      const rows=compare(a.digest,src,b.digest,dest)
      assert.equal(rows[1].compatible,!conflict)
      for(const mask of [1,2,3]){
        const apply=()=>merge(a.digest,src,b.digest,dest,mask)
        if(conflict&&mask&2)assert.throws(apply,/meaning/)
        else assert.equal(apply(),src&mask|dest&~mask)
      }
    }
  }
  for(const mask of [-1,0,4])assert.throws(()=>merge(dusk.digest,3,moon.digest,0,mask))
  const state=empty(),request={kind:'transfer',from:moon.digest,bits:3,selected:1}
  const lit=adjust(state,request,state)
  assert.equal(current(lit).bits,1)
  assert.throws(()=>adjust(lit,request,state),/elsewhere/)
  assert.throws(()=>adjust(state,{...request,from:warning.digest,selected:3},state),/meaning/)
  const receipt=revision=>{
    const v={version:1,revision,bits:3}
    return JSON.stringify({...v,sha256:hash(JSON.stringify(v))})
  }
  assert.equal(receipt(dusk.digest),await backup(3))
  assert.deepEqual(await inspectReceipt(receipt(moon.digest)),{from:moon.digest,bits:3})
  await assert.rejects(recover(receipt(moon.digest)),/Review/)
  await assert.rejects(inspectReceipt(receipt('0'.repeat(64))),/reviewed/)
  await assert.rejects(inspectReceipt(receipt(warning.digest).replace(warning.digest,dusk.digest)),/Damaged/)
})

for(const e of [moon,warning])test(e.title+' keeps its authored clock order, pixels and markers',
  {skip:!process.env.PLAYER},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'gate-edition-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const art=editionSource(e.id),scene=prepare(art.scene)
  const raw=file(e.file)
  assert.equal(hash(raw),e.digest)
  const source=join(dir,'source.json')
  writeFileSync(source,JSON.stringify(art))
  const fd=openSync(source,'r')
  try{
    const child=spawnSync(process.env.PLAYER,['--compile','144'],{stdio:[fd,'pipe','pipe']})
    assert.ifError(child.error)
    assert.equal(child.status,0,String(child.stderr))
    assert(raw.equals(child.stdout))
  }finally{closeSync(fd)}
  writeFileSync(join(dir,'demo.qfp.gz'),raw)
  const p=await openProgram(file('../../../living/lifeblood/life.wasm'),gunzipSync(raw))
  const vectors=[]
  for(let tick=0;tick<=432;tick++){
    const ms=Math.ceil(tick*1000/12),ideal=sample(scene,tick,art.drivers,12)
    for(let bits=0;bits<4;bits++){
      const v=vector(ms,bits,e)
      vectors.push(v)
      const byName=Object.fromEntries(scene.clocks.map(({id},i)=>[id,v[i]]))
      for(const [id,n] of [['boat',36],['flight',36],['glint',4]])
        assert.equal(phaseIndex(byName[id],n),phaseIndex(ideal[id],n))
      const names=p.eventsAtPhases(v)
      for(const lamp of e.lamps)assert.equal(names.includes(lamp.event),!!(bits&lamp.bit))
      if(tick%37===0)assert(Buffer.from(p.drawPhases(v)).equals(Buffer.from(renderValidated(scene,byName))))
    }
  }
  const input=phaseRecords({clocks:scene.clocks,frames:vectors.map(v=>[0,...v.flat()])})
  await stream(dir,vectors.length,160*96*4,(rgba,i)=>{
    assert(rgba.equals(Buffer.from(p.drawPhases(vectors[i]))),'frame '+i)
  },'--phase-stream',input)
  await stream(dir,vectors.length,8,(events,i)=>{
    const want=p.eventsAtPhases(vectors[i])
    assert.equal(events.readBigUInt64LE(),BigInt(scene.events.reduce((mask,{id},j)=>mask|(want.includes(id)?1<<j:0),0)))
  },'--membership-stream',input)
})
