// Deterministic transport comparison. No capture data or network access.
import {readFileSync} from 'node:fs'
import {gzipSync,brotliCompressSync,constants} from 'node:zlib'
import {packMedia} from './media/index.mjs'
import {openEdition} from './request.mjs'
import {compilePerformance} from './take.mjs'

const read=name=>readFileSync(new URL('../experiments/living/lifeblood/'+name,import.meta.url))
const scene=await openEdition(await packMedia(read('programs/north-mole.qfp.gz'),
  {clocks:['turn','swell']}),{life:read('life.wasm')})
try{
  for(const shape of ['ramp','staggered','irregular']){
    let seed=73517
    function next(){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      return seed>>>16
    }
    const frames=Array.from({length:3600},(_,i)=>{
      const a=next(),b=next()
      return {ms:Math.round(i*1000/60),value:id=>{
        if(shape==='irregular')return [id==='a'?a:b,65536]
        return id==='a'?[i,3600]:[65535-(shape==='ramp'?i:Math.floor(i/60)),65536]
      }}
    })
    for(const format of ['TK01','TD01']){
      const wire=compilePerformance(scene,{channels:['a','b'],frames},
        {swell:'b',turn:'a'},{sample:27,outputWidth:33},format)
      const gzip=gzipSync(wire,{level:9})
      const br=brotliCompressSync(wire,{params:{[constants.BROTLI_PARAM_QUALITY]:6}})
      console.log(shape,format,wire.length,gzip.length,br.length)
    }
  }
}finally{scene.close()}

// Exercise every named clock on the panoramic fixture, with one fast
// channel and ten alternating holds, then with full motion.
const {painting}=await import('./panorama/painting.mjs')
const panorama=await openEdition(await packMedia(gzipSync(painting())))
try{
  const channels=panorama.info.clocks
  const bindings=Object.fromEntries(channels.map(id=>[id,id]))
  for(const shape of ['sparse','busy']){
    const frames=Array.from({length:3600},(_,i)=>({ms:Math.round(i*1000/60),
      value(id){
        const k=channels.indexOf(id)
        return [shape==='busy'||!k?i:Math.floor(i/(60*k)),65536]
      }}))
    const request={outputWidth:137,outputHeight:55}
    const cost=wire=>brotliCompressSync(wire,{params:{[constants.BROTLI_PARAM_QUALITY]:6}}).length
    for(const format of ['TD01','TC01','auto',cost]){
      const wire=compilePerformance(panorama,{channels,frames},bindings,request,format)
      const gzip=gzipSync(wire,{level:9})
      const br=brotliCompressSync(wire,{params:{[constants.BROTLI_PARAM_QUALITY]:6}})
      console.log(shape,format===cost?'brotli':format,new TextDecoder().decode(wire.subarray(0,4)),wire.length,gzip.length,br.length)
    }
  }
}finally{panorama.close()}
