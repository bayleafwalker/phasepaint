// Run from the repository root. Compare the same PR01 route in two
// independent CPU instances, leaving readback and checks outside timing.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openEdition} from './request.mjs'

const indexed=readFileSync('web/runtime.wasm')
const limits={maxPixels:3440*1440}
const route=[
  ['overview',358,150,1720,720],
  ['pan',358,150,358,150],
  ['zoom',358,150,811,461],
  ['resize',1280,536,1720,720],
  ['ultrawide',3440,1440,1720,720],
  ['return',358,150,358,150]
]
for(const path of ['experiments/living/lifeblood/packs/north-mole.qfp.gz','experiments/longform/demo.qfp.gz']){
  const wire=readFileSync(path)
  const hosts=await Promise.all(['fixed','adaptive'].map(async indexedScratch=>{
    const scene=await openEdition(wire,{indexed,limits,indexedScratch,patches:'auto'})
    return {scene,renderer:await scene.createRenderer(),indexedScratch}
  }))
  const [reference,adaptive]=hosts
  console.log(process.version,path)
  for(const [stage,outputWidth,outputHeight,width,height] of route){
    const runs=stage==='ultrawide'?12:48
    for(const host of hosts){
      host.times=[]
      host.hostBytes=0
      if(stage==='return')host.renderer.invalidate()
    }
    for(let i=0;i<runs;i++){
      const viewport={x:width<1720?i:0,y:height<720?17:0,width,height}
      const record=reference.scene.save({sample:BigInt(i*31),outputWidth,outputHeight,viewport})
      for(const host of i%2?[adaptive,reference]:hosts){
        const q=host.scene.restore(record)
        const start=performance.now()
        const result=host.renderer.updateView(q)
        host.times.push(performance.now()-start)
        host.hostBytes=Math.max(host.hostBytes,result.rgba.byteLength+(result.blocks?.byteLength??0))
        host.frame=Buffer.from(result.rgba.buffer,result.rgba.byteOffset,result.rgba.byteLength)
        host.deadline=host.renderer.nextChange(q)
      }
      assert.ok(reference.frame.equals(adaptive.frame),stage+' '+i)
      assert.equal(reference.deadline,adaptive.deadline)
    }
    for(const {scene,indexedScratch,times,hostBytes} of hosts){
      const first=times.shift()
      times.sort((a,b)=>a-b)
      console.log(stage,indexedScratch,JSON.stringify({linearBytes:scene.info.memory.linearBytes,
        maxResultBytes:hostBytes,firstMs:+first.toFixed(3),medianMs:+times[times.length>>1].toFixed(3)}))
    }
  }
  for(const {scene,renderer} of hosts){renderer.close();scene.close()}
}
