import {test} from 'node:test'
import assert from 'node:assert/strict'
import {plan,strips} from './present.mjs'

test('all small cell masks cover every changed pixel without overlapping or crossing the plate',()=>{
  const width=19,height=23
  for(let n=0;n<512;n++){
    const blocks=Uint32Array.from({length:9},(_,i)=>(n>>i)&1)
    const patch={blocks,columns:3,rows:3}
    for(const fn of [strips,plan]){
      const seen=new Uint8Array(width*height)
      const boxes=fn(patch,width,height,0)
      for(const [x,y,w,h] of boxes){
        assert(x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height)
        for(let v=y;v<y+h;v++)for(let u=x;u<x+w;u++)assert.equal(seen[v*width+u]++,0)
      }
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const bit=blocks[(y>>3)*3+(x>>3)]
        if(bit||fn===strips)assert.equal(seen[y*width+x],bit)
      }
      if(!n)assert.equal(boxes.length,0)
    }
  }
})
test('expensive calls merge distant marks and empty plates stay idle',()=>{
  const blocks=new Uint32Array(160*90)
  const patch={blocks,columns:160,rows:90}
  assert.deepEqual(plan(patch,1280,720),[])
  for(let i=0;i<90;i++)blocks[160*i+(i<45?0:159)]=1
  assert.equal(plan(patch,1280,720,0).length,8)
  assert.deepEqual(plan(patch,1280,720,1000000),[[0,0,1280,720]])
  assert.throws(()=>plan(patch,1280,720,-1))
})
