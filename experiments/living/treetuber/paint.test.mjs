import test from 'node:test'
import assert from 'node:assert/strict'
import {paint,W,H} from './paint.mjs'
import {initial,advance,demo,encode,decode} from './driver.mjs'

const cut={overlay:true,water:false,effects:false}
const base=initial()
const diff=(a,b)=>a.reduce((n,x,i)=>n+(x!==b[i]),0)
test('voice survives every backdrop, even with both effects disabled',()=>{
  for(const options of [{},cut,{overlay:true}]){
    const quiet=paint(base,options)
    const loud=paint({...base,voice:1},options)
    assert.ok(diff(quiet,loud)>150)
    assert.deepEqual(quiet.slice(0,205*W),loud.slice(0,205*W))
  }
})
test('alpha, pinned root band and silhouette across extremes',()=>{
  for(const mood of [0,.5,.9,1]){
    const center=paint({...base,mood},cut)
    for(const yaw of [-1,1]){
      const frame=paint({...base,mood,yaw,sway:yaw,tilt:yaw,breath:1},cut)
      assert.ok(diff(center,frame)>2000)
      for(let y=210;y<225;y++){
        const start=y*W+129
        assert.deepEqual(frame.slice(start,start+115),center.slice(start,start+115))
      }
      assert.equal(frame.length,W*H)
      assert.ok(frame.every((c,i)=>!c||((c>>>24)===255&&i%W>0&&i%W<W-1&&i>W&&i<228*W)))
    }
  }
})
test('out-of-order replay paints identical pixels for the same phase',()=>{
  const frames=[]
  let p=base
  for(let i=0;i<400;i++){
    p=advance(p,demo(p.time),.1)
    if(i%53===0)frames.push(p)
  }
  const copies=decode(encode(frames))
  const originals=frames.map(p=>paint(p))
  for(let i=frames.length-1;i>=0;i--)assert.deepEqual(paint(copies[i]),originals[i])
})
test('independent held smile, shock, visitor, shimmer and landing',()=>{
  const quiet=paint(base)
  for(const changes of [{bloom:1},{drop:.4},{bird:1},{glow:1,shimmer:.5}])
    assert.ok(diff(quiet,paint({...base,...changes}))>25)
  assert.ok(diff(paint({...base,bird:2}),paint({...base,bird:2,landing:.7}))>60)
})
