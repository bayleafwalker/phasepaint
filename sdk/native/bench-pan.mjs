// Compare compact moving cameras against the full source index at every draw.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {open} from '../core.mjs'
const read=name=>readFileSync(new URL(name,import.meta.url))
const indexed=read('../../web/runtime.wasm')
const previous=process.argv[2]&&readFileSync(process.argv[2])
for(const [id,file] of [['light','../../experiments/longform/demo.qfp.gz'],
  ['lift','../../blood-native/packs/demo.qfp.gz'],['sparse','../../experiments/living/lifeblood/packs/north-mole.qfp.gz']]){
  const media=read(file)
  const scenes=await Promise.all([indexed,...previous?[previous]:[],indexed].map((module,i)=>
    open(media,{indexed:module,limits:i?{maxPixels:256*128}:{}})))
  const views=await Promise.all(scenes.map(s=>s.createRenderer()))
  const target=views.map(()=>Buffer.alloc(256*128*4))
  for(const mode of ['still','pan','diagonal','scaled','unaligned','jump','zoom']){
    const times=views.map(()=>[])
    for(let i=0;i<96;i++){
      const d=Math.abs(24-i%48)
      const scale=mode==='scaled'||mode==='unaligned'?3:1
      const x=mode==='jump'?i*677%1200:336+(mode==='still'?0:d*(mode==='scaled'?3:1))
      const y=mode==='jump'?i*293%464:240+(mode==='diagonal'?d:0)
      const w=mode==='jump'?256+i%113:256
      const viewport=mode==='zoom'?{x:732-8*d,y:296-4*d,width:256+16*d,height:128+8*d}:
        {x,y,width:w*scale,height:128*scale}
      const request={viewport,outputWidth:256,
        outputHeight:mode==='jump'?128-i%16:128,sample:i%7?BigInt(i*17):(1n<<64n)-1n}
      for(let j=0;j<views.length;j++){
        const k=(i+j)%views.length
        const begin=performance.now()
        views[k].draw(request,target[k])
        if(i>=16)times[k].push(performance.now()-begin)
      }
      if(process.env.PP_PAN_FAULT==='1'&&i===25)target.at(-1)[0]^=1
      for(const actual of target.slice(1))assert.ok(actual.equals(target[0]),id+' '+mode+' '+i)
    }
    console.log(id,mode,...times.map(a=>a.sort((x,y)=>x-y)[39].toFixed(3)))
  }
  views.forEach(v=>v.close())
  scenes.forEach(s=>s.close())
}
