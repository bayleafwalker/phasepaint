import test from 'node:test'
import assert from 'node:assert/strict'
import {packReport,unpackReport,witnessGrid,timedProbe,timedSummary,checkpoints,wakeDelay} from './probe.mjs'

const max=(1n<<64n)-1n
async function simulate({sample=0n,hz=10,change=null,aligned=false,cost=0,early=0,seconds}={}){
  const scene={info:{hz,format:'PN01'},save:()=>[1]}
  const q={sample,outputWidth:1,outputHeight:1}
  const waits=[]
  let now=0,reads=0,painted
  const renderer={
    draw:r=>{painted=r.sample;now+=cost},
    events:r=>[String(r.sample)],
    nextChange:r=>{
      if(change===null)return null
      const next=r.sample+change-(aligned?(r.sample-sample)%change:0n)
      return next>max?null:next
    }
  }
  const canvas={getContext:()=>({getImageData(){
    reads++
    return {data:Uint8Array.of(Number(painted&255n),0,0,255)}
  }})}
  const report=await timedProbe(scene,renderer,q,canvas,ms=>{
    waits.push(ms)
    now+=ms>25?ms-early:ms||10
  },()=>now,seconds)
  return {report,waits,reads,...timedSummary(report)}
}
test('static playback sleeps through the measurement with a single witness',async()=>{
  const result=await simulate()
  assert.deepEqual(result.waits,[0,30000,0])
  assert.equal(result.held,299)
  assert.equal(result.draws,1)
  assert.equal(result.overdue,0)
  assert.equal(result.reads,1)
})
test('overload separates scheduled holds from past-deadline samples',async()=>{
  const r=await simulate({sample:max-9n,change:2n,cost:300})
  assert.deepEqual(r.report.rows.map(row=>row.offset),[0,3,6,9])
  assert.equal(r.late,4)
  assert.equal(r.held,3)
  assert.equal(r.overdue,3)
  assert.equal(r.reads,2)
  assert.deepEqual(r.report.rows.at(-1).events,[String(max)])
})
test('witness reads leave the timed pass and deadline arithmetic untouched',async()=>{
  const r=await simulate({hz:100,change:1n})
  assert.equal(r.report.elapsedMs,30000)
  assert.equal(r.draws,3000)
  assert.equal(r.overdue,0)
  assert.equal(r.reads,31)
  assert.deepEqual(checkpoints(r.report.rows).map(row=>row.offset),
    [...Array.from({length:30},(_,i)=>i*100),2999])
})
test('an invalid renderer deadline cannot spin in place',async()=>{
  await assert.rejects(simulate({change:0n}),/Non-advancing/)
})
test('a long sleep never truncates the last fractional millisecond',()=>{
  assert.equal(wakeDelay(1000/12),84)
  assert.equal(wakeDelay(3),0)
  assert.equal(wakeDelay(1e15),2147483646)
})
test('long measurements bound witness replays and separate timers from frame callbacks',async()=>{
  for(const seconds of [120,300]){
    const busy=await simulate({seconds,hz:100,change:1n})
    assert.equal(busy.reads,31)
    assert.equal(busy.draws,seconds*100)
    assert.deepEqual(busy.wakes,{frames:busy.draws,timers:0,retries:0})
    const idle=await simulate({seconds})
    assert.equal(idle.report.elapsedMs,seconds*1000)
    assert.deepEqual(idle.wakes,{frames:0,timers:1,retries:0})
    assert.equal(idle.reads,1)
  }
  await assert.rejects(simulate({seconds:301}),/Unsupported measurement/)
})

test('spatial witnesses use pixel centres and flip only GPU scanlines',()=>{
  const width=67,height=39
  const pixels=Uint8Array.from({length:width*height*4},(_,i)=>
    [Math.floor(i/4)%width,Math.floor(i/4/width),0,255][i%4])
  const grid=witnessGrid(pixels,width,height)
  assert.equal(grid.length,32*18*4)
  assert.deepEqual(grid.slice(0,4),[1,1,0,255])
  assert.deepEqual(grid.slice(-4),[65,37,0,255])
  assert.deepEqual(witnessGrid(pixels,width,height,true).slice(0,4),[1,37,0,255])
  assert.deepEqual(witnessGrid(pixels,1,1),[0,0,0,255])
})

test('packed reports preserve holds, overdue wakes, fractional timings and tail requests',async()=>{
  for(const settings of [{hz:144,change:4n,cost:0.123456789012345},
    {hz:1000,change:1n,cost:11.625},{sample:max-9n,change:2n,cost:300},{sample:max}]){
    const {report}=await simulate(settings)
    const packed=packReport(report)
    assert.equal(packed.version,4)
    assert.deepEqual(unpackReport(JSON.parse(JSON.stringify(packed))),report)
  }
  const {report}=await simulate({seconds:300,hz:1000})
  assert.equal(packReport(report),report)
  assert.ok(JSON.stringify(report).length<500)
})

test('packed traces reject damaged data, wrong flags, extra timings and conflicting witnesses',async()=>{
  const {crc}=await import('./media/index.mjs')
  const {report}=await simulate({sample:max-9n,hz:100,change:3n})
  const packed=packReport(report)
  const badTrace=edit=>{
    let bytes=Buffer.from(packed.trace,'base64')
    bytes=edit(bytes)
    return {...packed,trace:bytes.toString('base64'),crc32:crc(bytes)}
  }
  const flag=(offset,value)=>badTrace(b=>{b[offset]=value;return b})
  for(const bad of [{...packed,crc32:packed.crc32^1},{...packed,rows:[]},{...packed,samples:300001},
    flag(0,0),flag(1,4),flag(1,1),flag(1,2),badTrace(b=>b.subarray(0,-16)),
    badTrace(b=>Buffer.concat([b,Buffer.alloc(16)])),
    {...packed,witnesses:[{offset:0,next:1}]},{...packed,witnesses:[{offset:1}]},
    {...packed,witnesses:packed.witnesses.slice().reverse()}]){
    assert.throws(()=>unpackReport(bad),/Invalid packed/)
  }
})

