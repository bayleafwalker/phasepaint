// Controlled callback model. The real Blood renderer determines pixels,
// events and deadlines. All wall times and display slots here are synthetic.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {openEdition} from './request.mjs'
import {timedProbe,timedSummary} from './probe.mjs'
import {scanPoses} from './verify-probe.mjs'

const read=name=>readFileSync(new URL('../experiments/living/lifeblood/'+name,import.meta.url))
const scene=await openEdition(read('programs/north-mole.qfp.gz'),{life:read('life.wasm')})
const renderer=await scene.createRenderer()
const q=scene.restore(scene.save({sample:287n,outputWidth:137,outputHeight:55}))
const {hz}=scene.info
const slots=30*hz
// Cache one exact image per contiguous run for repeated sweeps.
const frames=[],events=[]
let run=-1,last
for(let offset=0;offset<slots;offset++){
  const request={...q,sample:q.sample+BigInt(offset)}
  const data=renderer.draw(request)
  const pixels=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
  if(!last?.equals(pixels)){
    last=Buffer.from(pixels)
    run++
  }
  frames.push(last)
  events.push([...renderer.events(request)])
}
const reference={
  draw:r=>frames[Number(r.sample-q.sample)],
  events:r=>events[Number(r.sample-q.sample)]
}
async function trial(refresh,earlyMs,legacy,clamp,phase,stall=0,busy){
  let long=0
  let now=0,callbacks=0,short=0,started=false,pixels
  const period=1000/refresh
  let interval=0
  const wait=delay=>{
    // The initial callback defines the time origin. After the measured
    // window the probe repaints its witnesses, outside the wake counts.
    if(!started){started=true;return}
    if(now>=30000)return
    callbacks++
    // Change only one decision in each control. The stall comparison
    // preserves 1 ms early retries and substitutes a frame callback
    // only for a remaining timer of 2–25 ms.
    if(stall&&delay>25&&++long%5===0)now+=stall
    if((stall||busy)&&legacy&&delay>1&&delay<=25)delay=0
    if(delay===1){
      if(legacy&&!stall&&!busy)delay=0
      else short++
    }
    if(delay)now+=delay>25?delay-earlyMs:Math.max(delay,clamp)
    else now=(Math.floor(now/period-phase+1e-8)+1+phase)*period
    if(busy){
      // These windows belong to the host clock. A later wake can
      // bypass a window without moving it for any subsequent wake.
      while(interval<busy.length&&now>=busy[interval][1])interval++
      if(interval<busy.length&&now>=busy[interval][0])now=busy[interval][1]
    }
  }
  const timed={
    draw:r=>{pixels=renderer.draw(r);now+=0.2},
    events:r=>renderer.events(r),
    nextChange:r=>renderer.nextChange(r)
  }
  const canvas={getContext:()=>({getImageData:()=>({data:pixels})})}
  const report=await timedProbe(scene,timed,q,canvas,wait,()=>now)
  const poses=scanPoses(reference,q,report)
  const {overdue}=timedSummary(report)
  // Ideal display grid with latest completed submission, no queue.
  // Exclude the initial draw's startup time from both policies.
  let row=0,staleSlots=0
  for(let i=0;i<30*refresh;i++){
    const at=(i+phase)*period
    if(at<0.2)continue
    while(row+1<report.rows.length&&report.rows[row+1].atMs+report.rows[row+1].submitMs<=at)row++
    const expected=Math.min(slots-1,Math.floor(at*hz/1000))
    if(!frames[expected].equals(frames[report.rows[row].offset]))staleSlots++
  }
  assert.equal(poses.runs,run+1)
  if(!legacy||stall||busy)assert.equal(report.wakes.retries,short)
  return [overdue,poses.missed,poses.delayed,staleSlots,callbacks,short]
}
try{
  console.log('Eight offsets per cell. Totals [overdue, missed, delayed, stale display slots, callbacks, retries]')
  for(const [caseName,early,clamp,stall] of [['on time',0,1],['early',0.8,1],['clamped',0.8,4],['late',-8,4],['stall',0,4,65]]){
    for(const refresh of [30,60,90,120,144,240]){
      const results=[]
      for(const legacy of [true,false]){
        const totals=Array(6).fill(0)
        for(let i=0;i<8;i++){
          const values=await trial(refresh,early,legacy,clamp,(i+.5)/8,stall)
          values.forEach((value,k)=>totals[k]+=value)
        }
        results.push(totals)
      }
      const [old,current]=results
      if(stall){
        assert.equal(current[1],0)
        assert.ok(current[2]<=old[2])
        assert.ok(current[3]<old[3])
        assert.ok(current[4]<old[4])
      }
      if(!stall&&early<=0)assert.deepEqual(current,old)
      if(early>0&&refresh<=90)assert.ok(current[2]<old[2])
      console.log(caseName,refresh,old.join(','),'->',current.join(','))
    }
  }
  // Drift across the 12 Hz pose sequence instead of aligning injected
  // work to callbacks. Use exactly the same 72 intervals per trial.
  for(const duration of [35,65,110]){
    const busy=Array.from({length:72},(_,i)=>{
      const start=79+i*413
      return [start,start+duration]
    })
    for(const refresh of [30,60,90,120,144,240]){
      const sums=[Array(6).fill(0),Array(6).fill(0)]
      for(let i=0;i<8;i++){
        for(const [index,legacy] of [true,false].entries()){
          const values=await trial(refresh,0,legacy,4,(i+.5)/8,0,busy)
          values.forEach((value,k)=>sums[index][k]+=value)
        }
      }
      const [control,recovery]=sums
      if(duration===35)assert.deepEqual(recovery,control)
      else{
        assert.equal(recovery[1],control[1])
        assert.equal(recovery[1]>0,duration===110)
        assert.ok(recovery[2]<=control[2])
        assert.ok(recovery[3]<control[3]&&recovery[4]<control[4])
      }
      console.log('fixed',duration,refresh,sums[0].join(','),'->',sums[1].join(','))
    }
  }
}finally{renderer.close();scene.close()}
