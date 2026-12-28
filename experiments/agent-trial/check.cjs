'use strict'
const fs=require('node:fs'),assert=require('node:assert/strict')
const [, , task, filename]=process.argv
const mod=new WebAssembly.Module(fs.readFileSync(filename))
assert.deepEqual(WebAssembly.Module.imports(mod),[])
const api=new WebAssembly.Instance(mod).exports
api.__wasm_call_ctors?.()
const start=api.memory.grow(1)*65536
function blend(src,dst,a){
  let word=255*256**3
  for(const pow of [1,256,65536]){
    const s=Math.floor(src/pow)%256,d=Math.floor(dst/pow)%256
    word+=Math.round((s*a+d*(255-a))/255)*pow
  }
  return word
}
function run(size,offsets,keys,colors,step,inject){
  const words=(n,fn)=>Uint32Array.from({length:n},(_,i)=>fn(i))
  const pixels=words(size,i=>0xff000000|(Math.imul(i+1,0xface31)&0xffffff))
  const ramp=words(colors,i=>0xff000000|(Math.imul(i+21,0x96550d)&0xffffff))
  const slab=new Uint32Array(api.memory.buffer,start,256)
  slab.set(words(256,i=>i^0xdeadbeef))
  const args=[]
  let pos=7
  for(const a of [pixels,offsets,keys,ramp]){
    args.push(start+pos*4,a.length)
    slab.set(a,pos)
    pos+=a.length+7
  }
  const expected=slab.slice()
  const valid=keys.every(k=>k<colors)&&offsets.every(x=>x<size)
  if(task!=='validate')assert(valid)
  if(valid)keys.forEach((k,i)=>{
    const dest=7+offsets[i]
    if(task==='wrap')expected[dest]=ramp[Math.floor(k/16)*16+(k+step)%16]
    else if(task==='alpha')expected[dest]=blend(ramp[k],expected[dest],step)
    else expected[dest]=ramp[k]
  })
  api.cycle(...args,step)
  if(inject)inject(slab)
  for(let i=0;i<256;i++)if(slab[i]!==expected[i])
    assert.fail('mismatch at word '+i+' step '+step+' got '+slab[i]+' expected '+expected[i])
}
for(const index of [6,7,10,17]){
  assert.throws(()=>run(3,[0],[15],16,1,a=>a[index]^=1),/mismatch/)
}
const steps=task==='alpha'?Array.from({length:256},(_,i)=>i):[0,1,7,15,16,31,255,0xffffffff]
let count=0
for(const step of steps){
  run(0,[],[],0,step)
  run(8,[0,7,0,3,7],[15,16,31,32,47],48,step)
  run(32,Array.from({length:32},(_,i)=>31-i),Array.from({length:32},(_,i)=>i),32,step)
  count+=3
}
if(task==='validate'){
  for(const invalid of [8,0xffffffff]){
    run(8,[1,invalid],[0,2],8,0)
    run(8,[1,0],[0,invalid],8,0)
    count+=2
  }
  run(0,[0],[0],1,0)
  run(1,[0],[0],0,0)
  assert.throws(()=>run(2,[0,2],[0,0],1,0,a=>a[7]^=1),/mismatch/)
  count+=2
}
console.log(count+' cases passed')
