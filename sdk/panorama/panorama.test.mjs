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

test('all 64 signed intersections are usable and do not leak into shorter runs',async()=>{
  // Alternating y crosses every edge on row 1. Visiting x in a permutation
  // makes the even-odd test independent of the order of the stored vertices.
  const polygon=[0,2]
  for(let i=0;i<64;i++)polygon.push(((i*19)%64)*4-37,i%2?2:0)
  const data=['crossings',224,4,1,[],[[0xffffff,0,0,0,255,-1,0]],
    [[-1,0,[0,0],[polygon,[0,0,0,2,11,3],[0,0,7,3,19,4]]]],null,[]]
  const read=()=>openPanorama(new TextEncoder().encode('PN01'+JSON.stringify(data)))
  const frame=(await read().createRenderer()).draw()
  for(let y=0;y<4;y++)for(let x=0;x<224;x++){
    let white=false
    if(y<2){
      for(let i=2;i<polygon.length;i+=2){
        const j=i===2?polygon.length-2:i-2
        const a=polygon[i+1]===0?i:j,b=a===i?j:i
        if(2*x<(2-y)*polygon[a]+y*polygon[b])white=!white
      }
    }else white=y===2?x<11:x>=7&&x<19
    assert.equal(frame[(224*y+x)*4],white?255:0,'at '+x+','+y)
  }
  polygon.push(0,0)
  assert.throws(read)
})

test('fixed span reuse preserves order, moving ink, camera changes and a full cache',async()=>{
  // The 46th strip reaches a 65536-span ceiling partway down the screen.
  const strips=Array.from({length:48},(_,i)=>[0,0,i,0,i+1,1440])
  const data=['strips',96,1440,24,[['light',10]],
    [[0xff0000,0x0000ff,0,1440,255,-1,0],[0xffffff,0x00ff00,0,0,255,0,0],
     [0,0,0,0,127,-1,0]],
    [[-1,0,[0,0],strips],[-1,0,[0,0],[[1,0,0,0,12,1440]]],
     [0,0,[0,0,15,0],[[0,0,0,0,3,300]]]],null,
    [[-1,0,[0,0],[[2,0,0,0,10,1440],[0,0,0,0,2,1440]]]]]
  const bytes=new TextEncoder().encode('PN01'+JSON.stringify(data))
  assert.throws(()=>openPanorama(bytes,{maxSpanCacheBytes:-1}))
  const scene=openPanorama(bytes,{maxSpanCacheBytes:0})
  const warm=await openPanorama(bytes).createRenderer()
  const tiny=await openPanorama(bytes,{maxSpanCacheBytes:2048}).createRenderer()
  for(const x of [0,1,44,0]){
    const view=rect(x,0,48,1440)
    for(const sample of [0,1,5,7,0]){
      const request={...view,sample}
      const cold=await scene.createRenderer()
      const expected=cold.draw(request)
      assert.deepEqual(warm.draw(request),expected)
      assert.deepEqual(tiny.draw(request),expected)
      cold.close()
    }
  }
  warm.close()
  tiny.close()
})

test('nested alpha spans agree with scalar compositing across interrupted runs',async()=>{
  const width=67,height=9
  const paints=[0,1,2,3].map((id)=>[id*0x373f41,0,0,0,[255,1,127,254][id],-1,0])
  const shapes=[]
  const expected=new Uint8ClampedArray(width*height*4)
  for(let i=3;i<expected.length;i+=4)expected[i]=255
  function rect(id,x,y,right,bottom){
    shapes.push([id,0,x,y,right,bottom])
    const [color,,,,alpha]=paints[id]
    for(let v=y;v<bottom;v++)for(let u=x;u<right;u++){
      for(let channel=0;channel<3;channel++){
        const index=4*(width*v+u)+channel
        const src=color>>(16-channel*8)&255
        expected[index]=Math.round((src*alpha+expected[index]*(255-alpha))/255)
      }
    }
  }
  for(let i=0;i<80;i++){
    rect(2,0,0,width,height)
    rect(3,3,1,width-3,height-1)
    rect(0,5+i%50,i%height,8+i%50,i%height+1)
    rect(1,4,0,width-4,height)
    rect(2,5,0,width-5,height)
    rect(3,6,0,width-6,height)
  }
  const bytes=new TextEncoder().encode('PN01'+JSON.stringify(
    ['alpha',width,height,1,[],paints,[[-1,0,[0,0],shapes]],null,[]]))
  const r=await openPanorama(bytes).createRenderer()
  assert.deepEqual(r.draw(),expected)
  r.close()
})

