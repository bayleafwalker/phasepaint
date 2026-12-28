const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const read=file=>fs.readFileSync(file,'utf8')
function check(source) {
  const box={}
  vm.runInNewContext(source,box)
  const {transition,running}=box
  const request={},other={}
  let count=0
  for(const status of ['ready','failed','loading'])
  for(const paused of [true,false])
  for(const visible of [true,false])
  for(const hidden of [true,false])
  for(let tick=0;tick<384;tick++) {
    const s=Object.freeze({status,paused,visible,hidden,tick,request})
    const live=status==='ready' && !paused && visible && !hidden
    assert.equal(running(s),live)
    function expect(event,value,changes) {
      const result=transition(s,event,value)
      assert.deepStrictEqual({...result},{...s,...changes})
      assert.equal(result.request,changes.request??request)
      count++
    }
    expect('tick',null,{tick:live?(tick===383?0:tick+1):tick})
    expect('request',other,{request:other,status:'loading'})
    expect('fault',null,{status:'failed'})
    for(const result of ['ready','failed']){
      expect(result,other,{})
      expect(result,request,status==='loading'?{status:result}:{})
    }
    for(const b of [true,false]){
      expect('pause',b,{paused:b})
      expect('view',b,{visible:b})
      expect('hide',b,{hidden:b})
    }
  }
  assert.throws(()=>transition({},'skip'),/Unknown/)
  return count
}
const source=read('player.js')
assert.throws(()=>check(source.replace('!s.paused','s.paused')),assert.AssertionError)
assert.throws(()=>check(source.replace('value===s.request','true')),assert.AssertionError)
console.log(check(source),'reducer edges')
const box={}
vm.runInNewContext(read('wasm.js'),box)
const p={x:1718,y:719,image:{width:2,height:1},buffers:[[0,0],[0,1],[0,15],Array(16)]}
const bad=[
 {...p,x:1719},{...p,y:-1},{...p,x:.5},{...p,image:{width:1,height:1}},
 ...[[[1,0],[0,1],16],[[0,2],[0,0],16],[[0,0],[1,1],16],[[1],[16],16],
     [[0],[1],15],[[0],[0],4112],[[],[],16],[[0],[],16]].map(([a,b,n])=>({...p,buffers:[[0,0],a,b,Array(n)]}))
]
for(const b of bad)assert.throws(()=>box.validate([b]),/Invalid|bounds/)
assert.throws(()=>box.validate([p,p]),/overlap/)
box.validate([p])
console.log('invalid layouts rejected')

// Compare both rounding stages with the division-based oracle, including
// clipped edges. Every possible source alpha and opacity pair occurs.
vm.runInNewContext(read('palette.js'),box)
const src={width:258,height:1,data:new Uint8ClampedArray(258*4)}
for(let i=0;i<256;i++)src.data.set([i,255-i,77,i],(i+1)*4)
for(let opacity=0;opacity<=255;opacity++){
  const dst={width:256,height:1,data:new Uint8ClampedArray(1024)}
  for(let i=0;i<256;i++)dst.data.set([255-i,i,10,255],i*4)
  box.blendAt(dst,src,-1,0,opacity)
  for(let i=0;i<256;i++){
    const k=Math.round(i*opacity/255)
    for(const [channel,old] of [255-i,i,10].entries())
      assert.equal(dst.data[i*4+channel],Math.round((src.data[(i+1)*4+channel]*k+old*(255-k))/255))
    assert.equal(dst.data[i*4+3],255)
  }
}
for(let n=0;n<=65025;n++)assert.equal(((n+128)*257)>>>16,Math.round(n/255))
console.log('Rounded blend, alpha, opacity and clipping checks passed')

// A replacement ink can erase baked-in light without spending a palette
// bank for every source colour. Different materials still get separate banks.
function replacement(source){
  const host={Uint8ClampedArray,Uint32Array}
  vm.runInNewContext(source,host)
  let ramps
  host.validate=ps=>{ramps=ps[0].buffers[3].length}
  host.bind=()=>{}
  const colors=new Uint8ClampedArray([65,1,2,255,90,3,4,255,65,1,2,255])
  const surface={getImageData:()=>({data:colors,width:3,height:1}),putImageData(){}}
  host.score=(ctx,id,patch)=>patch([0,0,3,1],16,x=>[0,x===2?2:1,0],
    (r,g,b,p,k)=>[k,30,40])
  host.compile(surface,'sample',{})(0)
  assert.equal(ramps,32)
  assert.deepEqual([...colors],[1,30,40,255,1,30,40,255,2,30,40,255])
}
const paletteSource=read('palette.js')
assert.throws(()=>replacement(paletteSource.replace('hit[2]??','')),assert.AssertionError)
replacement(paletteSource)
