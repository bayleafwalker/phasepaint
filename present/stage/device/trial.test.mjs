import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {readFileSync as file,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {openProgram} from '../../../experiments/living/lifeblood/program.mjs'
import {probe} from './probe.mjs'
import {browserMs,order,verify,edition,digest,endGaps,recordWindow} from './trial.mjs'

const read=path=>file(new URL(path,import.meta.url))
const wasm=read('../../../experiments/living/lifeblood/life.wasm')
const frame=({width,height},data)=>({width,height,data})

test('a late timer in a different interval cannot explain a canvas gap',()=>{
  const {silence}=probe()
  const writes=[0,50,100,2600,2700,2800,2900,3000,3100,3200,3300,3400,3500,3600]
  const regular=Array.from({length:26},(_,i)=>100*i+100)
  const elsewhere=silence(writes,[0,...regular,3600])
  assert.equal(elsewhere.startMs,100)
  assert.equal(elsewhere.endMs,2600)
  assert.equal(elsewhere.timerMaxMs,1000)
  assert.equal(elsewhere.overlapMs,100)
  const clipped=silence(writes,[0,80,170,3250,3600])
  assert.equal(clipped.overlapMs,2430)
  assert.equal(clipped.timerMaxMs,3080)
  assert.equal(silence([200,2600],[200,2600]).overlapMs,2400)
  assert.throws(()=>silence(writes,[0,100,90,3600]),/Unordered/)
  assert.throws(()=>silence(writes,[0,3599]),/Different/)
})

test('the measurement sees a wrong hold and reads actual submitted lamp and water pixels',async()=>{
  const {landmarks:inspect}=probe()
  const ferry=await openProgram(wasm,gunzipSync(read('../../../experiments/living/ferry/last-ferry.qfp.gz')))
  const post=await openProgram(wasm,gunzipSync(read('../post/last-collection.qfp.gz')))
  assert.throws(()=>inspect(frame(ferry,ferry.draw(0)),'moored'),/eastern hold/)
  assert.throws(()=>inspect(frame(post,post.draw(0)),'post'),/57-letter/)
  for(const [scene,mode] of [[post,'post'],[ferry,'moored'],[ferry,'sailing']]){
    const water=new Set(),lamps=new Set()
    for(let i=0;i<120;i++){
      const phases=scene.phasesAt(i*9)
      if(mode==='post')phases[0]=[57,61]
      if(mode==='moored')phases[0]=[1,4]
      const v=inspect(frame(scene,scene.drawPhases(phases)),mode)
      water.add(v.water)
      lamps.add(v.light)
    }
    assert.ok(water.size>1)
    if(mode==='moored')assert.equal(lamps.size,1)
    else assert.ok(lamps.size>1)
  }
})

test('the observer detects actual changes in a reused pixel buffer',()=>{
  const {tracker}=probe()
  const image={data:new Uint8ClampedArray(128)}
  const changed=tracker(image)
  assert.equal(changed(image),false)
  image.data[127]=1
  assert.equal(changed(image),true)
  assert.equal(changed(image),false)
  image.data[127]=0
  assert.equal(changed(image),true)
  assert.throws(()=>changed({data:new Uint8ClampedArray(4)}),/size/)
})

test('stalled, mismatched and partial windows cannot be credited',()=>{
  const row={mode:'post',duration:4000,elapsedMs:4001,ms:4012,writes:200,updates:80,presentations:60,maxMs:130,edgeMs:23,water:12,lamps:4,writeMaxMs:88}
  verify(row)
  for(const bad of [{mode:'moored'},{mode:'still'},{water:1},{lamps:1},{writeMaxMs:3100},{maxMs:3000},{edgeMs:3500},{writes:0},{updates:0},{updates:201},{presentations:0},
    {elapsedMs:0},{ms:2500},{ms:8000}]){
    assert.throws(()=>verify({...row,...bad}))
  }
  assert.equal(order(false).find(([mode])=>mode==='post').slice(1).reduce((a,b)=>a*b),600000)
})

test('capture the rejected sample separately from valid display windows',()=>{
  const run={complete:false,display:true,windows:[]}
  const row={mode:'post',duration:60000,elapsedMs:60002,ms:60005,writes:810,updates:731,
    presentations:808,maxMs:180,edgeMs:90,water:12,lamps:10,writeMaxMs:187}
  recordWindow(run,row)
  assert.deepEqual(run.windows,[row])
  const lost={...row,edgeMs:2800}
  assert.throws(()=>recordWindow(run,lost),/feedback/)
  assert.equal(run.complete,false)
  assert.deepEqual(run.windows,[row])
  assert.deepEqual(run.rejected.row,lost)
  assert.match(run.rejected.reason,/edge/)
})

test('the recorded display and offscreen failures remain reproducible and earn no time',async()=>{
  const {summary}=await import('./report.mjs')
  const load=name=>JSON.parse(read(name+'-c966c3f.json'))
  const smoke=load('smoke')
  assert.equal(smoke.complete&&smoke.smoke,true)
  for(const name of ['smoke','partial-display','rejected-display','rejected-headless','rejected-load']){
    const data=load(name)
    assert.deepEqual(data.sha256,smoke.sha256)
    assert.throws(()=>summary(data,{}),/complete long trial/)
    for(const row of data.windows)verify(row,data.display)
    if(!name.startsWith('rejected'))continue
    const {row,reason}=data.rejected
    assert.throws(()=>verify(row,data.display),{message:reason})
    // Isolate each failure by replacing only its offending measurement.
    const key=data.display?'edgeMs':'writeMaxMs'
    assert(row[key]>2000)
    verify({...row,[key]:2000},data.display)
  }
})

test('the rejected Harbour runs fail the same continuity check with or without the timer',async()=>{
  const {summary}=await import('./report.mjs')
  // The checked-in reader can evolve. Compare all three digests with the
  // independent HTTPS measurement of the edition used for these trials.
  const {hashes}=JSON.parse(read('../proof/harbour-kotona.json'))
  assert.equal(hashes.manifest,'f4f7bdf0cd3b9ddfcedcfd44afe189846db1569151477675cb760c97fd9378a9')
  assert.equal(hashes.index,'10542c8e9020ec7a643ff1a5afd3360f12117fd9d0fe29ef6beacf34c29f083b')
  assert.equal(hashes.wasm,'b5edf1ea6727109d742f1483c7891cdecf383373302d6b1e1e2f62bad01da98b')
  const runs=[['headless-91b5915',7],['headless-91b5915-second',1],['timer-91b5915',0],['headless-91b5915-third',5]]
  for(const [name,minutes] of runs){
    const report=JSON.parse(read('rejected-'+name+'.json'))
    assert.deepEqual(report.sha256,hashes)
    assert.equal(report.display,false)
    const timer=name.startsWith('timer')
    assert.equal(report.diagnosticTimerMs,timer?100:undefined)
    assert.throws(()=>summary(report,{}),/complete long trial/)
    for(const row of report.windows)verify(row,false)
    assert.equal(report.windows.filter(r=>r.mode==='post').length,minutes)
    const {row,reason}=report.rejected
    assert.equal(row.mode,'post')
    assert.throws(()=>verify(row,false),{message:reason})
    assert(row.writeMaxMs>2000)
    verify({...row,writeMaxMs:2000},false)
    if(timer){
      assert.equal(row.timer.overlapMs,3889)
      assert(row.timer.overlapMs<row.timer.timerMaxMs&&row.timer.timerMaxMs<row.writeMaxMs)
    }
  }
})

test('CPU accounting omits processes that enter or leave and rejects reset counters',()=>{
  const p=(id,cpuTime)=>({id,type:'renderer',cpuTime})
  assert.deepEqual(browserMs([p(1,1),p(2,7)],[p(1,1.5),p(3,10)]),{browserCpuMs:500,processes:1,churn:2})
  assert.throws(()=>browserMs([p(1,5)],[p(1,4)]),/Bad CPU/)
  assert.throws(()=>browserMs([p(1,1)],[p(2,9)]),/Missing/)
  assert.throws(()=>browserMs([p(1,2)],[p(1,2)]),/Missing/)
  assert.throws(()=>browserMs([p(1,0)],[p(1,0)],true),/Missing/)
  assert.equal(browserMs([p(1,2)],[p(1,2)],true).browserCpuMs,0)
})

test('a different build or program cannot silently replace the measured bytes',t=>{
  const dir=mkdtempSync(join(tmpdir(),'phasepaint-verify-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const manifest={files:{},engine:{path:'engine.wasm'},works:[
    {id:'ferry',program:{path:'boat.qfp.gz'}},{id:'station',program:{path:'post.qfp.gz'}}]}
  const add=(name,body)=>{
    writeFileSync(join(dir,name),body)
    manifest.files[name]={bytes:body.length,sha256:digest(body)}
  }
  const save=()=>writeFileSync(join(dir,'edition.json'),JSON.stringify(manifest))
  add('index.html','test')
  add('engine.wasm',wasm)
  add('boat.qfp.gz',read('../../../experiments/living/ferry/last-ferry.qfp.gz'))
  add('post.qfp.gz',read('../post/last-collection.qfp.gz'))
  save()
  assert.equal(edition(dir).data.size,4)
  writeFileSync(join(dir,'index.html'),'edit')
  assert.throws(()=>edition(dir),/Changed asset/)
  add('index.html','test')
  add('engine.wasm','changed')
  save()
  assert.throws(()=>edition(dir),/Wrong public media/)
})

test('both ends of a moving window must have presentation feedback',()=>{
  const visible=s=>'wp_presentation_feedback#44.presented(0, '+s+', 0, 16680288, 0, 12, 7)'
  const trace=[0,1,2,7,10].map(visible).join('\n')
  assert.equal(endGaps(trace,1000,10000),3000)
  assert.equal(endGaps(trace,3000,8500),4000)
  assert.equal(endGaps('wp_presentation_feedback#3.discarded()',200,500),300)
})

test('headless observations are separate from physical measurements',()=>{
  const moving={mode:'post',duration:60000,elapsedMs:60000,writes:810,updates:768,lamps:10,water:12,writeMaxMs:187}
  verify(moving,false)
  assert.throws(()=>verify(moving,true),/Misaligned/)
  for(const field of ['presentations','ms','joules','estimatedJoules','watts','estimatedWatts','refreshNs','flags','p95Ms'])
    assert.throws(()=>verify({...moving,[field]:1},false),/Headless/)
  assert.throws(()=>verify({...moving,updates:0},false),/Stalled/)
})

test('the retained report binds every window and the entire continuous hold to the same edition',async()=>{
  const {summary}=await import('./report.mjs')
  const files=['/assets/life-a.wasm','/assets/ferry-b.qfp.gz','/assets/station-c.qfp.gz','/assets/ferry-d.png']
  const publication={data:new Map(files.map(f=>[f,true])),required:files.slice(0,3),hashes:{manifest:'v1'}}
  const windows=order(false).flatMap(([mode,duration,n=1])=>Array.from({length:n},()=>({
    mode,duration,elapsedMs:duration,
    writes:mode==='still'?0:40,updates:mode==='still'?0:35,
    lamps:mode==='moored'?1:10,water:12,writeMaxMs:121,
    processes:3,churn:0,browserCpuMs:100,memory:{nodes:10,jsEventListeners:8,usedSize:3000000}
  })))
  const report={complete:true,smoke:false,display:false,sha256:publication.hashes,requested:files,windows,
    continuous:{elapsedMs:600010,writes:401,maxGapMs:188}}
  assert.equal(summary(report,publication).at(-1).writes,400)
  const diagnostic=structuredClone(report)
  diagnostic.diagnosticTimerMs=100
  for(const row of diagnostic.windows)
    row.timer={startMs:0,endMs:row.writeMaxMs,overlapMs:96,timerMaxMs:121,callbacks:100}
  assert.equal(summary(diagnostic,publication).at(-1).timerOverlapMs,96)
  assert.throws(()=>summary({...diagnostic,diagnosticTimerMs:undefined},publication),/Unlabelled/)
  assert.throws(()=>summary({...diagnostic,diagnosticTimerMs:10},publication),/Unexpected timer/)
  for(const bad of [{startMs:1},{overlapMs:122},{callbacks:0},{timerMaxMs:95},{overlapMs:'96'},{startMs:null}]){
    const changed=structuredClone(diagnostic)
    Object.assign(changed.windows[0].timer,bad)
    assert.throws(()=>summary(changed,publication),/Invalid timer overlap/)
  }
  for(const patch of [{smoke:true},{complete:false},{display:true},{sha256:{manifest:'v2'}},
    {windows:windows.slice(1)},{requested:files.filter(f=>!f.includes('ferry-b'))},
    {continuous:{...report.continuous,writes:399}},{continuous:{...report.continuous,maxGapMs:8000}},
    {continuous:{...report.continuous,elapsedMs:580000}}]){
    assert.throws(()=>summary({...report,...patch},publication))
  }
  const physical={...report,display:true,meter:{method:'sampled'},windows:windows.map(r=>({
    ...r,ms:r.duration,estimatedJoules:r.duration/100,estimatedWatts:10,intervals:r.duration/100,
    maxSampleGapMs:111,presentations:r.mode==='still'?0:40,maxMs:200,edgeMs:100,
    refreshNs:r.mode==='still'?[]:[16680288]
  }))}
  assert.throws(()=>summary({...physical,rejected:{reason:'gap'}},publication),/rejected/)
  assert.equal(summary(physical,publication).at(-1).boardWatts,10)
  for(const patch of [{refreshNs:[6944444]},{estimatedWatts:1},{maxSampleGapMs:800},{intervals:0}]){
    const changed=structuredClone(physical)
    Object.assign(changed.windows[1],patch)
    assert.throws(()=>summary(changed,publication))
  }
})

test('64 possible changes of pose yield 58 actual image changes in the four-second hold',async()=>{
  const p=await openProgram(wasm,gunzipSync(read('../post/last-collection.qfp.gz')))
  assert.equal(p.hz,144)
  assert.deepEqual(p.schedule.slice(1),[[576,1,0],[288,1,0]])
  const moving=p.layers.filter(l=>l.clock>0)
  const edges=[],states=[],poses=[]
  for(let t=0;t<=576;t++){
    const turns=p.phasesAt(t)
    turns[0]=[57,61]
    const pose=moving.map(({clock,poses})=>{
      const [n,d]=turns[clock]
      return Math.floor(n*poses/d)
    }).join(',')
    if(pose!==poses.at(-1))poses.push(pose)
    const sha=digest(p.drawPhases(turns))
    if(sha!==states.at(-1)){states.push(sha);edges.push(t)}
  }
  assert.equal(states.at(-1),states[0])
  assert.equal(edges.at(-1),576)
  assert.equal(poses.length-1,64)
  assert.equal(states.length-1,58)
  assert.equal(new Set(states).size,57)
  const holds=edges.slice(1).map((tick,i)=>tick-edges[i])
  assert.equal(Math.min(...holds),3)
  assert.equal(Math.max(...holds),24)
})
