// Alternate full-source and projected draws against identical in-memory data.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openMedia} from './media/index.mjs'
import {open} from './core.mjs'
import {pattern} from './layer-fixture.mjs'

const life=readFileSync('experiments/living/lifeblood/life.wasm')
const legacy=Buffer.from(life)
const edit=process.env.PP_GROUND==='1'
const delta=process.env.PP_DELTA==='1'
if(delta)console.log('Comparing projected draw and destination patch, excluding presentation')
const pos=legacy.indexOf(edit?'program_view':'program_project')
assert.ok(pos>=0)
if(!delta)legacy[pos]=88
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]
// Checkerboard forces one span per painted pixel.
function fragmented(){
  const data=new Uint32Array(13+640*360)
  data.set([0x3142464c,640,360,60,0,1,0,0xff000000,0xffffffff,64,1,13,data.length])
  let at=13
  for(let y=0;y<360;y++)for(let x=y%2;x<640;x+=2){
    data[at++]=y*1720+x
    data[at++]=y*1720+x+1
  }
  return new Uint8Array(data.buffer,0,4*at)
}
for(const [name,input] of [['spans',pattern(2)],['fragmented',fragmented()],['ferry',readFileSync('experiments/living/ferry/last-ferry.qfp.gz')]]){
  const {width,height}=await openMedia(input)
  const ground=edit?new Uint8Array(4*width*height).fill(255):undefined
  for(const [w,h] of [[32,32],[137,55],[320,180],[639,359]]){
    const scenes=await Promise.all([legacy,life].map((life,i)=>open(input,{life,ground,patches:delta&&i===1?'view':false,limits:{maxPixels:w*h}})))
    const views=await Promise.all(scenes.map(s=>s.createRenderer()))
    const buffers=views.map(()=>new Uint8Array(4*w*h))
    const times=[[],[]]
    const q={outputWidth:w,outputHeight:h,sample:0}
    const batch=name==='fragmented'?8:48
    for(let i=0;i<12;i++){
      for(const k of [i%2,1-i%2]){
        const start=performance.now()
        for(let j=0;j<batch;j++){
          q.sample=i*batch+j
          if(delta&&k===1)buffers[k]=views[k].patch(q).rgba
          else views[k].draw(q,buffers[k])
        }
        if(i>=3)times[k].push((performance.now()-start)*1000/batch)
      }
      assert.deepEqual(buffers[0],new Uint8Array(buffers[1].buffer))
    }
    const [full,projected]=times.map(median)
    console.log({name,w,h,us:[full,projected].map(Math.round),speedup:+(full/projected).toFixed(2),
      bytes:scenes.map(s=>s.info.memory.linearBytes)})
    for(const v of views)v.close()
    for(const s of scenes)s.close()
  }
}
