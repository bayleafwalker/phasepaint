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
test('isolated water alpha carries its own color across backing plates',()=>{
  const pose={...base,voice:.8,glow:.7,shimmer:.5}
  const first=paint(pose,{overlay:true,water:true,effects:true})
  const second=paint(pose,{overlay:true,water:true,effects:true})
  assert.deepEqual(first,second)
  let partial=0
  for(let i=0;i<first.length;i++){
    const alpha=first[i]>>>24
    if(alpha>0&&alpha<255){
      partial++
      assert.ok(i%W>=100&&i%W<270&&Math.floor(i/W)>=218,
        'partial alpha belongs to the root reflection')
      const r=first[i]&255,g=first[i]>>>8&255,b=first[i]>>>16&255
      for(const plate of [0,255]){
        const out=[r,g,b].map(channel=>Math.round(channel*alpha/255+plate*(1-alpha/255)))
        assert.ok(out.every(channel=>channel>=0&&channel<=255))
      }
    }
  }
  assert.ok(partial>100,'water reflection has real fractional coverage')
  assert.equal(first[0],0,'portrait corners stay transparent')
})
test('seasonal atmosphere turns from dusk to dawn without touching the cutout',()=>{
  const scene=(time,mood)=>paint({...base,time,mood,wind:0})
  const springDusk=scene(0,0),springDawn=scene(72,0)
  const autumnDusk=scene(0,.5)
  const winterDusk=scene(0,1),winterDawn=scene(72,1)
  const skyEnd=218*W
  assert.ok(diff(springDusk.slice(0,205*W),autumnDusk.slice(0,205*W))>10_000,
    'spring and autumn use distinct canopy colors')
  assert.ok(diff(springDusk.slice(0,skyEnd),springDawn.slice(0,skyEnd))>20_000,
    'dawn moves the sky and horizon colors')
  assert.ok(diff(springDusk.slice(0,skyEnd),winterDusk.slice(0,skyEnd))>20_000,
    'winter cools the atmosphere')
  assert.ok(diff(springDusk.slice(skyEnd),springDawn.slice(skyEnd))>10_000,
    'water follows the daylight color')
  assert.ok(diff(springDusk.slice(skyEnd),winterDusk.slice(skyEnd))>10_000,
    'winter changes the water color')
  assert.deepEqual(paint({...base,time:0,wind:0},{overlay:true}),
    paint({...base,time:72,wind:0},{overlay:true}),
    'transparent avatar stays independent of background lighting')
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
  const startled=paint({...base,shock:.72,time:.4},{overlay:true,water:false,effects:false})
  const still=paint({...base,time:.4},{overlay:true,water:false,effects:false})
  assert.ok(diff(startled,still)>100,'surprise reaches the connected canopy without ambient effects')
  for(let y=210;y<225;y++){
    const start=y*W+129
    assert.deepEqual(startled.slice(start,start+115),still.slice(start,start+115),
      'recoil keeps trunk roots pinned')
  }
})

test('wind and asynchronous leaf fall make smooth reproducible strips',()=>{
  const gusts=Array.from({length:30},(_,i)=>{
    const f=i/29
    return paint({...base,sway:f,yaw:.4*Math.sin(f*3),tilt:.35,wind:f*2.9,drop:1},
      {overlay:true,water:false,effects:false})
  })
  for(let i=0;i<gusts.length;i++){
    const f=i/29
    assert.deepEqual(paint({...base,sway:f,yaw:.4*Math.sin(f*3),tilt:.35,wind:f*2.9,drop:1},
      {overlay:true,water:false,effects:false}),gusts[i])
  }
  const swayChanges=gusts.slice(1).map((frame,i)=>diff(frame,gusts[i]))
  assert.ok(swayChanges.every(n=>n>0&&n<20_000),'gust should move without a full-frame jump')

  const steps=Array.from({length:30},(_,i)=>paint({
    ...base,drop:i/30,wind:2,shock:1,sway:.65,yaw:.3,tilt:.2
  },{overlay:true,water:false,effects:true}))
  for(let i=0;i<steps.length;i++)
    assert.deepEqual(paint({...base,drop:i/30,wind:2,shock:1,sway:.65,yaw:.3,tilt:.2},
      {overlay:true,water:false,effects:true}),steps[i])
  const changes=steps.slice(1).map((frame,i)=>diff(frame,steps[i]))
  assert.ok(changes.some(n=>n>20),'fall should advance through the strip')
  assert.ok(changes.every(n=>n<600),'fall should not jump across the portrait')
  assert.ok(new Set(changes).size>4,'leaves should release and descend at different rates')
})

// A single isolated dry tree should form one eight-connected pixel island.
// This catches both detached winter blossom clusters and misplaced perches.
function connected(pixels){
  const stack=[pixels.findIndex(Boolean)]
  while(stack.length){
    const j=stack.pop()
    if(!pixels[j])continue
    pixels[j]=0
    for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++){
      const n=j+x+y*W
      if(pixels[n])stack.push(n)
    }
  }
  return !pixels.some(Boolean)
}
test('dry silhouette includes every bloom and settled visitor',()=>{
  const broken=paint(base,cut)
  broken[5*W+5]=0xffffffff
  assert.equal(connected(broken),false)
  for(const mood of [0,.5,.75,.9,.98,1])for(const bird of [1,2,3,4]){
    const yaw=bird%2?1:-1,tilt=bird<3?1:-1
    const pose={...base,mood,bird,bloom:1,yaw,tilt,sway:-yaw,wind:bird}
    assert.ok(connected(paint(pose,cut)),JSON.stringify(pose))
  }
})
