import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {packGroup,openGroup} from './group.mjs'
import {encodeTrack} from './schedule.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const input=encodeTrack({width:1,height:1,hz:60,background:0xff000000,ink:0xff000066},[[0,[]],[2,[0,1]]])
const wire=packGroup([input,input],{groups:[0,0],periods:[5],events:[{group:0,start:2,end:5}]})

test('cross-host SPG1 for every truncated length, directory errors and unaligned data',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'spt-wire-')),file=join(dir,'fixture.spg')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  function run(bytes){
    writeFileSync(file,bytes)
    const p=spawnSync(fileURLToPath(new URL('./out/group-sample',import.meta.url)),[file,'4096','1','100','4','5','2'],{stdio:['ignore','pipe','pipe']})
    assert.ifError(p.error)
    return p
  }
  function reject(bytes){
    assert.throws(()=>openGroup(bytes))
    const result=run(bytes)
    assert.equal(result.status,1)
    assert.equal(result.stdout.length,0)
  }
  for(let i=0;i<wire.length;i++)reject(wire.subarray(0,i))
  for(const [index,value] of [[0,0],[1,65],[2,0],[3,65],[4,2],[5,1],[8,6],[10,1],[11,55],[13,wire.length-4],[14,0],[wire.length/4-1,2]]){
    const bad=wire.slice()
    new DataView(bad.buffer).setUint32(index*4,value,true)
    reject(bad)
  }
  reject(new Uint8Array([...wire,0,0,0,0]))
  const unaligned=new Uint8Array([0,...wire]).subarray(1)
  assert.throws(()=>openGroup(unaligned,{maxBytes:wire.length-1}))
  const s=openGroup(unaligned,{pageKeys:1})
  const p=run(unaligned)
  assert.equal(p.status,0)
  unaligned.fill(0)
  const r=s.renderer(life)
  for(const [i,n] of [4,5,2].entries()){
    const data=await r.draw(n)
    assert.equal(data[0],n===5?0:102)
    assert.equal(s.inspect(n).bits,n===5?0n:1n)
    assert.deepEqual(Buffer.from(data),p.stdout.subarray(i*4,i*4+4))
  }
  r.close()
})
