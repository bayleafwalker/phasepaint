// Alternate order to compare warmed, caller-owned RGBA writes.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openEdition} from './request.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url))
const indexed=read('../web/runtime-fast.wasm')
const wire=read('../experiments/longform/demo.qfp.gz')
for(const [width,height,outputWidth,outputHeight] of [[97,48,3440,1440],[1720,720,501,213]]){
  const viewport={x:0,y:0,width,height}
  const q={viewport,outputWidth,outputHeight}
  const full=Math.min(width,outputWidth)*Math.min(height,outputHeight)
  const variants=[]
  for(const maxGridPixels of [full,4608]){
    const maxGridStrips=Math.ceil(Math.min(height,outputHeight)/Math.floor(maxGridPixels/Math.min(width,outputWidth)))
    const scene=await openEdition(wire,{indexed,limits:{maxGridPixels,maxGridStrips}})
    const passes=scene.preflightPlayback(q).gridStrips??1
    assert.equal(passes,maxGridStrips)
    variants.push({scene,passes,r:await scene.createRenderer(),dst:Buffer.alloc(outputWidth*outputHeight*4),ms:[]})
  }
  for(let i=0;i<36;i++){
    q.sample=BigInt(i*73)
    for(const {r,dst,ms} of variants.reverse()){
      const start=performance.now()
      r.draw(q,dst)
      if(i>=6)ms.push(performance.now()-start)
    }
    const [a,b]=variants
    assert.ok(a.dst.equals(b.dst))
    assert.equal(a.r.nextChange(q),b.r.nextChange(q))
  }
  for(const {scene,passes,r,ms} of variants){
    ms.sort((a,b)=>a-b)
    const percentile=p=>ms[Math.ceil(p*ms.length)-1].toFixed(3)
    console.log({viewport,outputWidth,outputHeight,passes,scratch:scene.info.memory.surfaceBytes,
      medianMs:percentile(.5),p95Ms:percentile(.95)})
    r.close()
    scene.close()
  }
}
