import test from 'node:test'
import assert from 'node:assert/strict'
import {requestCodec} from './media/record.mjs'
import {crc} from './media/index.mjs'
import {compileTake,compilePerformance} from './take.mjs'
import {bindSession} from './playback-session.mjs'

const max=(1n<<64n)-1n
function fixture({check=()=>{},format='LFB1',step=null}={}){
  const info={hz:144,width:64,height:32,clocks:['wind','light'],format}
  const timers=new Map(),canvas=new EventTarget(),drawn=[]
  let now=0,id=0
  const clock={performance:{timeOrigin:2000,now:()=>now},
    setTimeout(fn,delay){timers.set(++id,{fn,delay});return id},
    clearTimeout(id){timers.delete(id)}}
  const scene={info,...requestCodec({...info,id:1,size:2},crc),preflightPlayback:check,
    close(){this.closed=true},
    createRenderer:async()=>({draw:q=>drawn.push(q),close(){},
      events:q=>q.phases.wind?.[0]===1?['gust']:[],
      nextChange:q=>step&&q.sample+step<=max?q.sample+step:null})}
  return {scene,canvas,clock,drawn,timers,now:t=>{now=t},
    fire(t){
      assert.equal(timers.size,1)
      const [key,{fn}]=timers.entries().next().value
      timers.delete(key)
      now=t
      fn()
    },
    async open(take,timeUs=0n){
      const session=bindSession(scene,{take,timeUs},assert.fail,clock)
      await session.attach(canvas,false)
      return session
    }}
}

test('sleep until the key even at the last painting sample, then jump back and resize',async()=>{
  const f=fixture()
  const wire=compileTake(f.scene,[{us:0,request:{sample:max}},
    {us:3600000000,request:{sample:5,outputWidth:42,phases:{wind:[1,3]}}},
    {us:7200000000,request:{sample:0}}])
  const s=await f.open(wire),cmd=s.command
  assert.equal(cmd('play').wakeUs,3600000000n)
  assert.equal([...f.timers.values()][0].delay,3600000)
  f.fire(3599999.75)
  assert.equal(f.drawn.length,1)
  f.fire(3600000)
  assert.equal(f.canvas.width,42)
  assert.deepEqual(cmd('snapshot').events,['gust'])
  assert.equal(f.drawn.at(-1).sample,5n)
  f.fire(7200010)
  assert.equal(f.drawn.at(-1).sample,1n)
  assert.equal(f.timers.size,0)
  assert.equal(cmd('snapshot').wakeUs,null)
  assert.equal(cmd('seekTime',max).playing,false)
  assert.equal(cmd('seekTime',0n).timeUs,0n)
  s.close()
})

test('camera edits preserve partial samples, a late callback seeks directly, rejected seeks keep running',async()=>{
  const f=fixture({step:1n})
  const keys=Array.from({length:51},(_,i)=>({us:i*1000,request:{outputWidth:i+1}}))
  const s=await f.open(compileTake(f.scene,keys)),cmd=s.command
  cmd('play')
  assert.throws(()=>cmd('seekTime',-1))
  assert.throws(()=>cmd('seekTime',max+1n))
  f.fire(6)
  assert.equal(cmd('snapshot').wakeUs,6945n)
  f.fire(51)
  assert.equal(f.drawn.length,3)
  assert.equal(f.drawn[2].sample,7n)
  assert.equal(f.canvas.width,51)
  assert.equal(cmd('set',{sample:2}).timeUs,undefined)
  assert.equal(cmd('seekTime',5000).timeUs,5000n)
  assert.equal(cmd('pause').timeUs,5000n)
  s.close()
  assert.equal(f.timers.size,0)
})

test('local time freezes while hidden or lost, a follower rejoins and can pause before the current key',async()=>{
  const f=fixture()
  const wire=compileTake(f.scene,[{us:0,request:{}},{us:10000,request:{phases:{wind:[1,4]}}}])
  const s=await f.open(wire,500n),cmd=s.command
  cmd('play')
  f.now(3)
  assert.equal(cmd('hidden',true).timeUs,3500n)
  f.now(200)
  cmd('hidden',false)
  f.now(201)
  f.canvas.dispatchEvent(new Event('contextlost'))
  assert.throws(()=>cmd('snapshot'))
  f.now(500)
  f.canvas.dispatchEvent(new Event('contextrestored'))
  assert.equal(cmd('pause').timeUs,4500n)
  cmd('followAt',{epoch:2500,page:500})
  cmd('hidden',true)
  f.now(800)
  assert.deepEqual(cmd('hidden',false).events,['gust'])
  assert.equal(cmd('pauseAt',505.499).timeUs,9999n)
  assert.deepEqual(cmd('snapshot').events,[])
  s.close()
})

test('a later oversize camera rejects before attach, including when opening at another key',()=>{
  const f=fixture({check:q=>{if(q.outputWidth>64)throw RangeError('view too big')}})
  const take=compileTake(f.scene,[{us:0,request:{}},{us:2,request:{outputWidth:65}}])
  assert.throws(()=>bindSession(f.scene,{take},assert.fail,f.clock),/view too big/)
  assert.equal(f.scene.closed,true)
})

test('check the panorama motion envelope once or fall back to every held key',async()=>{
  for(const format of ['TD01','TC01']){
    const source={channels:['drive'],frames:[0,1,2].map(ms=>({ms,value:()=>[ms,3]}))}
    let calls=0
    const f=fixture({format:'PN01',check:()=>calls++})
    const take=compilePerformance(f.scene,source,{wind:'drive'},{},format)
    const s=await f.open(take)
    assert.equal(calls,1)
    s.close()
    const g=fixture({format:'PN01',check:q=>{
      if(!q.phases.wind)throw RangeError('sweep')
      if(q.phases.wind[0]===2)throw RangeError('late key')
    }})
    assert.throws(()=>bindSession(g.scene,{take},assert.fail,g.clock),/late key/)
  }
})
