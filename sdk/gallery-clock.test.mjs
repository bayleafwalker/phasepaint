// Fixed service times isolate worker queueing from host load. Exercise
// the session's real clocks, deadlines, pause and seek with a costed draw.
import test from 'node:test'
import assert from 'node:assert/strict'
import {bindSession} from './playback-session.mjs'
import {channels} from './playback-pool.mjs'

const hz=120
const duration=3000
const periods=[5,10,5,10,0,10,10,10,10,0]
const costs=[5164,115,18244,92,1600,2350,91,5046,1403,400]

function placement(weighted){
  const pool=channels({workers:2})
  try{
    return periods.map((period,i)=>pool.reserve({maxPixels:256*140,maxBytes:4096,maxDecodedBytes:8192},
      undefined,weighted?{drawUs:costs[i],drawHz:period?hz/period:1/duration*1000}:undefined).lane)
  }finally{pool.close()}
}

async function replay(weighted,stagger,scale){
  const lanes=placement(weighted)
  const rows=[]
  for(const lane of new Set(lanes)){
    let now=0,id=0
    const queue=new Map()
    function add(at,fn){
      queue.set(++id,{at,fn})
      return id
    }
    function run(){
      let steps=0
      while(queue.size){
        const [key,{fn,at}]=[...queue].sort((a,b)=>a[1].at-b[1].at)[0]
        queue.delete(key)
        now=Math.max(now,at)
        fn()
        assert.ok(++steps<10000,'worker never went idle')
      }
    }
    const clock={
      performance:{now:()=>now,timeOrigin:0},
      setTimeout:(fn,delay)=>add(now+delay,fn),
      clearTimeout:key=>queue.delete(key),
      requestAnimationFrame:fn=>add((Math.floor(now*60/1000)+1)*1000/60,fn),
      cancelAnimationFrame:key=>queue.delete(key)
    }
    const active=[]
    for(const [i,owner] of lanes.entries()){
      if(owner!==lane)continue
      const step=BigInt(periods[i])
      const offset=stagger?i*4:0
      const records=[]
      let cold=true
      const scene={
        info:{hz,format:'PN01'},save:q=>q,restore:q=>q,preflightPlayback(){},close(){},
        createRenderer:async()=>({
          draw({sample}){
            const start=now
            if(!cold)now+=costs[i]*scale/1000
            records.push({sample:Number(sample),start,end:now})
            cold=false
          },
          nextChange:({sample})=>step?(sample/step+1n)*step:null,
          events:()=>[],close(){}
        })
      }
      const player=bindSession(scene,{request:{sample:0n,outputWidth:256,outputHeight:140},trace:512},
        error=>{throw error},clock)
      await player.attach(new EventTarget(),false)
      active.push(player)
      player.command('playAt',offset)
      const stop=offset+duration
      add(stop,()=>{
        const arrival=now
        const paused=player.command('pause')
        assert.equal(paused.running,false)
        const elapsed=arrival-offset
        assert.equal(paused.record.sample,BigInt(Math.floor(elapsed*hz/1000)))
        assert.equal(paused.draws,records.length)
        assert.deepEqual(paused.record,player.command('snapshot').record)
        const gaps=records.slice(1).map(({sample,start},j)=>{
          const due=Number((BigInt(records[j].sample)/step+1n)*step)
          assert.ok(sample>=due)
          assert.equal(sample,Math.floor((start-offset)*hz/1000))
          return start-offset-due*1000/hz
        })
        const runs=step?duration*hz/1000/periods[i]:1
        const inTime=step?records.filter(r=>r.end-offset<(Math.floor(r.sample/periods[i])+1)*periods[i]*1000/hz&&r.end<stop):records
        rows[i]={lane,missed:runs-inTime.length,queueMs:arrival-stop,replyMs:now-stop,
          lateMs:Math.max(0,...gaps)}
      })
    }
    run()
    for(const player of active)player.close()
  }
  return rows
}

