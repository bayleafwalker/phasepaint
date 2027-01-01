import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openProgram} from './program.mjs'
import {openSync,closeSync,readFileSync,mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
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
  assert.deepEqual(still.evaluate([]),{poses:[0],events:[]})
  scene.clocks=Array.from({length:64},(_,i)=>({id:'c'+i}))
  scene.events=scene.clocks.map(({id})=>({id,clock:id,start:[3,4],end:[1,4]}))
  const p=await compile()
  for(const pair of [[3,4],[0,1],[1,4],[0xfffffffen,0xffffffffn]]){
    const ratios=scene.clocks.map(()=>pair)
    const phases=Object.fromEntries(scene.clocks.map(({id})=>[id,pair]))
    assert.deepEqual(p.eventsAtPhases(ratios),activeEvents(scene,phases))
    assert.deepEqual(p.evaluate(ratios),{poses:[0],events:activeEvents(scene,phases)})
  }
})

test('Lifeblood keeps the turn and events fixed when Phaseblood changes ink',async()=>{
  const p=await openProgram(wasm,gunzipSync(file('../ferry/last-ferry.qfp.gz')))
  const turns=p.phasesAt([288,384,384])
  assert.deepEqual(turns,[[288,1152],[144,240],[384,432]])
  assert.deepEqual(p.eventsAtPhases(turns),['east-turn'])
  const lit=p.drawPhases(turns).slice()
  const inks=[...p.palette],layers=ferry().layers
  for(const [id,ink] of [['saloon',0xff513721],['lamplight',0xff75552b]]){
    const index=layers.findIndex(layer=>layer.id===id)
    assert.ok(index>=0)
    inks[index+1]=ink
  }
  assert.notDeepEqual(p.drawPhases(turns,inks),lit)
  assert.deepEqual(p.eventsAtPhases(turns),['east-turn'])
  assert.deepEqual(p.drawPhases(turns),lit)
  assert.deepEqual(p.eventsAtPhases(p.phasesAt([360,384,384])),[])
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

function records(vectors){
  const words=vectors.flat(2)
  const result=Buffer.alloc(words.length*4)
  words.forEach((v,i)=>result.writeUInt32LE(v,4*i))
  return result
}

function phaseReader(t,bytes){
  const dir=mkdtempSync(join(tmpdir(),'life-stream-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const log=join(dir,'journal'),path=join(dir,'turns.bin')
  writeFileSync(join(dir,'demo.qfp.gz'),bytes)
  return (cmd,n,input,status=0)=>{
    writeFileSync(path,input)
    const fd=openSync(path,'r')
    try{
      const r=spawnSync(player,[cmd,'demo',String(n)],{
        env:{...process.env,PP_PACK_DIR:dir,PP_EVENT_LOG:log},
        stdio:[fd,'pipe','pipe'],timeout:15000,maxBuffer:6000000})
      assert.ifError(r.error)
      assert.equal(r.status,status,String(r.stderr))
      assert.ok(!existsSync(log))
      return r.stdout
    }finally{closeSync(fd)}
  }
}

test('streamed native turns match reference pixels and membership after repeats and jumps',{skip:!player},t=>{
  for(const scene of [beacon(),reed,ferry()]){
    const run=phaseReader(t,scene.id==='last-ferry'?file('../ferry/last-ferry.qfp.gz'):pack(scene.id))
    const times=[0,0,1,345,288,288,287,600,0,189731,2,189732]
    const vectors=times.map(t=>scene.clocks.map(({id})=>sample(scene,t,undefined,144)[id].map(Number)))
    for(const pair of [[0xfffffffe,0xffffffff],[2,5],[4,10],[5,12],[0,1]])
      vectors.push(scene.clocks.map(()=>pair))
    const input=records(vectors)
    const frames=run('--phase-stream',vectors.length,input)
    const masks=run('--membership-stream',vectors.length,input)
    const size=4*scene.width*scene.height
    assert.equal(frames.length,size*vectors.length)
    assert.equal(masks.length,8*vectors.length)
    vectors.forEach((vector,i)=>{
      const phases=Object.fromEntries(scene.clocks.map(({id},j)=>[id,vector[j]]))
      assert.deepEqual(frames.subarray(size*i,size*(i+1)),Buffer.from(render(scene,phases)))
      const mask=masks.readBigUInt64LE(8*i)
      assert.deepEqual(scene.events.filter((_,j)=>mask&(1n<<BigInt(j))).map(e=>e.id),activeEvents(scene,phases))
    })
  }
})

test('stream validation rejects count, bad pairs, truncation and trailing bytes',{skip:!player},t=>{
  const run=phaseReader(t,pack('north-mole'))
  const valid=records([[[2,5],[1,2]]])
  for(const cmd of ['--phase-stream','--membership-stream']){
    const first=run(cmd,1,valid)
    for(const count of [0,'not-a-number',1000001])
      assert.equal(run(cmd,count,valid,2).length,0)
    for(const invalid of [Buffer.alloc(0),valid.subarray(0,15),records([[[0,0],[1,2]]]),
      records([[[1,2],[5,5]]]),records([[[1,2],[0xffffffff,2]]])]){
      assert.equal(run(cmd,1,invalid,2).length,0)
      assert.deepEqual(run(cmd,2,Buffer.concat([valid,invalid]),2),first)
    }
    assert.deepEqual(run(cmd,1,Buffer.concat([valid,Buffer.of(1)]),2),first)
  }
})

test('static streams use empty input and high membership bits retain event order',{skip:!player},t=>{
  const scene={...reed,layers:reed.layers.slice(0,1),events:[],clocks:[]}
  const run=phaseReader(t,compilePack(JSON.stringify(scene)))
  const frame=Buffer.from(render(scene,{}))
  assert.deepEqual(run('--phase-stream',2,Buffer.alloc(0)),Buffer.concat([frame,frame]))
  assert.deepEqual(run('--membership-stream',2,Buffer.alloc(0)),Buffer.alloc(16))
  scene.clocks=Array.from({length:64},(_,i)=>({id:'c'+i}))
  scene.events=scene.clocks.map(({id})=>({id,clock:id,start:[3,4],end:[1,4]}))
  const full=phaseReader(t,compilePack(JSON.stringify(scene)))
  const all=scene.clocks.map(()=>[0,1])
  const high=all.map((v,i)=>i===63?v:[1,2])
  const bits=full('--membership-stream',2,records([all,high]))
  assert.equal(bits.readBigUInt64LE(0),0xffffffffffffffffn)
  assert.equal(bits.readBigUInt64LE(8),1n<<63n)
})

test('interactive pipe replies to each completed pose before EOF',{skip:!player,timeout:10000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'life-pipe-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const scene=ferry()
  writeFileSync(join(dir,'demo.qfp.gz'),file('../ferry/last-ferry.qfp.gz'))
  const child=spawn(player,['--phase-stream','demo','2'],{env:{...process.env,PP_PACK_DIR:dir}})
  t.after(()=>{if(child.exitCode===null)child.kill()})
  const done=once(child,'close')
  const size=4*scene.width*scene.height
  const stream=child.stdout[Symbol.asyncIterator]()
  for(const vector of [[[1,4],[0,1],[0,1]],[[1,4],[1,2],[0,1]]]){
    const record=records([vector])
    child.stdin.write(record.subarray(0,7))
    child.stdin.write(record.subarray(7))
    const frame=Buffer.alloc(size)
    for(let offset=0;offset<size;){
      const chunk=await stream.next()
      assert.equal(chunk.done,false)
      assert.ok(chunk.value.length<=size-offset)
      offset+=chunk.value.copy(frame,offset)
    }
    const phases=Object.fromEntries(scene.clocks.map(({id},i)=>[id,vector[i]]))
    assert.deepEqual(frame,Buffer.from(render(scene,phases)))
  }
  child.stdin.end()
  assert.equal((await stream.next()).done,true)
  assert.deepEqual(await done,[0,null])
})

test('long LFB1 and LFD1 directories preserve the final slot, wrap and reject 4097',async()=>{
  for(const count of [3600,4096,4097])for(const packed of [false,true]){
    // Only the last pose paints. LFD1 stores (gap+1, length) at the end.
    const start=15+count
    const words=new Uint32Array(start+2)
    words.set([packed?0x3144464c:0x3142464c,1,1,60,1,1,0,0xff000000,
      count,1,0,0xffffffff,0,count])
    words.fill(start,14,start-1)
    words[start-1]=start+2
    words[start+1]=packed?0x01010000:1
    const bytes=new Uint8Array(words.buffer)
    if(count>4096){
      await assert.rejects(openProgram(wasm,bytes),/Invalid LFB1/)
      continue
    }
    const p=await openProgram(wasm,bytes,undefined,{summarize:true})
    const [layer]=p.summary.bounds
    assert.deepEqual([layer.spans,layer.writes,layer.runWords],[1,1,2])
    assert.deepEqual([...layer.boxes.slice(-8)],[1,1,0,0,0,0,1,1])
    assert.equal(p.draw(count-2)[0],0)
    assert.equal(p.draw(count-1)[0],255)
    assert.equal(p.draw(count)[0],0)
    assert.equal(p.drawPhases([[count-1,count]])[0],255)
    // Drawing reuses the Wasm scratch, never the retained pose boxes.
    assert.deepEqual([...layer.boxes.slice(-8)],[1,1,0,0,0,0,1,1])
    words[start+1]=packed?0x02010000:2
    await assert.rejects(openProgram(wasm,bytes),/Invalid LFB1/)
  }
})
