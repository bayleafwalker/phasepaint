import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {encodeTrack,openTrack} from './schedule.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const max=(1n<<64n)-1n
const model={width:3,height:2,hz:60,background:0xff302010,ink:0xff665544}
const keys=[[0,[]],[2,[1,3]],[3,[1720,1723]],[max,[0,1]]]
const bytes=()=>encodeTrack(model,keys)
test('closed start, exclusive end, held final, caller writes cannot mutate track',async()=>{
  const wire=bytes(),t=openTrack(wire,{pageBytes:76})
  wire.fill(0)
  assert.equal(t.info.pages,3)
  assert.equal(t.nextChange(0),2n)
  assert.equal(t.nextChange(2n),3n)
  assert.equal(t.nextChange(max-1n),max)
  assert.equal(t.nextChange(max),null)
  for(const n of [-1,2.5,2**53,max+1n,null])assert.throws(()=>t.locate(n))
  const r=t.renderer(life)
  for(const [sample,index] of [[max,3],[2n,1],[max-1n,2],[0n,0],[1n,0],[3n,2]]){
    const rgba=await r.draw(sample)
    const expected=[[],[1,2],[3,4,5],[0]][index]
    for(let i=0;i<6;i++)assert.equal(rgba[i*4],expected.includes(i)?0x44:0x10)
    assert.equal(t.locate(sample).index,index)
  }
  const pending=r.draw(0)
  await assert.rejects(r.draw(0),/busy/)
  await pending
  r.close()
  await assert.rejects(r.draw(2),/closed/)
})
test('reject corruption including unreachable poses and truncation',()=>{
  const wire=bytes()
  for(let n=0;n<wire.length;n++)assert.throws(()=>openTrack(wire.slice(0,n)))
  for(const [at,value] of [[0,0],[1,1721],[2,721],[3,1001],[4,0],[5,0],[6,0xffffffff],[7,1],
                            [8,1],[10,100],[11,0],[13,1],[14,2],[16,7],[wire.length/4-1,4]]){
    const b=bytes()
    new DataView(b.buffer).setUint32(at*4,value,true)
    assert.throws(()=>openTrack(b),'word '+at)
  }
  assert.throws(()=>openTrack(new Uint8Array([...wire,0,0,0,0])))
  assert.throws(()=>openTrack(wire,{maxBytes:wire.length-1}))
  assert.throws(()=>openTrack(wire,{pageBytes:71}))
  assert.throws(()=>openTrack(wire,{maxKeys:3}))
  assert.throws(()=>openTrack(wire,{maxWrites:2}))
  for(const spans of [[0,4],[1,3,2,3],[-1,0],[0],[0,2**32],[0,0],[3440,3441]])
    assert.throws(()=>encodeTrack(model,[[0,spans]]))
  assert.throws(()=>encodeTrack(model,[[0,[]],[0,[]]]))
  assert.throws(()=>encodeTrack({...model,width:2**32+1},keys))
})
test('memory and write budgets split pages independently of pose count',async()=>{
  const keys=[[0,[0,3]],[1,[0,3]],[2,[1720,1723]]]
  for(const policy of [{pageKeys:1},{maxWrites:5},{pageBytes:72}]){
    const t=openTrack(encodeTrack(model,keys),policy)
    assert.equal(t.info.pages,3)
    const r=t.renderer(life)
    const dst=new Uint8Array(24)
    assert.equal(await r.draw(2,dst),dst)
    assert.equal(dst[3*4],0x44)
    r.close()
  }
  const t=openTrack(bytes())
  for(const page of [-1,1,1.5,NaN])assert.throws(()=>t.program(page))
  for(const policy of [{pageBytes:0},{pageKeys:4097},{maxKeys:NaN},{maxWrites:64000001}])
    assert.throws(()=>openTrack(bytes(),policy))
})
test('overlap, duplicate boundary, maximum pitch and last pixel',async()=>{
  const a=719*1720+1719
  const scene={...model,width:1720,height:720,hz:1000}
  const keys=[[0,[]],[max,[a-1,a,a,a+1]]]
  const t=openTrack(encodeTrack(scene,keys))
  const r=t.renderer(life)
  assert.equal((await r.draw(max))[a*4],0x44)
  assert.equal((await r.draw(max-1n))[a*4],0x10)
  r.close()
  assert.throws(()=>encodeTrack(scene,[[0,[a,a+2]]]))
  assert.throws(()=>encodeTrack(scene,[[0,[1719,1721]]]))
  assert.throws(()=>encodeTrack(scene,[[0,[]],[max,[]],[max,[]]]))
})
test('page index grows through multiple resizes without stale boundaries',()=>{
  const keys=Array.from({length:4099},(_,i)=>[i*13,[]])
  const t=openTrack(encodeTrack(model,keys),{pageKeys:1})
  assert.equal(t.info.pages,keys.length)
  for(const [index,[time]] of keys.entries()){
    assert.deepEqual(t.locate(time+12),{index,page:index,slot:0})
    assert.equal(t.program(index).length,64)
  }
})
test('maximum key count directly through wire data, no million-element object graph',()=>{
  const count=1048576
  const wire=new Uint8Array(32+12*count),w=new DataView(wire.buffer)
  ;[0x31545053,1,1,60,0xff000000,0xffffffff,count,0].forEach((v,i)=>w.setUint32(i*4,v,true))
  for(let i=0;i<count;i++){
    w.setUint32(32+i*12,i,true)
    w.setUint32(40+i*12,wire.length/4,true)
  }
  const track=openTrack(wire)
  assert.equal(track.info.pages,256)
  assert.equal(track.locate(max).index,count-1)
  assert.equal(track.nextChange(count-2),BigInt(count-1))
  assert.equal(track.nextChange(count-1),null)
  w.setUint32(24,count+1,true)
  assert.throws(()=>openTrack(wire),/key count/)
})
