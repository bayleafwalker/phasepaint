import {open} from '../core.mjs'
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

for(const ext of ['lfb','lfd']){
  const ground=new Uint8Array(Uint32Array.from({length:96*48},(_,i)=>0xff001000+i).buffer)
  const scene=await open(readFileSync('out/north-mole.'+ext),{life:wasm,ground,patches:'view',limits:{maxPixels:113*11}})
  const view=await scene.createRenderer()
  const capture=readFileSync(process.argv[2]+'/edited.'+ext)
  assert.equal(capture.length,4*(459*11+120))
  const clocks=['clock-0','clock-1']
  for(let mask=0;mask<4;mask++){
    view.updateGround({x:3+mask,y:8,width:1,height:1},ground.slice(4*mask,4*mask+4))
    const {rgba:frame,blocks}=view.patch({sample:2n**64n-1n,viewport:{x:3,y:7,width:81,height:39},
      outputWidth:113,outputHeight:11,phases:{'clock-0':[2,5],'clock-1':[132,192]},
      hidden:clocks.filter((_,i)=>mask&(1<<i))})
    const start=mask*(459*11+120)
    assert.ok(capture.subarray(start+459*11,start+459*11+120).equals(Buffer.from(blocks.buffer)))
    for(let row=0;row<11;row++){
      const offset=start+row*459
      assert.ok(capture.subarray(offset,offset+452).equals(Buffer.from(frame.buffer,frame.byteOffset+row*452,452)))
      assert.ok(capture.subarray(offset+452,offset+459).every(value=>value===0xab))
    }
  }
  view.close()
  scene.close()
}
console.log('8 edited compact views matched Wasm with native row padding intact')
