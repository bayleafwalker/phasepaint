import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as reader from './program.mjs'
import {ferry} from '../ferry/scene.mjs'

const file=name=>readFileSync(new URL(name,import.meta.url))
const wasm=file('life.wasm'),pack=gunzipSync(file('../ferry/last-ferry.qfp.gz'))
const cabin=ferry().layers.findIndex(l=>l.id==='saloon')
const max=0xffffffffffffffffn

test('a timing reader validates the scene and skips the Wasm output surface',async t=>{
  const sizes=[]
  const instantiate=WebAssembly.instantiate
  t.mock.method(WebAssembly,'instantiate',async(...args)=>{
    const result=await instantiate(...args)
    const {memory}=result.instance.exports
    const start=memory.buffer.byteLength
    sizes.push(()=>memory.buffer.byteLength-start)
    return result
  })
  const timeline=await reader.openTimeline(wasm,pack)
  const full=await reader.openProgram(wasm,pack)
  assert.equal(timeline.draw,undefined)
  assert.equal(timeline.drawPhases,undefined)
  assert.deepEqual(timeline.layers,full.layers)
  assert.deepEqual(timeline.schedule,full.schedule)
  const turns=timeline.phasesAt([288,384,384])
  const first=timeline.evaluate(turns)
  assert.equal(first.poses[cabin],8)
  assert.deepEqual(first.events,['east-turn'])
  assert.deepEqual(first,full.evaluate(turns))
  const frame=full.drawPhases(turns),original=frame.slice()
  first.poses.fill(-1)
  first.events.length=0
  full.evaluate(full.phasesAt(max))
  assert.deepEqual(frame,original)
  assert.deepEqual(timeline.evaluate(turns),full.evaluate(turns))
  const allocation=Math.ceil((Math.ceil(pack.byteLength/8)*8+129*8+8+64*8)/65536)*65536
  assert.equal(sizes[0](),allocation)
  assert.ok(sizes[1]()-sizes[0]()>=full.width*full.height*4)
  const damaged=Uint8Array.from(pack)
  damaged[0]^=1
  await assert.rejects(reader.openTimeline(wasm,damaged),/Invalid/)
})

test('every layer agrees with integer arithmetic and the painter, even under cover',async()=>{
  const timeline=await reader.openTimeline(wasm,pack)
  // The actual draw table preserves the pose of a completely hidden layer.
  const {instance}=await WebAssembly.instantiate(wasm)
  const e=instance.exports
  e.__wasm_call_ctors?.()
  const area=timeline.width*timeline.height
  const aligned=Math.ceil(pack.length/8)*8
  const base=e.memory.grow(Math.ceil((aligned+129*8+64*8+area*4)/65536))*65536
  const table=base+aligned,inputs=table+129*8,pixels=inputs+64*8
  new Uint8Array(e.memory.buffer,base,pack.length).set(pack)
  assert.equal(e.program_index(base,pack.length/4,table,129),1)
  const chosen=new BigUint64Array(e.memory.buffer,table+64*8,timeline.layers.length)
  const vector=new Uint32Array(e.memory.buffer,inputs,2*timeline.clockCount)
  for(const sample of [0n,287n,288n,359n,360n,1151n,1152n,max,288n,0n]){
    const turns=timeline.phasesAt(sample)
    const {poses,events}=timeline.evaluate(turns)
    assert.deepEqual(events,timeline.events(sample))
    assert.deepEqual(poses,timeline.layers.map(({clock,poses:k})=>{
      if(clock===null)return 0
      const [n,d]=turns[clock]
      return Number(BigInt(n)*BigInt(k)/BigInt(d))
    }))
    assert.equal(e.program_draw(base,pack.length/4,table,129,pixels,area,sample),1)
    assert.deepEqual(Array.from(chosen,Number),poses)
    vector.set(turns.flat())
    assert.equal(e.program_draw_phases(base,pack.length/4,table,129,pixels,area,inputs,vector.length),1)
    assert.deepEqual(Array.from(chosen,Number),poses)
  }
})

test('turns can rewind, wrap or reduce but cannot be approximated',async()=>{
  const timeline=await reader.openTimeline(wasm,pack)
  const at=pair=>timeline.evaluate([pair,[0,1],[0,1]])
  assert.deepEqual(at([-3,4]),at([1,4]))
  assert.deepEqual(at([max,4n*max]),at([1,4]))
  assert.equal(at([0xfffffffen,0xffffffffn]).poses[cabin],31)
  assert.deepEqual(at([5,16]).events,[])
  for(const bad of [[1,0],[1,1n<<32n],[1.5,2],['1',2],[]])assert.throws(()=>at(bad))
  assert.throws(()=>timeline.evaluate([[1,4]]))
  assert.throws(()=>timeline.phasesAt(max+1n))
  assert.deepEqual(at([1,4]).events,['east-turn'])
})
