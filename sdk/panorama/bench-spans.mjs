// Alternate order at identical samples and compare every output byte.
// Optional argument is a trusted standalone PN01 module from an earlier build.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {painting} from './painting.mjs'
import {openPanorama} from './index.mjs'

const bytes=painting()
const base=process.argv[2]?(await import(pathToFileURL(process.argv[2]))).openPanorama:openPanorama
const scenes=[base(bytes,process.argv[2]?{}:{maxSpanCacheBytes:0}),openPanorama(bytes)]
const views=await Promise.all(scenes.map(s=>s.createRenderer()))
for(const req of [
  {outputWidth:1280,outputHeight:535},
  {outputWidth:3440,outputHeight:1440},
  {outputWidth:640,outputHeight:360,viewport:{x:23920,y:18360,width:10240,height:5600}}
]){
  const times=[[],[]]
  for(let i=0;i<45;i++){
    const q={...req,sample:BigInt(i*1597)}
    const out=[]
    for(const id of i%2?[1,0]:[0,1]){
      const start=performance.now()
      const rgba=views[id].draw(q)
      const elapsed=performance.now()-start
      out[id]=Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength)
      if(i>=5)times[id].push(elapsed)
    }
    assert.ok(out[0].equals(out[1]),'Pixel mismatch at '+q.sample)
  }
  console.log(JSON.stringify({request:req,drawMs:times.map(row=>{
    row.sort((a,b)=>a-b)
    return {median:(row[19]+row[20])/2,p95:row[37]}
  })}))
}
for(const v of views)v.close()
for(const s of scenes)s.close()
