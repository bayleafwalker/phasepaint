import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openProgram} from './program.mjs'
import {openSync,closeSync,readFileSync,mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {sample,activeEvents} from '../drivers.mjs'
import {render} from '../render.mjs'
import {ferry} from '../ferry/scene.mjs'
import {beacon} from '../beacon.mjs'
import reed from '../scene.json' with {type:'json'}

const file=name=>readFileSync(new URL(name,import.meta.url))
const wasm=file('life.wasm'),player=process.env.PLAYER
const pack=id=>file('programs/'+id+'.qfp.gz')
const collection=file('../collection.living')

// The native reader checks EOF. Some runners leave child stdin pipes open.
function compilePack(input,...args){
  const dir=mkdtempSync(join(tmpdir(),'life-input-'))
  const path=join(dir,'scene.json')
  try{
    writeFileSync(path,input)
    const fd=openSync(path,'r')
    try{
      const r=spawnSync(player,['--compile','144',...args],{stdio:[fd,'pipe','pipe'],timeout:15000})
      assert.ifError(r.error)
      assert.equal(r.status,0,String(r.stderr))
      return r.stdout
    }finally{closeSync(fd)}
  }finally{rmSync(dir,{recursive:true,force:true})}
}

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
      const ratios=scene.clocks.map(({id})=>phases[id])
      assert.deepEqual(p.drawPhases(ratios),render(scene,phases))
      assert.deepEqual(p.eventsAtPhases(ratios),activeEvents(scene,phases))
      p.draw(t).fill(0)
    }
    for(const invalid of [-1,0.5,2**53,1n<<64n])assert.throws(()=>p.draw(invalid))
  })
  test(scene.id+' compiles deterministically from the collection',{skip:!player},()=>{
    assert.deepEqual(compilePack(collection,scene.id),pack(scene.id))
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

test('supplied turns bypass the sample grid and never journal',async t=>{
  const scene=beacon(),bytes=pack(scene.id)
  const p=await openProgram(wasm,gunzipSync(bytes))
  const dir=mkdtempSync(join(tmpdir(),'life-phases-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const log=join(dir,'journal')
  writeFileSync(join(dir,'demo.qfp.gz'),bytes)
  function native(cmd,ratios,status=0){
    const r=spawnSync(player,[cmd,'demo',...ratios.flat().map(String)],{
      env:{...process.env,PP_PACK_DIR:dir,PP_EVENT_LOG:log},timeout:15000})
    assert.equal(r.status,status,String(r.stderr))
    return r.stdout
  }
  assert.equal(p.clockCount,2)
  const d=0xffffffffn
  for(const ratios of [
    [[2n*d/5n-1n,d],[0,1]],[[2,5],[0,1]],[[2,5],[1,2]],
    [[5,12],[-1,16]],[[7,5],[17,16]],[[d,2n*d],[d-1n,d]]
  ]){
    const phases={turn:ratios[0],swell:ratios[1]}
    const pixels=render(scene,phases),events=activeEvents(scene,phases)
    assert.deepEqual(p.drawPhases(ratios),pixels)
    assert.deepEqual(p.eventsAtPhases(ratios),events)
    if(player){
      assert.deepEqual(native('--draw-phases',ratios),Buffer.from(pixels))
      assert.equal(String(native('--events-phases',ratios)),events.map(id=>id+'\n').join(''))
    }
  }
  if(player){
    assert.equal(native('--draw-phases',[[1n<<64n,1],[0,1]],2).length,0)
    assert.equal(native('--events-phases',[[0,1n<<64n],[0,1]],2).length,0)
  }
  const last=p.draw(288),snapshot=last.slice()
  for(const bad of [[],[[0,1]],[[0,1],[0,1],[0,1]],[[0,1],[1,0]],[[1,1],[1,-1]],
    [[0,1],[1,d+1n]],[[0,1],[0.2,1]],[[0,1],['x',1]]]){
    assert.throws(()=>p.drawPhases(bad))
    assert.throws(()=>p.eventsAtPhases(bad))
    if(player)for(const cmd of ['--draw-phases','--events-phases'])assert.equal(native(cmd,bad,2).length,0)
  }
  for(const bad of [null,Array(2),[[0,1],[0]],[[0,1],[2**53,1]],[[0,1],['0',1]]])
    assert.throws(()=>p.drawPhases(bad))
  assert.deepEqual(last,snapshot)
  assert.deepEqual(p.draw(288),snapshot)
  assert.ok(!existsSync(log))
})

test('raw Wasm rejects incomplete or noncanonical vectors before writing',async()=>{
  const {instance}=await WebAssembly.instantiate(wasm)
  const e=instance.exports
  e.__wasm_call_ctors?.()
  const data=gunzipSync(pack('north-mole'))
  const base=e.memory.grow(1)*65536
  const table=base+Math.ceil(data.length/8)*8
  const mask=table+129*8,inputs=mask+8,pixels=inputs+24,area=96*48
  new Uint8Array(e.memory.buffer,base,data.length).set(data)
  assert.equal(e.program_index(base,data.length/4,table,129),1)
  const vector=new Uint32Array(e.memory.buffer,inputs,4)
  const frame=new Uint32Array(e.memory.buffer,pixels,area)
  const bits=new BigUint64Array(e.memory.buffer,mask,1)
  const draw=n=>e.program_draw_phases(base,data.length/4,table,129,pixels,area,inputs,n)
  const events=n=>e.program_events_phases(base,data.length/4,inputs,n,mask,1)
  vector.set([2,5,0,1])
  assert.equal(draw(4),1)
  assert.equal(events(4),1)
  assert.equal(bits[0],1n)
  const snapshot=frame.slice()
  for(const [length,d] of [[0,1],[2,1],[3,1],[5,1],[4,0],[4,1]]){
    vector.set([0,5,1,d])
    assert.equal(draw(length),0)
    assert.equal(events(length),0)
    assert.deepEqual(frame,snapshot)
    assert.equal(bits[0],1n)
  }
})

test('static programs and all 64 wrapped events accept complete vectors',{skip:!player},async()=>{
  const scene={...reed,layers:reed.layers.slice(0,1),events:[],clocks:[]}
  const compile=()=>openProgram(wasm,gunzipSync(compilePack(JSON.stringify(scene))))
  const still=await compile()
  assert.deepEqual(still.drawPhases([]).slice(),still.draw(0))
  assert.deepEqual(still.eventsAtPhases([]),[])
  scene.clocks=Array.from({length:64},(_,i)=>({id:'c'+i}))
  scene.events=scene.clocks.map(({id})=>({id,clock:id,start:[3,4],end:[1,4]}))
  const p=await compile()
  for(const pair of [[3,4],[0,1],[1,4],[0xfffffffen,0xffffffffn]]){
    const ratios=scene.clocks.map(()=>pair)
    const phases=Object.fromEntries(scene.clocks.map(({id})=>[id,pair]))
    assert.deepEqual(p.eventsAtPhases(ratios),activeEvents(scene,phases))
  }
})

test('Last Ferry compiles with authored defaults and accepts a pinned crossing',{skip:!player},async()=>{
  const scene=ferry()
  const bytes=compilePack(JSON.stringify(scene))
  assert.deepEqual(bytes,file('../ferry/last-ferry.qfp.gz'))
  const p=await openProgram(wasm,gunzipSync(bytes))
  for(const current of [[0,1],[9,16],[1,1]]){
    const phases={crossing:[1,4],current,wind:[-1,8]}
    const ratios=scene.clocks.map(({id})=>phases[id])
    assert.deepEqual(p.drawPhases(ratios),render(scene,phases))
    assert.deepEqual(p.eventsAtPhases(ratios),['east-turn'])
  }
})
