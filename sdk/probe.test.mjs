import test from 'node:test'
import assert from 'node:assert/strict'
import {witnessGrid,timedProbe,timedSummary,checkpoints,wakeDelay} from './probe.mjs'

const max=(1n<<64n)-1n
async function simulate({sample=0n,hz=10,change=null,cost=0,seconds}={}){
  const scene={info:{hz,format:'PN01'},save:()=>[1]}
  const q={sample,outputWidth:1,outputHeight:1}
  const waits=[]
  let now=0,reads=0,painted
  const renderer={
    draw:r=>{painted=r.sample;now+=cost},
    events:r=>[String(r.sample)],
    nextChange:r=>change===null||r.sample+change>max?null:r.sample+change
  }
  const canvas={getContext:()=>({getImageData(){
    reads++
    return {data:Uint8Array.of(Number(painted&255n),0,0,255)}
  }})}
  const report=await timedProbe(scene,renderer,q,canvas,ms=>{
    waits.push(ms)
    now+=ms||10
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
    assert.deepEqual(busy.wakes,{frames:busy.draws,timers:0})
    const idle=await simulate({seconds})
    assert.equal(idle.report.elapsedMs,seconds*1000)
    assert.deepEqual(idle.wakes,{frames:0,timers:1})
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
