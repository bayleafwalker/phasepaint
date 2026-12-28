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
