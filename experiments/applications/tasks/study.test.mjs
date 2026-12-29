import {test} from 'node:test'
import assert from 'node:assert/strict'
import {plan,verifyResponse,aggregate,ferryPose} from './study.mjs'
import {readKit} from './materials.mjs'
import {openProgram} from '../../living/lifeblood/program.mjs'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
const sample=(mode='reader',slot=0,kit=null)=>{
  const seed=135+slot,revision=mode==='reader'?'figures-1':'d'.repeat(64)
  const rows=plan(mode,slot,seed,kit).map(task=>{
    const answers=mode==='reader'?(task.id==='wave'?{
      farther:'top',direction:task.variant?'left':'right',distance:task.variant===1?'4':'8'
    }:{seconds:['18','24','70'][task.variant]}):task.order.map(v=>
      mode==='harbour'&&!kit.tasks[0].packs[v]?null:{appeal:'5',readability:'3'})
    return {task,answers,note:'synthetic only',activeMs:1234,actions:0,pauses:0}
  })
  return {version:1,kind:'synthetic',mode,slot,revision,seed,id:String(slot).padStart(32,'0'),rows}
}

test('counterbalanced questions, transfer scoring, note exclusion and response integrity',()=>{
  const batch=[0,1,2,3].map(slot=>sample('reader',slot))
  for(const id of ['wave','bells']){
    const combos=batch.map(({rows})=>rows.find(r=>r.task.id===id).task)
    assert.equal(new Set(combos.map(t=>[t.variant,t.interactive].join())).size,4)
  }
  batch[1].rows.find(r=>r.task.id==='wave'&&r.task.interactive).answers.direction='unsure'
  const out=aggregate(batch)
  assert.equal(out.results['wave-interactive'].direction.sum,3)
  assert.equal(out.results['bells-transfer'].seconds.mean,1)
  assert.equal(JSON.stringify(out).includes('synthetic only'),false)
  assert.throws(()=>aggregate([batch[0],batch[0]]),/duplicate/)
  assert.throws(()=>aggregate([batch[0],{...batch[1],kind:'participant'}]),/mixed/)
  for(const mutate of [
    d=>d.rows.pop(),d=>d.rows.reverse(),d=>d.rows[0].actions=5,
    d=>d.rows[0].note='x'.repeat(1201),d=>d.rows[0].activeMs=-1,
    d=>d.rows[0].answers={},d=>d.name='unknown'
  ]){
    const data=sample()
    mutate(data)
    assert.throws(()=>verifyResponse(data))
  }
})

test('anonymous ranks support ties and separate missing renders from judgments',async()=>{
  const data={version:1,tasks:[{id:'east',packs:[null,'AAAA','AAAA']}]}
  const {kit}=await readKit(Buffer.from(JSON.stringify(data)))
  const entry=sample('harbour',0,kit)
  const {results}=aggregate([entry],kit)
  assert.equal(results['east-0'].available.sum,0)
  assert.equal(results['east-0'].appeal,undefined)
  assert.equal(results['east-1'].appealRank.mean,1.5)
  entry.rows[0].answers[entry.rows[0].task.order.indexOf(0)]={appeal:'5',readability:'1'}
  assert.throws(()=>verifyResponse(entry,kit),/unrenderable/)
  data.tasks.push(data.tasks[0])
  await assert.rejects(readKit(Buffer.from(JSON.stringify(data))),/Invalid/)
  const artist=sample('artist')
  assert.equal(aggregate([artist]).results['crossing-authored'].appealRank.mean,2)
  artist.rows[0].answers[0].appeal='0'
  assert.throws(()=>aggregate([artist]),/rating/)
})

test('authored Last Ferry timing matches real Blood and each isolated study clock varies',async()=>{
  const read=p=>readFile(new URL('../../living/'+p,import.meta.url))
  const program=await openProgram(await read('lifeblood/life.wasm'),gunzipSync(await read('ferry/last-ferry.qfp.gz')))
  for(const id of ['crossing','current','wind']){
    let changed=false
    for(const t of [0,1,37,96,288,432,1152,17280,34559]){
      const authored=Buffer.from(program.drawPhases(ferryPose(id,'authored',t)))
      assert.deepEqual(authored,Buffer.from(program.draw(t)))
      changed||=!authored.equals(Buffer.from(program.drawPhases(ferryPose(id,'half',t))))
    }
    assert.ok(changed,id)
    for(const rate of ['half','double']){
      assert.deepEqual(Buffer.from(program.drawPhases(ferryPose(id,rate,0))),
        Buffer.from(program.drawPhases(ferryPose(id,rate,34560))))
    }
  }
})
