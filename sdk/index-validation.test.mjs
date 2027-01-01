import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const area=1720*720
for(const file of ['runtime','runtime-fast']){
  test(file+' reuses one index across maximum LIFT groups and clipped sprites',async()=>{
    const binary=readFileSync(new URL('../web/'+file+'.wasm',import.meta.url))
    const {instance:{exports:e}}=await WebAssembly.instantiate(binary)
    e.__wasm_call_ctors()
    const n=Number(e.q_layout())
    const groups=4096, offset=6+area+5+384+4, last=offset+3+groups*384
    const words=last+3
    const [data,table,cost,source,frame]=[4*words,8*n,32,4*area,4*area].map(size=>e.blood_alloc(size,16))
    const memory=e.memory.buffer
    const pack=new Uint32Array(memory,data,words)
    pack.set([0x31504651,1720,720,384,0,1])
    pack.fill(0xff001122,6,6+area)
    pack[6]=0xffaabbcc
    pack.set([3,1,0,0xff123456,0,1,0,4,0,255],6+area)
    pack.set([0x5446494c,groups,1],offset)
    pack.set([1720,1,groups-1],last)
    const validate=()=>e.q_index(data,words,table,n,cost,4)
    for(const shift of [0x80000000,0x7fffffff,-1721,-1,area-1720]){
      pack[last-1]=shift
      assert.equal(validate(),0)
    }
    for(let i=0;i<8;i++){
      pack[last-1]=-1720
      assert.equal(validate(),12)
      assert.equal(e.memory.buffer,memory)
      assert.equal(e.q_draw(data,words,table,n,source,area,frame,area,383n),1)
      const pixels=new Uint32Array(memory,frame,area)
      assert.equal(pixels[1720],0xffaabbcc)
      assert.equal(e.q_draw(data,words,table,n,source,area,frame,area,0n),1)
      assert.deepEqual([...pixels.slice(4,7)],[0xff001122,0xff123456,0xff001122])
      assert.equal(pixels[1720],0xff001122)
      pack[last-1]=1720*719
      assert.equal(validate(),0)
    }
  })
}
