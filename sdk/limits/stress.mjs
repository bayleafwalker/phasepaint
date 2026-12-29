import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {encodeTrack,openTrack} from './schedule.mjs'
import {open} from '../core.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const native=fileURLToPath(new URL('../native/out/mole',import.meta.url))
const max=(1n<<64n)-1n,step=max/65535n
const model={width:256,height:256,hz:60,background:0xff000000,ink:0xffffffff}
const bytes=encodeTrack(model,Array.from({length:65536},(_,i)=>{
  const pos=(i>>>8)*1720+(i&255)
  return [BigInt(i)*step,[pos,pos+1]]
}))
const start=performance.now()
const track=openTrack(bytes)
const validationMs=performance.now()-start
assert.equal(track.info.pages,16)
assert(track.info.indexBytes<=128, "Small page index should scale with pages, not pose count")
assert.equal(track.info.largestPageBytes,49212)
const r=track.renderer(life)
const dir=mkdtempSync(join(tmpdir(),'phasepaint-stress-'))
const raw=join(dir,'page.lfb')
let checks=0,probes=0
try{
  const expect=Buffer.alloc(4*65536)
  for(let i=3;i<expect.length;i+=4)expect[i]=255
  for(const p of [15,0,9,2,14,1,7,3,11,6,8,12,10,5,4,13]){
    writeFileSync(raw,track.program(p))
    for(const slot of [0,4095]){
      const key=p*4096+slot
      const t=BigInt(key)*step
      assert.equal(track.nextChange(t),t===max?null:t+step)
      if(t>0n)assert.equal(track.locate(t-1n).index,key-1)
      const frame=await r.draw(t)
      const result=spawnSync(native,[raw,String(slot)],{stdio:['ignore','pipe','pipe'],timeout:5000})
      assert.ifError(result.error)
      assert.equal(result.status,0,String(result.stderr))
      expect.writeUInt32LE(0xffffffff,key*4)
      assert(expect.equals(new Uint8Array(frame.buffer,frame.byteOffset,frame.byteLength)))
      assert(expect.equals(result.stdout))
      expect.writeUInt32LE(0xff000000,key*4)
      checks++
    }
  }
  // The slot calculation must stay integer even at the last quantum of a hold.
  const seekStart=performance.now()
  for(let i=0;i<65536;i++){
    const t=BigInt(i)*step
    assert.equal(track.locate(t).index,i)
    assert.equal(track.locate(i===65535?max:t+step-1n).index,i)
    probes+=2
  }
  const lookupMs=performance.now()-seekStart
  // The underlying reader must still reject over-wide physical pages.
  const bad=new DataView(track.program(0).buffer)
  bad.setUint32(13*4,4097,true)
  await assert.rejects(open(new Uint8Array(bad.buffer),{life}))
  // Truncating to a 4,096-step turn would show the wrong pixel for key 4,096.
  const wrong=await open(track.program(0),{life})
  const wrongRenderer=await wrong.createRenderer()
  assert.notDeepEqual(wrongRenderer.draw({sample:4096}),await r.draw(4096n*step))
  wrongRenderer.close();wrong.close()
  console.log(JSON.stringify({...track.info,checks,probes,validationMs,lookupMs},null,2))
}finally{r.close();rmSync(dir,{recursive:true,force:true})}
