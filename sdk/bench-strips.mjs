// Alternate full, final-pixel and retained source updates on the same poses.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {open} from './core.mjs'
import {pattern,strips} from './layer-fixture.mjs'

const life=readFileSync('experiments/living/lifeblood/life.wasm')
const prior=process.argv[2]&&readFileSync(process.argv[2])
const modes=['draw','view','source']
if(prior)modes.push('previous')
for(const [name,input] of [['spot',strips()],['bands',strips({spots:32})],
    ['simple',strips({spots:32,spacing:637})],['scattered',pattern(2)]]){
  const scenes=await Promise.all(modes.map(mode=>open(input,{
    life:mode==='previous'?prior:life,limits:{maxPixels:640*360},
    patches:mode==='view'?'view':mode!=='draw'})))
  const views=await Promise.all(scenes.map(s=>s.createRenderer()))
  const times=modes.map(()=>[]),frames=[],target=new Uint8ClampedArray(scenes[0].info.width*scenes[0].info.height*4)
  for(let block=0;block<modes.length*4;block++){
    for(let i=0;i<modes.length;i++){
      const k=(i+block)%modes.length
      const start=performance.now()
      for(let j=0;j<20;j++){
        const q={sample:block*20+j}
        frames[k]=k?views[k].patch(q).rgba:views[k].draw(q,target)
      }
      if(block>=modes.length)times[k].push((performance.now()-start)*50)
    }
    for(const frame of frames)assert.deepEqual(frame,target)
  }
  console.log(name,Object.fromEntries(times.map((a,i)=>[modes[i],Math.round(a.sort((a,b)=>a-b)[a.length>>1])])))
  views.forEach(v=>v.close())
  scenes.forEach(s=>s.close())
}
