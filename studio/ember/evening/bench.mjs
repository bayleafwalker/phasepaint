import {readFileSync as file} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
const root=resolve(process.argv[2],'site')
const read=name=>file(join(root,name))
const {hearth}=await import(pathToFileURL(join(root,'player.mjs')))
const p=await hearth(read('coal.wasm'),read('edition.pt'),read('fuel.fc.gz'),i=>read(i+'.pp'))
function quantiles(samples){
  samples.sort((a,b)=>a-b)
  return [0.5,0.95,1].map(q=>Number(samples[Math.ceil(q*samples.length)-1].toFixed(2)))
}
function measure(times){
  const elapsed=[]
  for(const sample of times){
    const t=performance.now()
    p.draw(sample)
    elapsed.push(performance.now()-t)
  }
  return quantiles(elapsed)
}
for(const t of [0,240000,390000]){
  p.draw(t)
  console.log(t,measure(Array.from({length:360},(_,i)=>t+i+1)))
}
console.log('distant seeks',measure(Array.from({length:24},(_,i)=>(i*185029)%648000)))
