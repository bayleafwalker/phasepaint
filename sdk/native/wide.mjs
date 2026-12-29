// Exercise the largest legal clock/layer directory through both Blood builds.
// No implementation code is used to construct the expected output pixels.
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const wasm=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const mole=fileURLToPath(new URL('out/mole',import.meta.url))
const work=mkdtempSync(join(tmpdir(),'life-wide-'))
const path=join(work,'wide.bin')
function fixture(poses,packed) {
  // 64 one-pixel layers share a row. Each paints only at its final pose.
  // Staggering offsets makes the active pixel walk backwards through the row.
  const words=new Uint32Array(8+64*3+64*(poses+6))
  words.set([packed?0x3144464c:0x3142464c,64,1,1,64,64,0,0xff000000])
  let at=8+64*3
  for(let i=0;i<64;i++){
    words.set([poses,1,i],8+i*3)
    words.set([0xffffffff,i,poses],at)
    const start=at+4+poses
    words.fill(start,at+3,start-1)
    words[start-1]=start+2
    words.set(packed?[0,0x01000000+(i+1)*65536]:[i,i+1],start)
    at=start+2
  }
  return words
}
function native(sample,status){
  const r=spawnSync(mole,[path,String(sample)],{timeout:10000,stdio:['ignore','pipe','pipe']})
  assert.ifError(r.error)
  assert.equal(r.status,status,r.stderr.toString())
  if(status)assert.equal(r.stdout.length,0)
  return r.stdout
}
async function reject(words){
  const bytes=new Uint8Array(words.buffer)
  writeFileSync(path,bytes)
  native(0,1)
  await assert.rejects(openProgram(wasm,bytes),/Invalid LFB1/)
}
try{
  for(const packed of [false,true]){
    for(const count of [385,3600,4096]){
      const words=fixture(count,packed)
      const bytes=new Uint8Array(words.buffer)
      writeFileSync(path,bytes)
      const p=await openProgram(wasm,bytes)
      for(const sample of [0n,BigInt(count-64),BigInt(count-1),BigInt(count),2n**64n-1n]){
        const expected=Buffer.alloc(64*4)
        for(let i=0;i<64;i++){
          const on=(sample+BigInt(i))%BigInt(count)===BigInt(count-1)
          expected.writeUInt32LE(on?0xffffffff:0xff000000,i*4)
        }
        if(process.env.INJECT_PIXEL)expected[0]^=1
        assert.deepEqual(native(sample,0),expected)
        assert.deepEqual(Buffer.from(p.draw(sample)),expected)
      }
      // Damage far outside the pose requested by the caller must still prevent opening.
      for(const [offset,value] of [[-3,0xffffffff],[-4,words.length-1],[-1,packed?0x02400000:65]]){
        const bad=words.slice()
        bad[bad.length+offset]=value
        await reject(bad)
      }
    }
    await reject(fixture(4097,packed))
  }
  console.log('30 native/Wasm full-directory seeks and 20 malformed pairs verified')
}finally{rmSync(work,{recursive:true,force:true})}
