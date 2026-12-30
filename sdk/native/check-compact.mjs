import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {open} from '../core.mjs'
const read=path=>readFileSync(new URL(path,import.meta.url))
const indexed=read('../../web/runtime.wasm')
for(const file of ['../../blood-native/packs/demo.qfp.gz','../../experiments/longform/demo.qfp.gz','../../experiments/living/lifeblood/packs/north-mole.qfp.gz']){
  const input=read(file)
  const maxPixels=137*55
  const normal=await open(input,{indexed})
  const oracle=await normal.createRenderer()
  const scene=await open(input,{indexed,limits:{maxPixels}})
  const memory=scene.info.memory
  const views=[await scene.createRenderer()]
  const first=memory.linearBytes
  const q={sample:331n,outputWidth:137,outputHeight:55}
  const before=views[0].draw(q)
  for(let i=1;i<16;i++)views.push(await scene.createRenderer())
  const peak=memory.linearBytes
  assert.equal(memory.slots,16)
  assert.ok(peak>first)
  assert.ok(peak<normal.info.memory.linearBytes)
  assert.ok(peak-first<=15*(12*maxPixels+1024+64)+65536)
  assert.deepEqual(views[0].draw(q),before)
  for(let pass=0;pass<4;pass++){
    for(let i=0;i<16;i++){
      const request={...q,sample:BigInt(pass*67+i),viewport:{x:i*15,y:pass*8,width:1351,height:511}}
      const expected=oracle.draw(request)
      const actual=views[i].draw(request)
      assert.deepEqual(actual,expected)
    }
    for(let i=0;i<16;i+=2){
      views[i].close()
      views[i].close()
      assert.throws(()=>views[i].draw(q))
    }
    for(let i=0;i<16;i+=2)views[i]=await scene.createRenderer()
    assert.equal(memory.slots,16)
    assert.equal(memory.linearBytes,peak)
  }
  scene.close()
  await assert.rejects(scene.createRenderer())
  for(const view of views){
    assert.deepEqual(view.draw(q),before)
    view.close()
  }
  console.log({first,peak,views:memory.slots,full:normal.info.memory.linearBytes})
  oracle.close()
  normal.close()
}

// Cross every splittable chunk boundary with distinct values. Odd lengths
// deliberately misalign subsequent blocks. QFP1 is the independent oracle.
const words=(...items)=>Buffer.from(Uint32Array.from(items).buffer)
const header=words(0x31504651,1720,720,384,0,0)
const ramp=(size,f)=>Buffer.from(Uint32Array.from({length:size},(_,i)=>f(i)).buffer)
const n=65539,dict=ramp(256,i=>0xff000000+i)
const indices=Buffer.from(Uint8Array.from({length:n},(_,i)=>i%256))
const half=Buffer.from(Uint16Array.from({length:n},(_,i)=>i%65536).buffer)
const delta=ramp(n,i=>i?1:0xff000000)
const tail=ramp(1720*720-3*n,i=>0xffcccccc+i)
const commands=Buffer.alloc(384*4)
const raw=Buffer.concat([header,ramp(n,i=>0xff000000+i%256),ramp(n,i=>i%65536),
  ramp(n,i=>0xff000000+i),tail,commands])
const prefix=Buffer.concat([words(0x32504651,5,0,6),header,words(1,n),dict,indices,
  words(2,n),half,words(5,n)])
const packed=Buffer.concat([prefix,delta,words(0,tail.length/4+384),tail,commands])
const direct=await open(raw,{indexed}),staged=await open(packed,{indexed})
assert.equal(staged.info.memory.linearBytes,direct.info.memory.linearBytes)
const a=await direct.createRenderer(),b=await staged.createRenderer()
assert.ok(Buffer.from(a.draw({sample:0n})).equals(Buffer.from(b.draw({sample:0n}))))
a.close();b.close();direct.close();staged.close()
for(const value of [0,0xffffffff]){
  packed.writeUInt32LE(value,prefix.length+65536)
  await assert.rejects(open(packed,{indexed}),/Invalid QFP2 payload/)
}
