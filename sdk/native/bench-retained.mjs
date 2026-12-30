// Alternate full and retained output on separate views. Time only the draw.
// Both results must match after every seek, including repeated samples.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {open} from '../core.mjs'
const read=name=>readFileSync(new URL(name,import.meta.url))
const indexed=read('../../web/runtime.wasm')
const outputWidth=3440,outputHeight=1440,maxPixels=outputWidth*outputHeight
for(const file of ['../../blood-native/packs/demo.qfp.gz','../../experiments/longform/demo.qfp.gz']){
  const scene=await open(read(file),{indexed,limits:{maxGridPixels:81*39,maxPixels},patches:'view'})
  const direct=await scene.createRenderer(),retained=await scene.createRenderer()
  const target=Buffer.alloc(4*maxPixels)
  for(const mode of ['held','running','pan']){
    const times=[[],[]]
    let dirty=0,possible=0
    for(let i=0;i<36;i++){
      const q={sample:mode==='held'?617:i*13,outputWidth,outputHeight,
        viewport:{x:697+(mode==='pan'?i:0),y:303,width:81,height:39}}
      let patch
      for(const path of [i%2,1-i%2]){
        const start=performance.now()
        if(path)patch=retained.patch(q)
        else direct.draw(q,target)
        const elapsed=performance.now()-start
        if(i>=6)times[path].push(elapsed)
      }
      const {rgba,blocks}=patch
      assert.ok(target.equals(new Uint8Array(rgba.buffer,rgba.byteOffset,rgba.byteLength)))
      if(i>=6){
        dirty+=blocks.reduce((a,b)=>a+b,0)
        possible+=blocks.length
      }
    }
    if(mode==='held')assert.equal(dirty,0)
    const median=times.map(a=>a.sort((x,y)=>x-y)[14].toFixed(3))
    console.log(file,mode,'direct/retained ms',...median,'dirty %',(100*dirty/possible).toFixed(2))
  }
  direct.close();retained.close();scene.close()
}
