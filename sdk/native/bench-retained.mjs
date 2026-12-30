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
  const adaptive=await scene.createRenderer()
  const target=Buffer.alloc(4*maxPixels)
  for(const mode of ['held','running','pan']){
    const times=[[],[],[]]
    let dirty=0,possible=0,full=0
    for(let i=0;i<36;i++){
      const q={sample:mode==='held'?617:i*13,outputWidth,outputHeight,
        viewport:{x:697+(mode==='pan'?i:0),y:303,width:81,height:39}}
      let patch,update
      for(let j=0;j<3;j++){
        const path=(i+j)%3
        const start=performance.now()
        if(path===2)update=adaptive.updateIndexed(q)
        else if(path)patch=retained.patch(q)
        else direct.draw(q,target)
        const elapsed=performance.now()-start
        if(i>=6)times[path].push(elapsed)
      }
      const {rgba,blocks}=patch
      assert.ok(target.equals(new Uint8Array(rgba.buffer,rgba.byteOffset,rgba.byteLength)))
      assert.ok(target.equals(new Uint8Array(update.rgba.buffer,update.rgba.byteOffset,update.rgba.byteLength)))
      if(i>=6){
        if(!update.blocks)full++
        else assert.deepEqual(update.blocks,blocks)
        dirty+=blocks.reduce((a,b)=>a+b,0)
        possible+=blocks.length
      }
    }
    if(mode==='held'){assert.equal(dirty,0);assert.equal(full,0)}
    if(mode==='pan')assert.ok(full>0)
    const stop=adaptive.updateIndexed({sample:35*13,outputWidth,outputHeight,
      viewport:{x:697+(mode==='pan'?35:0),y:303,width:81,height:39}})
    if(mode!=='held')assert.ok(stop.blocks&&!stop.blocks.some(Boolean))
    const median=times.map(a=>a.sort((x,y)=>x-y)[14].toFixed(3))
    console.log(file,mode,'direct/retained/adaptive ms',...median,'full',full,'dirty %',(100*dirty/possible).toFixed(2))
  }
  direct.close();retained.close();adaptive.close();scene.close()
}
