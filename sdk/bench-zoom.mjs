// Alternate direct and retained output, including transfer into host memory.
// An optional previous program.mjs and life.wasm add paired reference draws.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {openProgram} from './program.mjs'
import {pattern,strips} from './layer-fixture.mjs'

const file='experiments/living/lifeblood/'
const mole=gunzipSync(readFileSync(file+'programs/north-mole.qfp.gz'))
const versions=[['current',openProgram,readFileSync(file+'life.wasm')]]
if(process.argv[2])versions.push(['prior',(await import(resolve(process.argv[2]))).openProgram,readFileSync(process.argv[3])])
for(const [name,input,x,y,width,height,sizes] of [
  ['mole',mole,3,7,81,39,[[137,55],[639,359],[1920,1080],[3440,1440]]],
  ['spot',strips({width:1720,height:720,spacing:1720}),0,0,1720,720,[[3440,1440]]],
  ['scattered',pattern(2),0,0,640,360,[[1280,720],[3440,1440]]]
])for(const [w,h] of sizes){
  const v={x,y,width,height,w,h}
  const modes=[]
  for(const [name,open,life] of versions){
    const normal=await open(life,input,undefined,{maxPixels:w*h})
    const patched=await open(life,input,undefined,{maxPixels:w*h,patches:'view'})
    const target=new Uint8Array(w*h*4)
    modes.push([name,t=>normal.project(t,null,undefined,0n,v,target),[]],
      [name+'-patch',t=>patched.project(t,null,undefined,0n,v,null).rgba,[]])
  }
  const batch=Math.max(2,Math.min(50,Math.floor(4e6/(w*h))))
  for(let block=0;block<16;block++){
    let first
    for(let i=0;i<modes.length;i++){
      const [,draw,times]=modes[(i+block)%modes.length]
      const start=performance.now()
      let frame
      for(let j=0;j<batch;j++)frame=draw((block*batch+j)*13)
      if(block>=4)times.push(1000*(performance.now()-start)/batch)
      const bytes=Buffer.from(frame.buffer,frame.byteOffset,frame.length)
      first??=bytes
      assert.ok(first.equals(bytes))
    }
  }
  console.log(name,w,h,'median µs',Object.fromEntries(modes.map(([name,,times])=>[name,Math.round(times.sort((a,b)=>a-b)[6])])))
}