test('a single opaque interruption breaks the uniform interval',async()=>{
  const data=['split',8,1,1,[],[[0xffffff,0,0,0,128,-1,0],[0xff0000,0,0,0,255,-1,0]],
    [[-1,0,[0,0],[[0,0,0,0,8,1],[1,0,4,0,5,1],[0,0,1,0,7,1]]]],null,[]]
  const scene=openPanorama(new TextEncoder().encode('PN01'+JSON.stringify(data)))
  const r=await scene.createRenderer()
  const frame=r.draw()
  assert.deepEqual(Array.from(frame.slice(12,24)),[192,192,192,255,255,128,128,255,192,192,192,255])
  r.close()
})

test('uneven output bands retain the original camera lattice and mirror origins',async()=>{
  const r=await scene.createRenderer()
  const q={sample:1921n,phases:{boat:[1,3]},viewport:{x:23921,y:16351,width:10243,height:5601},
    outputWidth:317,outputHeight:173}
  const dst=new Uint8ClampedArray(317*173*4)
  for(const [start,count] of [[-1,2],[0,0],[1,173],[173,1],[0.5,1]]){
    assert.throws(()=>r.drawRows(q,start,count,dst),/row range/)
  }
  assert.throws(()=>r.drawRows(q,0,1,dst),/band output/)
  assert.ok(dst.every(x=>x===0))
  for(const [start,count] of [[89,84],[5,84],[0,5]]){
    r.drawRows(q,start,count,dst.subarray(4*317*start,4*317*(start+count)))
  }
  assert.ok(Buffer.from(dst.buffer).equals(Buffer.from(r.draw(q).buffer)),'Band seam or offset mismatch')
  r.close()
})

test('work bands charge the complete view and keep exact rows as the camera moves',async()=>{
  const r=await scene.createRenderer()
  let prior
  for(const sample of [0n,1n,331n,919n,(1n<<64n)-1n]){
    const q={sample,outputWidth:239,outputHeight:173}
    const cuts=r.planBands(q,4,prior)
    assert.equal(cuts[0],0)
    assert.equal(cuts[4],173)
    if(sample===1n)assert.deepEqual(cuts,prior)
    const stride=q.outputWidth*4
    const output=new Uint8ClampedArray(stride*173)
    for(let i=0;i<4;i++){
      const n=cuts[i+1]-cuts[i]
      assert.ok(n>0)
      r.drawRows(q,cuts[i],n,output.subarray(cuts[i]*stride,cuts[i+1]*stride))
    }
    assert.ok(Buffer.from(output.buffer).equals(Buffer.from(r.draw(q).buffer)))
    prior=cuts
  }
  assert.throws(()=>r.planBands(full,5),/band count/)
  const limited=await openPanorama(bytes,{maxEdges:r.estimate(full).edges-1}).createRenderer()
  assert.throws(()=>limited.planBands(full,4),/budget/)
  limited.close()
  r.close()
})

test('aligned caller storage paints directly and unaligned views preserve neighbours',async()=>{
  const r=await scene.createRenderer()
  const ref=await scene.createRenderer({spanCacheBytes:0})
  const n=4*detail.outputWidth*detail.outputHeight
  const memory=new Uint8Array(n+16)
  for(const offset of [4,1,8,3]){
    memory.fill(117)
    const target=memory.subarray(offset,offset+n+2)
    if(offset%4===0)target.set=()=>assert.fail('unexpected frame copy')
    const q={...detail,sample:BigInt(offset)}
    assert.equal(r.draw(q,target),target)
    assert.deepEqual(target.subarray(0,n),new Uint8Array(ref.draw(q)))
    assert.ok(memory.subarray(0,offset).every(v=>v===117))
    assert.ok(memory.subarray(offset+n).every(v=>v===117))
    const snapshot=memory.slice()
    r.draw(full)
    assert.deepEqual(memory,snapshot)
  }
  r.close()
  ref.close()
})
