import {strips} from '../layer-fixture.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {gzipSync,crc32} from 'node:zlib'
import assert from 'node:assert/strict'
import {openEdition} from '../request.mjs'
import {packMedia} from '../media/index.mjs'
import {painting} from '../panorama/painting.mjs'

const bin=process.env.PP_CHECK_DIR??'out'
const root=process.argv[2],file=root+'/scene.pp',bookmark=root+'/moment.pr'
const life=readFileSync('../../experiments/living/lifeblood/life.wasm')
const max=2n**64n-1n
let accepted=0,rejected=0,previous
function native(b){
  writeFileSync(bookmark,b)
  return spawnSync(bin+'/check-request',[file,bookmark])
}
for(const input of [readFileSync(bin+'/north-mole.lfb'),readFileSync(bin+'/north-mole.lfd'),painting()]){
  const spatial=input[0]===80
  const wire=await packMedia(gzipSync(input),spatial?{}:{clocks:['turn','swell']})
  writeFileSync(file,wire)
  const scene=await openEdition(wire,{life}),r=await scene.createRenderer()
  const [a,b]=scene.info.clocks
  const camera=spatial?{viewport:{x:23920,y:18360,width:10240,height:5600},outputWidth:128,outputHeight:70}:{}
  const both={...camera,sample:288n,phases:{[b]:[1,2],[a]:[2,5]}}
  for(const sample of [0n,287n,288n,719n,1000000000n,max-1n,max]){
    for(const phases of [{},{[a]:[2,5]},{[b]:[0,1]},both.phases,{[b]:[4294967294n,4294967295n]}]){
      const q={...camera,sample,phases}
      const saved=scene.save(q)
      const n=native(saved)
      assert.equal(n.status,0,n.stderr.toString())
      const restored=scene.restore(n.stdout.subarray(0,saved.length))
      const expected=r.draw(q).slice()
      assert.deepEqual(r.draw(restored),expected)
      assert.ok(n.stdout.subarray(saved.length).equals(Buffer.from(expected)))
      const delta=flag=>(r.nextChange(q,flag)??sample)-sample
      assert.equal(n.stderr.toString().trim(),[delta(true)+' '+delta(false),...r.events(q)].join('\n'))
      accepted++
    }
  }
  const saved=scene.save(both)
  function reject(bytes){
    assert.throws(()=>scene.restore(bytes))
    assert.equal(native(bytes).status,2)
    rejected++
  }
  if(previous)reject(previous)
  previous=saved
  reject(saved.subarray(0,-1))
  const corrupt=saved.slice()
  corrupt[12]^=1
  reject(corrupt)
  for(const edit of [v=>v[4]^=1,v=>v[44]=33,v=>v[91]=1,v=>v.writeUInt32LE(0,96),
    v=>v.writeUInt32LE(5,92),v=>v.writeUInt32LE(0,40),v=>v.writeUInt32LE(0xffffffff,20),
    v=>v.copy(v,100,44,100),v=>v.set(Buffer.concat([v.subarray(100,156),v.subarray(44,100)]),44)]){
    const bad=Buffer.from(saved)
    edit(bad)
    bad.writeUInt32LE(crc32(bad.subarray(0,-4)),bad.length-4)
    reject(bad)
  }
  for(const change of [{phases:{absent:[0,1]}},{sample:max+1n},{hidden:[b]},{phases:{[a]:[0,0]}}])
    assert.throws(()=>scene.save({...both,...change}))
  r.close()
  scene.close()
}
console.log({accepted,rejected})

// check-request also compares twenty source patches against fresh native
// draws for each of these full-size requests. Keep stdout below 1 MiB.
for(const spots of [1,32,357]){
  const wire=await packMedia(gzipSync(strips({spots})))
  writeFileSync(file,wire)
  const scene=await openEdition(wire,{life}),view=await scene.createRenderer()
  const saved=scene.save({sample:max})
  const n=native(saved)
  assert.equal(n.status,0,n.stderr.toString())
  assert.ok(n.stdout.subarray(saved.length).equals(Buffer.from(view.draw({sample:max}))))
  view.close()
  scene.close()
}
console.log('Native sparse, banded and dense patch seeks matched full draws')
