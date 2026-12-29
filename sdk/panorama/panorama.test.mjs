import {test} from 'node:test'
import assert from 'node:assert/strict'
import {painting} from './painting.mjs'
import {openPanorama} from './index.mjs'
import {gzipSync} from 'node:zlib'
const bytes=painting()
const scene=openPanorama(bytes)
const full={outputWidth:860,outputHeight:360}
const detail={sample:1921n,viewport:{x:42240,y:18360,width:2064,height:5760},outputWidth:86,outputHeight:240}
const rect=(x,y,width,height)=>({viewport:{x,y,width,height},outputWidth:width,outputHeight:height})
test('budget before output, including the reflected camera and the maximum output',async()=>{
  const r=await scene.createRenderer()
  const q={outputWidth:3440,outputHeight:1440}
  const {writes,edges}=r.estimate(q)
  console.log(scene.info.cost,'gzip',gzipSync(bytes,{level:9}).length,'maximum output fit',{writes,edges})
  const held=new Uint8Array(4*q.outputHeight*q.outputWidth).fill(157)
  for(const policy of [{maxSourceWrites:writes-1},{maxEdges:edges-1},{maxPixels:3440*1440-1}]){
    const lower=await openPanorama(bytes,policy).createRenderer()
    assert.throws(()=>lower.draw(q,held))
    assert(held.every(v=>v===157))
  }
  assert.equal(r.draw(q,held),held)
  assert(held.some(v=>v!==157))
})
test('oversize and junk, unbounded commands and executable fields fail',()=>{
  const encode=data=>new TextEncoder().encode('PN01'+JSON.stringify(data))
  for(const change of [
    o=>o.push('shader'),o=>o[4].push(['tide',1]),o=>o[5][0][4]=789,
    o=>o[2]=4000001,o=>o[6][0][3][0][0]=200000,o=>o[7][3]=0,
    o=>o[8][0][3].push([0,2,1,1,2,2]),o=>o[5][0].push({url:'hidden dependency'})
  ]){
    const parsed=JSON.parse(new TextDecoder().decode(bytes.subarray(4)))
    change(parsed)
    assert.throws(()=>openPanorama(encode(parsed)))
  }
  assert.throws(()=>openPanorama(bytes,{maxBytes:bytes.length-1}))
  assert.throws(()=>openPanorama(bytes,{maxWidth:3440}))
  assert.throws(()=>openPanorama(bytes.subarray(0,20)))
})
test('the same sample lattice crops byte for byte even if the source is off screen',async()=>{
  const r=await scene.createRenderer()
  const fit=r.draw({...full,sample:919n}).slice()
  for(const [x,y,w,h] of [[250,80,170,114],[529,230,202,85],[61,12,270,258],[521,119,260,134]]){
    const req={sample:919n,viewport:{x:x*80,y:y*80,width:w*80,height:h*80},outputWidth:w,outputHeight:h}
    const crop=r.draw(req)
    for(let i=0;i<h;i++){
      const offset=4*((i+y)*full.outputWidth+x)
      assert.deepEqual(crop.subarray(i*w*4,(i+1)*w*4),fit.subarray(offset,offset+w*4))
    }
  }
})
test('a moving vessel changes only its own reflection and its own direct view',async()=>{
  const r=await scene.createRenderer()
  const view={viewport:{x:23920,y:18360,width:10240,height:5600},outputWidth:256,outputHeight:140}
  const base=r.draw(view).slice()
  const side=r.draw({...view,phases:{boat:[1,2]}})
  assert(base.some((v,i)=>v!==side[i]))
  const u=r.draw(detail).slice()
  assert.deepEqual(r.draw({...detail,phases:{boat:[1,2]}}),u)
})
test('uint64, phase override, independent views and lifecycle',async()=>{
  const copy=bytes.slice(),s=openPanorama(copy)
  copy.fill(0)
  const a=await s.createRenderer(),b=await s.createRenderer()
  const last=2n**64n-1n
  const out=a.draw({...full,sample:last}).slice()
  b.draw(full)
  a.draw(detail)
  assert.deepEqual(out,b.draw({...full,sample:last}))
  const phases=Object.fromEntries(s.info.clocks.map(name=>[name,[0,1]]))
  assert.deepEqual(b.draw({...full,sample:last,phases}),a.draw(full))
  assert.equal(a.nextChange({phases}),null)
  assert.equal(a.nextChange({sample:last}),null)
  for(const q of [{...full,sample:last+1n},{...full,phases:{tide:[0,0]}},{...full,phases:{nope:[0,1]}},
    rect(68800,0,1,1),rect(0,0,3441,1),rect(0,0,1,1441)])assert.throws(()=>a.draw(q))
  a.close()
  assert.throws(()=>a.draw(full))
  s.close()
  await assert.rejects(s.createRenderer())
})
