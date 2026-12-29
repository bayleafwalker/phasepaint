import test from 'node:test'
import assert from 'node:assert/strict'
import {gradient,pathField} from './gradient.mjs'

test('arc length follows the bank, independent of vertex spacing',()=>{
  const {along,length}=pathField(16,12,[[1,1],[9,1],[9,5]],1,false)
  assert.equal(length,12)
  assert.equal(along[16+1],0)
  assert.equal(along[16+9],8/12)
  assert.equal(along[16*4+10],11/12)
  assert.equal(along[16*5+9],1)
  assert.equal(along[16*6+5],-1)
  const crossing=pathField(7,7,[[0,0],[6,6],[0,6],[6,0]],0,false)
  assert.ok(crossing.along[24]<.5)
})

test('bounded strip scan agrees with exhaustive segment projection',()=>{
  const width=31,height=19
  let seed=9031
  const next=n=>(seed=(1664525*seed+1013904223)>>>0)%n
  for(let trial=0;trial<40;trial++){
    const radius=trial%6
    const knots=Array.from({length:6},()=>[next(width),next(height)])
    const {along,length,points}=pathField(width,height,knots,radius,trial%2===0)
    for(let i=0;i<along.length;i++){
      const x=i%width,y=Math.floor(i/width)
      let best=Infinity,at=-1,prefix=0
      for(let j=1;j<points.length;j++){
        const [a,b]=points[j-1],u=points[j][0]-a,v=points[j][1]-b
        const norm=u*u+v*v
        if(!norm)continue
        const t=Math.max(0,Math.min(1,((x-a)*u+(y-b)*v)/norm))
        const dist=(x-a-u*t)**2+(y-b-v*t)**2
        if(dist<best&&dist<=(radius+.5)**2){
          best=dist
          at=(prefix+t*Math.sqrt(norm))/length
        }
        prefix+=Math.sqrt(norm)
      }
      assert.ok(Math.abs(along[i]-at)<1e-10,'trial '+trial+' pixel '+i)
    }
  }
})

test('selection, independent marks, cap ownership, locks and negative turns',()=>{
  const array=()=>new Uint8Array(18)
  const maps={phase:array(),motion:array(),lock:array(),cap:array()}
  const edits={phase:array(),motion:array(),cap:array()}
  const selection=array().fill(1)
  selection[0]=0
  maps.lock[1]=255
  edits.phase[2]=1
  maps.phase[2]=7
  edits.motion[3]=1
  const base={width:9,height:2,knots:[[0,0],[8,0]],radius:0,rounded:true,start:0,end:0,
    maps,edits,selection,key:'phase'}
  const original=structuredClone(base)
  const result=gradient({...base,turns:-1,glint:true})
  assert.deepEqual([...result.maps.phase.slice(0,9)],[0,0,7,160,128,96,64,32,0])
  assert.deepEqual([...result.maps.motion.slice(0,9)],[0,0,255,0,255,255,255,255,255])
  assert.equal(result.count,12)
  assert.equal(result.protectedCount,4)
  assert.deepEqual(base,original)
  const front=new Uint8Array(18*4)
  front[4*4+3]=255
  const cap=gradient({...base,key:'cap',end:200,front})
  assert.equal(cap.count,1)
  assert.equal(cap.maps.cap[4],100)
  for(const invalid of [{start:-1},{end:256},{turns:.5},{key:'lock'},{radius:81},
    {key:'cap',glint:true},{knots:[[2,1],[2,1]]},{knots:Array(65).fill([0,0])}])
    assert.throws(()=>gradient({...base,...invalid}))
})

test('rounded bends preserve endpoints, with equal phase at the wrap',()=>{
  const source=[[3,3],[22,3],[22,16]]
  const {along,length}=pathField(28,20,source,2)
  assert.ok(length<32&&length>25)
  assert.equal(along[87],0)
  assert.equal(along[16*28+22],1)
  assert.equal(along[3*28+22],-1)
  const repeated=pathField(28,20,[[3,3],[3,3],[22,3],[22,16]],2)
  assert.deepEqual(repeated.along,along)
})