test('pose replay separates missed runs, delayed submissions and independent event edges',async()=>{
  const {scanPoses}=await import('./verify-probe.mjs')
  const rgba=new Uint8Array(4)
  // Reuse a single borrowed buffer. A returns after B with no intervening
  // submission, C arrives one sample late and D is never submitted.
  const renderer={
    draw({sample}){rgba[0]='AABAACCD'.charCodeAt(Number(sample));return rgba},
    events({sample}){return sample===1n?['bell']:[]}
  }
  const q={sample:0n}
  const report={samples:8,rows:[{offset:0,next:1},{offset:6,next:7}]}
  assert.deepEqual(scanPoses(renderer,q,report),{
    runs:5,missed:3,delayed:1,maxDelaySamples:1,staleSamples:3,staleEventSamples:1
  })
  report.rows[0].next=2
  assert.throws(()=>scanPoses(renderer,q,report),/Missed change at 1/)
  report.rows[0].next=1
  report.rows[1].next=null
  assert.throws(()=>scanPoses(renderer,q,report),/Missed change at 7/)
})
test('a slightly early timer gets one bounded retry without changing fast playback',async()=>{
  const {report,waits}=await simulate({sample:max-43n,hz:144,change:12n,early:0.8})
  assert.deepEqual(report.rows.map(r=>r.offset),[0,12,24,36])
  assert.deepEqual(waits.slice(0,4),[0,84,1,83])
  assert.ok(report.wakes.retries>0)
  assert.equal(report.wakes.retries,waits.filter(ms=>ms===1).length)
  assert.equal(wakeDelay(0.1,true),1)
  assert.equal(wakeDelay(0.1,false),0)
  assert.equal(wakeDelay(0,true),0)
  assert.equal(wakeDelay(-1,true),0)
  assert.equal(wakeDelay(9,true),0)
})

test('panorama work counts measured submissions only, including a cold first frame',async()=>{
  const q={sample:max-2n,outputWidth:3,outputHeight:2}
  const scene={info:{hz:10,format:'PN01'},save:()=>[1]}
  const canvas={getContext:()=>({getImageData:()=>({data:new Uint8Array(24)})})}
  let clock=0,cold=false,calls=0
  const view={invalidate(){cold=true},events:()=>[],nextChange:r=>r.sample===max?null:r.sample+1n,
    draw(){throw Error('bypassed retained draw')},
    updatePanorama(){
      const pixelsDrawn=cold?6:1
      calls++
      cold=false
      return {pixelsDrawn}
    }}
  const report=await timedProbe(scene,view,q,canvas,()=>{clock+=100},()=>clock,30,true)
  assert.ok(calls>3)
  assert.deepEqual(unpackReport(packReport(report)).panorama,{mode:'retained',pixelsDrawn:8})
})

test('overdue samples split at the end of submission, including the final gap',()=>{
  const report={hz:10,samples:12,rows:[
    {offset:0,atMs:0,submitMs:300,next:2},
    {offset:5,atMs:515,submitMs:284.99,next:7},
    {offset:8,atMs:800,submitMs:800,next:10}
  ]}
  // Sample 2 ends as the first submission returns. Samples 3, 4 and
  // 7 expire later. The final submission runs past the sample window.
  const result=timedSummary(report)
  assert.equal(result.overdue,6)
  assert.equal(result.expiredBySubmit,3)
  assert.equal(result.expiredAfterSubmit,3)
  assert.equal(result.held,3)
})

test('timer stalls and slow draws give different overdue splits',async()=>{
  const slow=await simulate({sample:max-9n,change:2n,cost:300})
  assert.equal(slow.expiredBySubmit,3)
  assert.equal(slow.expiredAfterSubmit,0)
  const stalled=await simulate({sample:max-9n,change:2n,early:-150})
  assert.equal(stalled.expiredBySubmit,0)
  assert.equal(stalled.expiredAfterSubmit,3)
  const idle=await simulate({change:null,cost:35000})
  assert.equal(idle.expiredBySubmit+idle.expiredAfterSubmit,0)
})

test('late wake in a held sequence recovers the next deadline without an extra frame',async()=>{
  // At 100 Hz each pose lasts 80 ms. The timer returns 63 ms late,
  // leaving 17 ms before the next change, inside the usual frame path.
  const r=await simulate({sample:max-31n,hz:100,change:8n,early:-63,aligned:true})
  assert.deepEqual(r.waits.slice(0,4),[0,80,17,80])
  assert.deepEqual(r.report.rows.map(row=>row.offset),[0,14,16,30])
  assert.equal(wakeDelay(17,false,80),17)
  assert.equal(wakeDelay(17,false,20),0)
  assert.equal(wakeDelay(-1,false,80),0)
  assert.equal(wakeDelay(0.1,false,80),0)
})

test('residual waits never consume the retry slot or spin after a missed deadline',()=>{
  for(const ms of [-1,0,0.5,1,1.01,2,12.2,24.99,25,25.01]){
    assert.equal(wakeDelay(ms,false,25),ms>25?26:0)
    assert.equal(wakeDelay(ms,false,25.01),ms>1?Math.ceil(ms):0)
  }
})