test('mixed gallery deadline replay',async t=>{
  const original=globalThis.Worker
  globalThis.Worker=class{
    postMessage({value}){value.close()}
    terminate(){}
  }
  t.after(()=>{if(original===undefined)delete globalThis.Worker;else globalThis.Worker=original})
  for(const scale of [1,1.5,2])for(const stagger of [false,true]){
    const pixels=await replay(false,stagger,scale)
    const timed=await replay(true,stagger,scale)
    const max=(rows,key)=>Math.max(...rows.map(r=>r[key]))
    const missed=rows=>rows.reduce((n,r)=>n+r.missed,0)
    assert.equal(missed(timed),0)
    if(scale===2)assert.ok(missed(pixels)>0)
    assert.ok(max(timed,'queueMs')<max(pixels,'queueMs'))
    assert.ok(max(timed,'replyMs')<=max(pixels,'replyMs'))
    if(process.env.PP_REPORT)console.log(JSON.stringify({scale,stagger,pixels,timed}))
  }
})

test('start anchors survive delayed delivery, early pause, suspension and clock wrap limits',async()=>{
  let now=100
  const clock={performance:{timeOrigin:9000,now:()=>now},setTimeout:()=>1,clearTimeout(){}}
  const drawn=[]
  const scene={
    info:{hz:100,format:'LFB1'},save:q=>q,restore:q=>q,preflightPlayback(){},close(){},
    createRenderer:async()=>({
      draw:q=>drawn.push(q.sample),events:()=>[],
      nextChange:q=>q.sample===last?null:q.sample===last-1n?last:q.sample+5n,close(){}
    })
  }
  const last=(1n<<64n)-1n
  const request={sample:11n,outputWidth:1,outputHeight:1}
  const view=bindSession(scene,{request},assert.fail,clock)
  const canvas=new EventTarget()
  await view.attach(canvas,false)
  const cmd=view.command
  for(const bad of [NaN,Infinity,-1,null,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>cmd('playAt',bad),/start/)
  cmd('playAt',9300)
  assert.throws(()=>cmd('playAt',9400),/playing/)
  now=140
  assert.equal(cmd('pause').record.sample,11n)
  cmd('playAt',9300)
  cmd('hidden',true)
  now=170
  cmd('hidden',false)
  canvas.dispatchEvent(new Event('contextlost'))
  now=190
  canvas.dispatchEvent(new Event('contextrestored'))
  now=320
  assert.equal(cmd('pause').record.sample,13n)
  assert.deepEqual(drawn,[11n,11n])
  assert.equal(cmd('playAt',9100).record.sample,35n)
  assert.deepEqual(drawn,[11n,11n,35n])
  cmd('pause')
  cmd('set',{...request,sample:last-1n})
  const end=cmd('playAt',9000)
  assert.equal(end.record.sample,last)
  assert.equal(end.playing,false)
  assert.equal(drawn.at(-1),last)
  view.close()
})

test('followers rejoin directly across suspension, late opens and canvas loss',async()=>{
  let now=0
  const timers=new Set()
  const clock={performance:{timeOrigin:2000,now:()=>now},
    setTimeout(fn){timers.add(fn);return fn},clearTimeout:fn=>timers.delete(fn)}
  const last=(1n<<64n)-1n
  const request={sample:9007199254740993n,outputWidth:1,outputHeight:1}
  async function create(hidden=false){
    const drawn=[],canvas=new EventTarget()
    const scene={
      info:{hz:100,format:'LFB1'},save:q=>q,restore:q=>q,preflightPlayback(){},close(){},
      createRenderer:async()=>({
        draw:q=>drawn.push(q.sample),events:q=>[String(q.sample%2n)],
        nextChange:q=>q.sample===last?null:q.sample+1n,close(){}
      })
    }
    const view=bindSession(scene,{request},assert.fail,clock)
    await view.attach(canvas,hidden)
    return {canvas,drawn,view,cmd:view.command}
  }
  const a=await create()
  a.cmd('followAt',{epoch:2020,page:20})
  now=15
  a.cmd('hidden',true)
  assert.equal(timers.size,0)
  now=1000025
  const b=await create(true)
  b.cmd('followAt',{epoch:2020,page:20})
  const c=await create()
  const live=c.cmd('followAt',{epoch:2020,page:20})
  assert.equal(live.record.sample,request.sample+100000n)
  for(const entry of [a,b]){
    assert.equal(entry.drawn.length,entry===a?1:0)
    const resumed=entry.cmd('hidden',false)
    assert.deepEqual(resumed.record,live.record)
    assert.deepEqual(resumed.events,live.events)
    assert.equal(entry.drawn.length,entry===a?2:1)
  }
  now+=5
  a.canvas.dispatchEvent(new Event('contextlost'))
  now+=5000
  a.canvas.dispatchEvent(new Event('contextrestored'))
  assert.equal(a.drawn.length,3)
  assert.equal(a.drawn.at(-1),request.sample+100501n)
  assert.deepEqual(a.cmd('pause').record,c.cmd('pause').record)
  b.cmd('hidden',true)
  const hiddenDraws=b.drawn.length
  b.canvas.dispatchEvent(new Event('contextlost'))
  b.canvas.dispatchEvent(new Event('contextrestored'))
  assert.equal(b.drawn.length,hiddenDraws)
  const held=b.cmd('pause').record
  now+=10000
  assert.deepEqual(b.cmd('hidden',false).record,held)
  assert.equal(b.drawn.length,hiddenDraws+1)
  b.cmd('play')
  now+=10
  assert.equal(b.cmd('pause').record.sample,held.sample+1n)
  a.cmd('set',{...request,sample:last-1n})
  a.cmd('followAt',{epoch:2000+now,page:now})
  a.cmd('hidden',true)
  now+=100
  assert.equal(a.cmd('hidden',false).playing,false)
  assert.equal(a.drawn.at(-1),last)
  for(const entry of [a,b,c])entry.view.close()
  assert.equal(timers.size,0)
})

test('pauseAt uses the requested page time even after a worker passed it',async()=>{
  let now=1000
  const clock={performance:{timeOrigin:5000,now:()=>now},setTimeout:()=>1,clearTimeout(){}}
  const drawn=[]
  const origin=(1n<<64n)-1000n
  const scene={
    info:{hz:144,format:'LFB1'},save:q=>q,restore:q=>q,preflightPlayback(){},close(){},
    createRenderer:async()=>({
      draw:q=>drawn.push(q.sample),events:q=>[String(q.sample)],
      nextChange:q=>q.sample+1n,close(){}
    })
  }
  const view=bindSession(scene,{request:{sample:origin,outputWidth:1,outputHeight:1}},assert.fail,clock)
  await view.attach(new EventTarget(),false)
  const cmd=view.command
  assert.throws(()=>cmd('pauseAt',300),/follow/)
  cmd('followAt',{epoch:5200,page:150.125})
  assert.equal(drawn.at(-1),origin+115n)
  for(const time of [100,NaN,Infinity,-5])
    assert.throws(()=>cmd('pauseAt',time),/pause/)
  now=2200
  const result=cmd('pauseAt',650.125)
  assert.equal(result.playing,false)
  assert.equal(result.record.sample,origin+72n)
  assert.deepEqual(result.events,[String(origin+72n)])
  assert.equal(drawn.at(-1),result.record.sample)
  assert.throws(()=>cmd('pauseAt',650.125),/follow/)
  cmd('followAt',{epoch:7200,page:2150.125})
  cmd('hidden',true)
  now+=2000
  const count=drawn.length
  assert.equal(cmd('pauseAt',2650.124).record.sample,origin+143n)
  assert.equal(drawn.length,count)
  cmd('hidden',false)
  assert.equal(drawn.at(-1),origin+143n)
  view.close()
})
