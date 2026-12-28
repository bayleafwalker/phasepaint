import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openProgram} from './program.mjs'
import {readFileSync,mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {sample,activeEvents} from '../drivers.mjs'
import {render} from '../render.mjs'
import {beacon} from '../beacon.mjs'
import reed from '../scene.json' with {type:'json'}

const file=name=>readFileSync(new URL(name,import.meta.url))
const wasm=file('life.wasm'),player=process.env.PLAYER
const pack=id=>file('programs/'+id+'.qfp.gz')
const collection=file('../collection.living')

for(const scene of [reed,beacon()]){
  test(scene.id+' portable program is immutable and seekable through u64',async()=>{
    const bytes=gunzipSync(pack(scene.id))
    const p=await openProgram(wasm,bytes)
    bytes.fill(0)
    assert.deepEqual([p.width,p.height,p.hz],[scene.width,scene.height,144])
    for(const t of [0,1,252,288,300,189731,189732,(1n<<64n)-1n,0]){
      const phases=sample(scene,t,undefined,144)
      assert.deepEqual(p.draw(t),render(scene,phases))
      assert.deepEqual(p.events(t),activeEvents(scene,phases))
      p.draw(t).fill(0)
    }
    for(const invalid of [-1,0.5,2**53,1n<<64n])assert.throws(()=>p.draw(invalid))
  })
  test(scene.id+' compiles deterministically from the collection',{skip:!player},()=>{
    const r=spawnSync(player,['--compile','144',scene.id],{input:collection,timeout:15000})
    assert.equal(r.status,0,String(r.stderr))
    assert.deepEqual(r.stdout,pack(scene.id))
  })
}

test('invalid programs do not reach the Wasm draw path',async()=>{
  const data=gunzipSync(pack('north-mole'))
  for(const length of [0,1,30,32,data.length-4,data.length-1]){
    await assert.rejects(openProgram(wasm,data.subarray(0,length)),/Invalid LFB1/)
  }
  for(const word of [0,1,2,3,4,5,6,7,8,14,data.length/4-1]){
    const bad=Buffer.from(data)
    bad.writeUInt32LE(0xffffffff,4*word)
    if(word===7||word===8)bad.writeUInt32LE(0,4*word)
    await assert.rejects(openProgram(wasm,bad),/Invalid LFB1/)
  }
})

test('native journal distinguishes packs, suppresses replays and stays read-only on seek',{skip:!player},t=>{
  const dir=mkdtempSync(join(tmpdir(),'life-events-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const log=join(dir,'journal'),demo=join(dir,'demo.qfp.gz')
  const run=(cmd,n,status=0)=>{
    const r=spawnSync(player,[cmd,'demo',String(n)],{
      env:{...process.env,PP_PACK_DIR:dir,PP_EVENT_LOG:log},timeout:15000,maxBuffer:6000000})
    assert.equal(r.status,status,String(r.stderr))
    return r.stdout
  }
  writeFileSync(demo,pack('north-mole'))
  run('--seek',288)
  assert.equal(String(run('--events',288)),'passing-light\n')
  assert.ok(!existsSync(log))
  run('--deliver',288)
  assert.ok(!existsSync(log))
  run('--deliver',1100)
  run('--deliver',1100)
  run('--deliver',299)
  writeFileSync(demo,pack('reed-light'))
  run('--deliver',264)
  const lines=readFileSync(log,'utf8').trim().split('\n')
  assert.deepEqual(lines.map(s=>s.slice(65)),['passing-light 288','passing-light 1008','high 252'])
  assert.notEqual(lines[0].slice(0,64),lines[2].slice(0,64))
  writeFileSync(log,'broken')
  run('--deliver',264,1)
  assert.equal(readFileSync(log,'utf8'),'broken')
})
