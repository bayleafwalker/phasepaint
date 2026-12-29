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
