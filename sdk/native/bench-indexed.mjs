// Run from any directory. Wall-clock CPU path, no display or GPU.
import {readFileSync} from 'node:fs'
import {open} from '../core.mjs'
const read=path=>readFileSync(new URL(path,import.meta.url))
const indexed=read('../../web/runtime.wasm')
const cases=[
  ['light','../../experiments/longform/demo.qfp.gz'],
  ['lift','../../blood-native/packs/demo.qfp.gz'],
  ['lf01','../../experiments/living/lifeblood/packs/north-mole.qfp.gz']
]
const full={outputWidth:1720,outputHeight:720}
for(const [id,path] of cases){
  const scene=await open(read(path),{indexed})
  const r=await scene.createRenderer()
  const target=new Uint8Array(1720*720*4)
  for(const [name,w,h] of [['small',137,55],['edge',512,256],['full',1720,720],['alternating',137,55]]){
    const times=[]
    for(let i=0;i<120;i++){
      const request=name==='alternating'&&i%2?{...full,sample:i}:{outputWidth:w,outputHeight:h,sample:i}
      const start=performance.now()
      r.draw(request,target)
      if(i>=20)times.push(performance.now()-start)
    }
    times.sort((a,b)=>a-b)
    console.log(id,name,'median ms',times[49].toFixed(3),'p95',times[94].toFixed(3))
  }
  r.close()
  scene.close()
}
