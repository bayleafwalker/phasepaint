// Pass the previous fast Wasm module to compare against direct scans.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openEdition} from './request.mjs'

const wire=readFileSync(new URL('../blood-native/packs/demo.qfp.gz',import.meta.url))
const builds=[['current',readFileSync(new URL('../web/runtime-fast.wasm',import.meta.url))]]
if(process.argv[2])builds.push(['reference',readFileSync(process.argv[2])])
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)].toFixed(3)
for(const [width,height,w,h,strips] of [[1720,720,501,213,24],[1720,720,501,213,1],[128,64,128,64,64]]){
  const limits={maxGridPixels:w*Math.ceil(h/strips),maxGridStrips:strips}
  const hosts=[]
  for(const [name,indexed] of builds){
    const scene=await openEdition(wire,{indexed,limits})
    const slots=Number((await WebAssembly.instantiate(indexed)).instance.exports.q_layout())
    hosts.push({name,slots,scene,r:await scene.createRenderer(),dst:Buffer.alloc(w*h*4),draw:[],wake:[]})
  }
  for(let i=0;i<110;i++){
    const viewport={width,height,x:(i*83)%(1721-width),y:(i*47)%(721-height)}
    const q={viewport,sample:BigInt(i*307),outputWidth:w,outputHeight:h}
    for(const host of hosts.reverse()){
      const start=performance.now()
      host.r.draw(q,host.dst)
      const mid=performance.now()
      host.deadline=host.r.nextChange(q)
      const end=performance.now()
      if(i>=10){
        host.draw.push(mid-start)
        host.wake.push(end-mid)
      }
    }
    if(hosts.length===2){
      assert.ok(hosts[0].dst.equals(hosts[1].dst))
      assert.equal(hosts[0].deadline,hosts[1].deadline)
    }
  }
  for(const {name,slots,scene,r,draw,wake} of hosts){
    console.log({name,w,h,strips,indexBytes:slots*8,medianDrawMs:median(draw),medianWakeMs:median(wake)})
    r.close()
    scene.close()
  }
}
