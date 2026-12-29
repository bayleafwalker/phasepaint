import {test,after} from 'node:test'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {encodeTrack,openTrack} from './schedule.mjs'
const life=readFileSync(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const exe=fileURLToPath(new URL('./out/sample',import.meta.url))
const dir=mkdtempSync(join(tmpdir(),'phasepaint-native-sparse-'))
const path=join(dir,'track.spt')
after(()=>rmSync(dir,{recursive:true,force:true}))
const max=(1n<<64n)-1n
const model={width:3,height:2,hz:60,background:0xff302010,ink:0xff665544}
const cases=[[0,[]],[2,[1,3]],[3,[1720,1723]],[max,[0,1]]]
const wire=encodeTrack(model,cases)
function run(bytes,times,{pageBytes=8388608,pageKeys=4096,maxWrites=64000000}={}){
  writeFileSync(path,bytes)
  const args=[path,pageBytes,pageKeys,maxWrites,...times].map(String)
  const p=spawnSync(exe,args,{stdio:['ignore','pipe','pipe'],timeout:10000,maxBuffer:16000000})
  assert.ifError(p.error)
  return p
}
async function compare(bytes,times,limits={}){
  const t=openTrack(bytes,limits),i=t.info,r=t.renderer(life)
  const result=run(bytes,times,limits)
  assert.equal(result.status,0,String(result.stderr))
  const [header,...positions]=String(result.stderr).trim().split('\n')
  assert.deepEqual(header.split(' ').map(Number),[i.count,i.pages,i.largestPageBytes,
    i.busiestPageWrites,i.storageBytes,(i.pages+1)*4])
  assert.equal(positions.length,times.length)
  const size=i.width*i.height*4
  assert.equal(result.stdout.length,times.length*size)
  for(const [j,time] of times.entries()){
    const {index,page,slot}=t.locate(time)
    assert.equal(positions[j],[index,page,slot,t.nextChange(time)??0n].join(' '))
    const frame=await r.draw(time)
    assert(result.stdout.subarray(j*size,(j+1)*size).equals(Buffer.from(frame)))
  }
  r.close()
}
test('native SPT1 handles arbitrary gaps, exact page bounds and held final poses',async()=>{
  for(const policy of [{},{pageBytes:76},{maxWrites:3},{pageKeys:1}]){
    await compare(wire,[max,max-1n,0,1,2,3,(1n<<53n)+1n,0,3,max],policy)
  }
  await compare(encodeTrack(model,[[0,[1,2]]]),[max,0,31])
})
test('native and Wasm match before and after each page cut on 65,536 distinct poses',async()=>{
  const delta=max/65535n
  const bytes=encodeTrack({...model,width:256,height:256},Array.from({length:65536},(_,i)=>{
    const start=1720*(i>>>8)+(i&255)
    return [delta*BigInt(i),[start,start+1]]
  }))
  const times=[max,0]
  for(let page=15;page>0;page--){
    const time=delta*BigInt(page*4096)
    times.push(time-1n,time)
  }
  await compare(bytes,times)
})
test('native rejects incomplete or malformed tables, padding, dormant runs and bad budgets',()=>{
  function fail(b,policy){
    assert.throws(()=>openTrack(b,policy))
    const result=run(b,[0],policy)
    assert.equal(result.status,1,String(result.stderr))
    assert.equal(result.stdout.length,0)
  }
  for(let i=0;i<wire.length;i++)fail(wire.subarray(0,i))
  for(const [word,n] of [[0,0],[1,1721],[2,721],[3,1001],[4,0],[5,0],[6,0xffffffff],[7,1],
     [8,1],[10,100],[11,0],[13,1],[14,2],[16,7],[wire.length/4-1,4],[22,3],[23,1724]]){
    const b=wire.slice()
    new DataView(b.buffer).setUint32(word*4,n,true)
    fail(b)
  }
  fail(new Uint8Array([...wire,0,0,0,0]))
  for(const policy of [{pageBytes:71},{pageKeys:4097},{maxWrites:2},{maxWrites:64000001}])fail(wire,policy)
  for(const sample of [-1,'+1',max+1n,'','1e3','1.1']){
    const p=run(wire,[sample])
    assert.equal(p.status,2)
    assert.equal(p.stdout.length,0)
  }
})
test('million-key native directory and 64 million write page cap',async()=>{
  const count=1048576
  const b=new Uint8Array(32+12*count),w=new DataView(b.buffer)
  ;[0x31545053,1,1,60,0xff000000,0xffffffff,count,0].forEach((v,i)=>w.setUint32(i*4,v,true))
  for(let i=0;i<count;i++){
    w.setUint32(32+i*12,i,true)
    w.setUint32(40+i*12,b.length/4,true)
  }
  await compare(b,[0,4096,count-1,max])
  const full=Array.from({length:720},(_,i)=>[i*1720,(i+1)*1720]).flat()
  const dense=encodeTrack({...model,width:1720,height:720},Array.from({length:52},(_,i)=>[i,full]))
  assert.equal(openTrack(dense).info.pages,2)
  await compare(dense,[50,51])
})
