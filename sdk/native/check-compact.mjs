import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {open} from '../core.mjs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {packMedia,readDirectory,openMedia} from '../media/index.mjs'
const bin=process.env.PP_CHECK_DIR??fileURLToPath(new URL('./out',import.meta.url))
const read=path=>readFileSync(new URL(path,import.meta.url))
const indexed=read('../../web/runtime.wasm')
for(const file of ['../../blood-native/packs/demo.qfp.gz','../../experiments/longform/demo.qfp.gz','../../experiments/living/lifeblood/packs/north-mole.qfp.gz']){
  const input=read(file)
  const maxPixels=137*55
  const normal=await open(input,{indexed})
  const oracle=await normal.createRenderer()
  // The CLI chooses its compact grid from a saved camera and destination.
  // Compare a full ultrawide output against general Wasm on all three packs.
  const viewport={x:697,y:303,width:137,height:55}
  const large=oracle.draw({sample:617n,viewport,outputWidth:3440,outputHeight:1440})
  const enlarged=spawnSync(join(bin,'mole'),[fileURLToPath(new URL(file,import.meta.url)),
    '617','697','303','137','55','3440','1440'],{maxBuffer:large.byteLength+65536})
  assert.equal(enlarged.status,0,enlarged.stderr?.toString())
  assert.ok(enlarged.stdout.equals(new Uint8Array(large.buffer,large.byteOffset,large.byteLength)),'native magnification differs from general Wasm')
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
const firstFrame=Buffer.from(a.draw({sample:0n}))
assert.ok(firstFrame.equals(Buffer.from(b.draw({sample:0n}))))
const expected=firstFrame
// This fixture has no tracks. Compare the very first full frame directly
// with the authored plate, including after overwriting scratch with keys.
const plate=raw.subarray(header.length,header.length+1720*720*4)
assert.ok(expected.equals(plate))
b.draw({sample:7n,outputWidth:64,outputHeight:32})
assert.ok(Buffer.from(b.draw({sample:9n})).equals(plate))
function native(input,valid,expanded){
  const dir=mkdtempSync(join(tmpdir(),'pp-chunk-'))
  try{
    const path=join(dir,'input')
    writeFileSync(path,input)
    if(expanded){
      const probe=spawnSync(join(bin,'check-media'),
        [path,String(expanded)])
      assert.equal(probe.status,0,probe.stderr?.toString())
    }
    const {status,stdout,stderr}=spawnSync(join(bin,'mole'),
      [path,'0'],{maxBuffer:expected.length+1024})
    assert.equal(status,valid?0:1,stderr?.toString())
    if(valid)assert.ok(expected.equals(stdout),'native chunk pixels differ')
    else assert.equal(stdout.length,0)
  }finally{rmSync(dir,{recursive:true,force:true})}
}
const hinted=await packMedia(gzipSync(packed),{},{indexedHint:true})
const [,body]=readDirectory(hinted.subarray(0,48),hinted.length)
const sized=Buffer.from(hinted.subarray(body.offset))
assert.ok(gunzipSync(sized).equals(packed))
assert.ok(packed.equals((await openMedia(hinted)).bytes))
assert.equal(sized.readUInt32LE(20),raw.length/4)
await assert.rejects(packMedia(gzipSync(raw),{},{indexedHint:true}),/QFP2/)
await assert.rejects(open(hinted,{indexed,limits:{maxDecodedBytes:raw.length-1}}),/expansion/)
await assert.rejects(open(hinted,{indexed,limits:{maxWidth:100}}),/World/)
for(const [input,passes] of [[gzipSync(raw),1],[gzipSync(packed),2],[hinted,1]]){
  native(input,true,passes===2||input===hinted?raw.length:undefined)
  const copy=Buffer.from(input)
  const pending=open(copy,{indexed})
  copy.fill(0)
  const scene=await pending
  assert.equal(scene.info.memory.inflatePasses,passes)
  assert.equal(scene.info.memory.programBytes,raw.length)
  const views=await Promise.all([scene.createRenderer(),scene.createRenderer()])
  scene.close()
  for(const view of views){
    assert.ok(expected.equals(Buffer.from(view.draw({sample:0n}))))
    view.close()
  }
}
for(const words of [0,0xffffffff,raw.length/4-1,raw.length/4+1]){
  const altered=Buffer.from(sized)
  altered.writeUInt32LE(words,20)
  native(altered,true,raw.length)
  let calls=0
  const scene=await open(altered,{indexed:()=>{calls++;return indexed}})
  assert.equal(calls,1)
  assert.equal(scene.info.memory.inflatePasses,2)
  const view=await scene.createRenderer()
  assert.ok(expected.equals(Buffer.from(view.draw({sample:0n}))))
  view.close()
  scene.close()
}
for(const offset of [sized.length-8,sized.length-4]){
  const corrupt=Buffer.from(sized)
  corrupt[offset]^=1
  native(corrupt,false)
  await assert.rejects(open(corrupt,{indexed}))
}
await assert.rejects(open(gzipSync(Buffer.concat([packed,words(0)])),{indexed}))
for(const invalid of [packed.subarray(0,-1),Buffer.concat([packed,words(0)]),
  Buffer.concat([words(0x32504651,1,3,3*2049),Buffer.alloc(3*2049*4)]),
  Buffer.concat([words(0x32504651,1,0,8388609),header])]){
  native(gzipSync(invalid),false)
}
native(Buffer.concat([sized,sized]),false)
native(gzipSync(raw.subarray(0,-1)),false)
a.close();b.close();direct.close();staged.close()
for(const value of [0,0xffffffff]){
  packed.writeUInt32LE(value,prefix.length+65536)
  native(gzipSync(packed),false)
  await assert.rejects(open(packed,{indexed}),/Invalid QFP2 payload/)
  await assert.rejects(open(gzipSync(packed),{indexed}),/Invalid QFP2 payload/)
}

// Every 10-bit occupancy mask, with all ordered pairs of reads within
// that group. Derive expected ink from the mask, independent of lookup,
// prior addresses and displacement. Each half fits compact scratch.
{
  const dir=mkdtempSync(join(tmpdir(),'pp-address-'))
  const media=join(dir,'pairs.qfp')
  const locations=Array.from({length:64},()=>[])
  const code=(mask,slot)=>0xff100000+(mask>>4)*256+slot
  const address=mask=>Math.floor(mask/8)*1720+(mask%8)*200
  for(let mask=0;mask<1024;mask++){
    for(let i=0;i<10;i++)if(mask&(1<<i))locations[mask>>4].push(address(mask)+i)
  }
  const tracks=locations.map((cells,t)=>Buffer.concat([words(cells.length,16,1),
    words(...cells),words(...cells.map(p=>p%1720%200)),ramp(16,i=>code(t*16,i)),commands]))
  const slot=i=>i%2?Math.floor(i/2)%10:Math.floor(i/20)
  const data=Buffer.concat([words(0x31504651,1720,720,384,64,0),
    ramp(1720*720,()=>0xff000000),...tracks,commands,words(0x5446494c,200,1024*200),
    ramp(200*384,k=>{const i=Math.floor(k/384);return slot(i)-i}),
    ramp(1024*200*3,k=>{
      const i=Math.floor(k/3)%200
      return k%3===0?address(Math.floor(k/600))+i:k%3===1?1:i
    })])
  const scene=await open(data,{indexed,limits:{maxPixels:1600*64}})
  const view=await scene.createRenderer()
  try{
    writeFileSync(media,data)
    for(const y of [0,64,0]){
      const expected=ramp(1600*64,i=>{
        const mask=8*y+Math.floor(i/200),bit=slot(i%200)
        return mask&(1<<bit)?code(mask,bit):0xff000000
      })
      const q={sample:0n,viewport:{x:0,y,width:1600,height:64},outputWidth:1600,outputHeight:64}
      const actual=Buffer.from(view.draw(q))
      if(process.env.PP_LOOKUP_FAULT==='1')actual[80]^=1
      assert.ok(actual.equals(expected),'Wasm ordered pairs at '+y)
      const native=spawnSync(bin+'/mole',[media,'0','0',String(y),'1600','64','1600','64'])
      assert.equal(native.status,0,native.stderr.toString())
      assert.ok(native.stdout.equals(expected),'Native ordered pairs at '+y)
    }
    console.log('Compact lookup matched all 102,400 mask and address pairs')
  }finally{view.close();scene.close();rmSync(dir,{recursive:true,force:true})}
}
