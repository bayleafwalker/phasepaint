import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {openEdition} from '../request.mjs'

const bin=process.env.PP_CHECK_DIR??'out'
const indexed=readFileSync('../../web/runtime.wasm')
const file=process.argv[2]+'/time.qfp',pr=process.argv[2]+'/time.pr'
const area=1720*720,max=2n**64n-1n
const clocks=[[29,1,7,9],[41,40,0,7],[37,19,6,23],[17,0,5,4],[113,3,111,12],
  [5,4,0,384],[4294967295,1,17,9],[4294967295,4294967294,1,384],[99,20,0,1]]
const words=(...values)=>Buffer.from(Uint32Array.from(values).buffer)
const base=Buffer.alloc(4*area,words(0xff223344))
const schedule=Array.from({length:384},(_,i)=>Math.floor(i/31)%16)
const ink=k=>0xff00ff00+k
const ramp=Array.from({length:16},(_,i)=>ink(i))
const track=x=>words(1,16,1,x,0,...ramp,...schedule)
const raw=Buffer.concat([words(0x31504651,1720,720,384,clocks.length,0),base,
  ...clocks.map((_,i)=>track(i*64)),Buffer.alloc(384*4),words(0x3130464c,144,...clocks.flat())])
const scene=await openEdition(raw,{indexed,limits:{maxPixels:1}}),r=await scene.createRenderer()
writeFileSync(file,raw)
function reference(i,t){
  const [m,s,o,count]=clocks[i].map(BigInt)
  const slot=((t*s+o)%m)*count/m
  return ink(schedule[Number(slot*384n/count)])
}
// Exercise the palette supplied to WebGL without a graphics context.
const e=(await WebAssembly.instantiate(indexed)).instance.exports
e.__wasm_call_ctors()
const alloc=(count,stride=4)=>[e.blood_alloc(count*stride,16),count]
const data=alloc(raw.length/4),table=alloc(e.layout(),8),plate=alloc(area),colors=alloc(4096*clocks.length)
new Uint8Array(e.memory.buffer,data[0],raw.length).set(raw)
assert.equal(e.prepare(...data,...table,...plate),2)
const palette=new Uint32Array(e.memory.buffer,colors[0],colors[1])
let probes=0,transitions=0
for(const sample of [...Array.from({length:384},(_,j)=>BigInt(j)),2n**53n+9n,max-1000n,max-1n,max]){
  e.inks(...data,...table,...colors,sample)
  for(let i=0;i<clocks.length;i++){
    const request={sample,viewport:{x:i*64,y:0,width:1,height:1}}
    const expected=reference(i,sample)
    assert.equal(palette[i*4096],expected)
    assert.equal(Buffer.from(r.draw(request)).readUInt32LE(),expected)
    const wake=r.nextChange(request)
    if(wake!==null)assert.ok(wake>sample&&wake<=max)
    const bound=wake??max+1n
    for(let t=sample+1n;t<bound&&t<=sample+113n;t++){
      assert.equal(reference(i,t),expected)
      transitions++
    }
    if(i===3||i===8)assert.equal(wake,null)
    if(sample===0n||sample===max-1000n){
      const saved=scene.save(request)
      writeFileSync(pr,saved)
      const n=spawnSync(bin+'/check-request',[file,pr])
      assert.equal(n.status,0,n.stderr.toString())
      assert.equal(n.stdout.readUInt32LE(saved.length),expected)
      const dt=(wake??sample)-sample
      assert.equal(n.stderr.toString().trim(),dt+' '+dt)
    }
    probes++
  }
}
assert.equal(r.nextChange({outputWidth:1,viewport:{x:1400,y:0,width:12,height:1}}),null)
r.close();scene.close()

// A moving plate pixel is outside the viewport. A LIFT run reads it,
// even while a neighbouring overlapping run has zero displacement.
const shifts=Array.from({length:384},(_,i)=>i<64||i>=320?0:100)
const below=1720*48
const sprites=Array.from({length:384},(_,i)=>i===150?words(1,0,320,48,255):words(0))
const lift=Buffer.concat([words(0x31504651,1720,720,384,1,1),base,track(100),
  words(1,1,0xff123456),...sprites,
  words(0x5446494c,4096,5,...shifts,...Array(384).fill(0),...Array(384).fill(100-below)),
  Buffer.alloc(4092*384*4),words(...Array(384).fill(100),
    0,1,0,0,1,1,below,1,2,below+160,1,4095,below+320,1,4095)])
const lake=await openEdition(lift,{indexed,limits:{maxPixels:1}}),detail=await lake.createRenderer()
writeFileSync(file,lift)
assert.equal(lake.info.cost.maxWakeEdges,4098*384)
assert.equal(lake.info.cost.maxWakeSpans,385*30+5)
let displacements=0
for(const [x,y,value] of [
  [0,0,i=>shifts[i]?ink(schedule[i]):0xff223344],
  [0,48,i=>ink(schedule[i])],
  [160,48,()=>0xff223344],
  [320,48,i=>i===150?0xff123456:0xff223344]
]){
  for(const sample of [...Array.from({length:384},(_,i)=>BigInt(i)),max-1n,max]){
    const q={sample,viewport:{x,y,width:1,height:1}}
    const expected=value(Number(sample%384n))
    let next=null
    for(let d=1n;d<384n&&sample+d<=max;d++){
      if(value(Number((sample+d)%384n))!==expected){next=sample+d;break}
    }
    assert.equal(Buffer.from(detail.draw(q)).readUInt32LE(),expected)
    assert.equal(detail.nextChange(q),next)
    if([0n,63n,149n,150n,383n,max-1n,max].includes(sample)){
      const saved=lake.save(q)
      writeFileSync(pr,saved)
      const n=spawnSync(bin+'/check-request',[file,pr])
      assert.equal(n.status,0,n.stderr.toString())
      assert.equal(n.stdout.readUInt32LE(saved.length),expected)
      const dt=(next??sample)-sample
      assert.equal(n.stderr.toString().trim(),dt+' '+dt)
    }
    displacements++
  }
}
detail.close();lake.close()
console.log({probes,transitions,displacements})

// Both sprites and overlapping runs force the canvas adapter to use CPU
// composition. A failed GPU atlas has already overwritten both surfaces.
const overlap=Buffer.concat([words(0x31504651,1720,720,384,1,0),base,track(100),
  Buffer.alloc(384*4),words(0x5446494c,2,2,...shifts,...Array(384).fill(0),
    0,1,0,0,1,1)])
for(const input of [lift,overlap]){
  const scene=await openEdition(input,{indexed,indexedScanout:async()=>assert.fail})
  const canvas={width:1720,height:720,getContext(kind){
    assert.equal(kind,'2d')
    return {
      createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
      putImageData(){},
    }
  }}
  const cpu=await scene.createRenderer({canvas})
  for(const [w,h,sample] of [[1720,720,150],[1,1,320],[137,55,64],[1720,720,64]]){
    canvas.width=w;canvas.height=h
    const viewport={x:0,y:0,width:w,height:h}
    const pixels=Buffer.from(cpu.draw({sample,viewport}))
    assert.equal(pixels.readUInt32LE(0),shifts[sample]?ink(schedule[sample]):0xff223344)
    if(w===1720){
      assert.equal(pixels.readUInt32LE(4),0xff223344)
      const sprite=input===lift&&sample===150
      assert.equal(pixels.readUInt32LE(4*(below+320)),sprite?0xff123456:0xff223344)
    }
  }
  cpu.close()
  scene.close()
}
