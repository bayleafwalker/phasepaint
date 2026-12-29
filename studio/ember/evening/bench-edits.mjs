// Run with the previous and current build directories. Timings exclude comparison.
import {readFileSync as file} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {strict as assert} from 'node:assert'

async function open(dir){
  const read=name=>file(resolve(dir,'site',name))
  const {hearth}=await import(pathToFileURL(resolve(dir,'site/player.mjs')))
  return hearth(read('coal.wasm'),read('edition.pt'),read('fuel.fc.gz'),i=>read(i+'.pp'),read('owners.gz'))
}
const players=[await open(process.argv[2]),await open(process.argv[3])]
function stats(times){
  times.sort((a,b)=>a-b)
  return [0.5,0.95].map(q=>Number(times[Math.ceil(q*times.length)-1].toFixed(2)))
}
for(const [id,age] of [4400,6100,5500].entries()){
  const logs=Array.from({length:3},()=>({drop:100,ember:100,glow:100}))
  const times=[[],[]],frames=[]
  for(let turn=0;turn<54;turn++){
    logs[id]={drop:turn*13%101,ember:turn*19%101,glow:turn*37%101}
    const controls={age,logs,sparks:45}
    for(const i of turn%2?[1,0]:[0,1]){
      const start=performance.now()
      const pixels=players[i].draw(327000,controls)
      if(turn>=6)times[i].push(performance.now()-start)
      frames[i]=Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength)
    }
    assert(frames[0].equals(frames[1]),'different frame at '+id+'/'+turn)
    if(turn)assert.deepEqual(players[0].damage,players[1].damage)
  }
  const [x,y,w,h]=players[1].damage
  const area=(w,h)=>Number((100*w*h/(3840*2160)).toFixed(2))
  const padded=(x,w,max)=>Math.min(max,x+w+128)-Math.max(0,x-128)
  console.log({log:id+1,age,outputPercent:area(w,h),fieldPercent:area(padded(x,w,3840),padded(y,h,2160)),
    draws:times[0].length,baselineMs:stats(times[0]),candidateMs:stats(times[1])})
}
