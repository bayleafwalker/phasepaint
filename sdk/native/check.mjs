import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const wasm=readFileSync('../../experiments/living/lifeblood/life.wasm')
for (const name of ['north-mole','reed-light']){
  const scene=await openProgram(wasm,readFileSync('out/'+name+'.lfb'))
  for (const ext of ['lfb','lfd']){
    for (const sample of process.argv.slice(3)){
      const path=process.argv[2]+'/'+name+'.'+ext+'.'+sample
      let pixels=readFileSync(path+'.rgba')
      if (process.env.INJECT_PIXEL) pixels[0]^=1
      assert(pixels.equals(Buffer.from(scene.draw(BigInt(sample)))),path+' RGBA mismatch')
      assert.equal(readFileSync(path+'.events','utf8'),scene.events(BigInt(sample)).map(n=>n+'\n').join(''))
    }
  }
}
console.log(4*(process.argv.length-3),'fresh native processes matched Wasm pixels and event names')
