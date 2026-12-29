import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {openProgram} from './program.mjs'
const read=s=>readFileSync(new URL(s,import.meta.url))
const life=read('life.wasm'),mole=gunzipSync(read('programs/north-mole.qfp.gz'))
const max=2n**64n-1n

test('patch retains ordered surfaces across distant seeks, event reads and phase holds',async()=>{
  const ref=await openProgram(life,mole)
  assert.throws(()=>ref.patch(0))
  const p=await openProgram(life,mole,undefined,{patches:true})
  const previous=new Uint32Array(p.width*p.height)
  let skipped=0
  for(const sample of [0,0,max,0,...Array.from({length:2880},(_,i)=>i*43%2880)]){
    const inputs=typeof sample==='number'&&sample%17===2?[[2,5],[1,3]]:undefined
    const {rgba,blocks,columns}=p.patch(sample,inputs)
    const expected=inputs?ref.drawPhases(inputs):ref.draw(sample)
    assert(Buffer.from(expected).equals(Buffer.from(rgba)),'sample '+sample)
    const now=new Uint32Array(rgba.buffer)
    for(let i=0;i<now.length;i++)if(previous[i]!==now[i])
      assert(blocks[Math.floor(i/(p.width*8))*columns+Math.floor(i%p.width/8)])
    previous.set(now)
    if(!blocks.some(Boolean))skipped++
    p.events(sample)
  }
  assert(skipped>0)
  assert.throws(()=>p.patch(1,[[1,0],[1,2]]))
  for(const change of [()=>p.draw(3),()=>p.trace(1,1,1,10),()=>p.stackAtPhases([[0,1],[0,1]],1,1),
    ()=>p.drawPhases([[2,5],[1,3]]),()=>p.invalidate()]){
    change()
    const {rgba,blocks}=p.patch(4)
    assert(blocks.every(Boolean))
    assert.deepEqual(rgba,ref.draw(4))
  }
})

test('old and new cells cover a moving opaque background-coloured ink and clipped edge',async()=>{
  const data=[0x3142464c,19,9,60,1,2,0,0xff000000,2,1,0,
    0xff000011,64,1,16,18,0,1,
    0xff000000,0,2,24,26,28,0,1,13778,13779]
  const ground=new Uint8Array(19*9*4).fill(255)
  const p=await openProgram(life,new Uint8Array(Uint32Array.from(data).buffer),ground,{patches:true})
  const first=p.patch(0)
  assert.equal(first.rgba[0],0)
  const second=p.patch(1)
  assert.deepEqual([...second.blocks],[1,0,0,0,0,1])
  assert.equal(second.rgba[0],17)
  assert.equal(second.rgba.at(-4),0)
  assert.equal(p.patch(0).rgba.at(-4),255)
})

test('packed updates preserve clipped edges, scratch reuse and dense fallback',async()=>{
  const ground=new Uint8Array(96*48*4).fill(255)
  const p=await openProgram(life,mole,ground,{patches:'batch'})
  assert.equal(p.patch(0).dense,true)
  assert.equal(p.patch(0).count,0)
  p.updateGround({x:95,y:47,width:1,height:1},new Uint8Array([3,5,7,255]))
  const batch=p.patch(0)
  assert.equal(batch.count,1)
  const data=new Uint32Array(batch.rgba.buffer)
  assert.equal(data[0],88+40*65536)
  assert.equal(data[64],new Uint32Array(p.draw(0).buffer).at(-1))
  assert.equal(p.patch(0).dense,true)
  p.updateGround({x:0,y:0,width:96,height:48},ground)
  assert.equal(p.patch(0).dense,true)
  const {instance:{exports:e}}=await WebAssembly.instantiate(life)
  const pos=e.memory.grow(1)*65536
  const words=new Uint32Array(e.memory.buffer,pos,300)
  words.fill(0x12345678,0,81)
  words[84]=1
  assert.equal(e.program_gather(pos,81,pos+324,4,9,9,pos+340,64),0)
  assert.equal(e.program_gather(pos,81,pos+324,4,9,9,pos+340,65),2)
  assert.equal(words[85],8+8*65536)
  assert.equal(words[86],0x12345678)
  assert(words.slice(87,150).every(x=>x===0))
})

test('indexed foundation keeps all 64 ink identities including overlapping and empty layers',async()=>{
  const data=[0x3142464c,7,3,60,0,64,0,0xff000000]
  for(let i=1;i<=64;i++){
    const start=data.length+5
    const runs=i===1?[0,7]:i===64?[3,6,3446,3447]:[]
    data.push(0xff000000+i,64,1,start,start+runs.length,...runs)
  }
  const bytes=new Uint8Array(Uint32Array.from(data).buffer)
  const p=await openProgram(life,bytes,undefined,{patches:true})
  const original=p.patch(0).rgba.slice()
  assert.deepEqual(p.foundation,{layers:64,skipBytes:bytes.length})
  assert.equal(p.copyVertices(64).length,0)
  const ids=p.copyFoundation()
  assert.deepEqual([...ids.slice(0,7)],[1,1,1,64,64,64,1])
  assert.equal(ids.at(-1),64)
  assert.deepEqual(Uint32Array.from(ids,id=>p.palette[id]),new Uint32Array(original.buffer))
  ids.fill(0)
  assert.equal(p.copyFoundation()[0],1)
  assert(p.patch(0).blocks.every(Boolean))
  const grounded=await openProgram(life,bytes,new Uint8Array(84).fill(255))
  assert.equal(grounded.copyFoundation(),null)
  assert.throws(()=>p.vertexPlan(65))
  assert.throws(()=>p.copyVertices(-1))
})

test('compact geometry preserves maximum pitch, last pixel and overlapping foreground order',async()=>{
  const last=1720*720
  const data=[0x3142464c,1720,720,60,1,3,0,0xff000000,2,1,0,
    0xff000011,64,1,16,18,0,1720,
    0xff110000,0,2,24,26,28,last-1720,last,last-1,last,
    0xff001100,64,1,33,35,last-1,last]
  const p=await openProgram(life,new Uint8Array(Uint32Array.from(data).buffer))
  assert.equal(p.foundation.layers,1)
  const vertices=p.copyVertices(1)
  assert.equal(vertices.length,3)
  assert.equal(vertices[0]>>>21,1720)
  assert.equal((vertices[0]>>>11)&1023,719)
  assert.equal(vertices[1]&2047,1719)
  for(const sample of [0,1]){
    const {commands}=p.spans(sample)
    const {offsets,bytes}=p.vertexPlan(1)
    assert.equal(bytes,12)
    const frame=Uint32Array.from(p.copyFoundation(),id=>p.palette[id])
    for(let i=1;i<3;i++){
      const index=(commands[3*i]*2+offsets[i])/4
      const bits=vertices[index]
      const x=bits&2047,y=(bits>>>11)&1023
      frame.fill(commands[3*i+2],y*1720+x,y*1720+x+(bits>>>21))
    }
    assert.deepEqual(frame,new Uint32Array(p.draw(sample).buffer))
  }
  const {instance:{exports:e}}=await WebAssembly.instantiate(life)
  const at=e.memory.grow(1)*65536
  const src=new Uint32Array(e.memory.buffer,at,2)
  for(const [a,b] of [[0,0],[20,10],[1719,1721],[last,last+1]]){
    src.set([a,b])
    assert.equal(e.program_vertices(at,2,at+8,1),0)
  }
})
