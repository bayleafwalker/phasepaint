import test from 'node:test'
import assert from 'node:assert/strict'
import {advance, initial, visitor, demo, validate, encode, decode} from './driver.mjs'

const run = (p, signals, frames, dt = 1/60) => {
  for (let i=0; i<frames; ++i) p = advance(p, signals, dt)
  return p
}

test('direct response, integrated shimmer and gentle decay are distinct channels', () => {
  const loud = {voice:1}
  const p = Object.freeze(initial())
  assert.equal(advance(p,loud,0).voice,0)
  const onset = advance(p,loud,1/60)
  assert.ok(onset.voice > .3 && onset.voice < .7)
  const peak = run(p,loud,5)
  assert.ok(peak.voice > .95)
  const tail = run(peak,{},15)
  assert.equal(tail.shimmer,peak.shimmer)
  assert.ok(tail.voice < .1 && tail.glow > .1)
  const integrate = (voice, n) => run(p,{voice},n).shimmer
  assert.ok(Math.abs(integrate(.5,60)-integrate(1,30)) < 1e-10)
  const wrapped = advance({...p,shimmer:.999},loud,.1)
  assert.ok(wrapped.shimmer > 0 && wrapped.shimmer < .1)
})

test('large steps, held smile, shock envelope and simultaneous seasonal change', () => {
  const all = {voice:10, yaw:3, tilt:-4, mood:1, smile:1, shock:true}
  const start = initial()
  const p = advance(start,all,1/60)
  assert.ok(p.yaw > p.sway && p.sway >= 0 && p.yaw <= 6/60)
  assert.ok(p.tilt < 0 && p.tilt >= -6/60)
  assert.ok(p.mood > start.mood && p.mood <= start.mood + .15/60)
  assert.equal(p.bloom,0)
  assert.equal(p.drop,0)
  assert.ok(run(p,all,10).drop > 0)
  assert.equal(run(p,all,10).bloom,0)
  const full = run(p,all,200)
  assert.equal(full.drop,1)
  assert.equal(full.bloom,1)
  assert.ok(full.mood > .3 && full.glow > .95 && full.shimmer !== p.shimmer)
  assert.equal(advance(advance(full,{},.01),all,.01).drop,0)
  assert.equal(run(full,{},200).bloom,0)
  assert.deepEqual(advance(p,all,99),advance(p,all,.1))
  assert.deepEqual(advance(p,all,NaN),advance(p,all,0))
  assert.ok(validate(advance(p,{yaw:Infinity, voice:NaN, bird:-1, smile:'1'},.1)))
})

test('one-frame shock stays readable and resumes exactly from a saved phase',()=>{
  let p=advance(initial(),{shock:true},1/60)
  assert.equal(p.shock,1)
  assert.equal(p.drop,0)
  const saved=decode(encode([p]))[0]
  let consecutive=0
  for(let i=0;i<60;i++){
    p=advance(p,{},1/60)
    if(p.shock>0)consecutive++
  }
  assert.equal(consecutive,60,'the pulse remains present through a one second read window')
  assert.ok(p.shock<.3&&p.shock>0,'the envelope visibly settles instead of snapping off')
  assert.ok(p.drop>0,'the startled leaf fall advances while the pulse settles')
  const resumed=advance(saved,{},1/60)
  assert.deepEqual(resumed,advance(advance(initial(),{shock:true},1/60),{},1/60))
  assert.ok(validate({...saved,shock:.37}))
})

test('identity selects a stable visitor, repeated samples let it settle', () => {
  const bird = visitor('Kingfisher 🐦')
  assert.ok(bird > 0 && bird <= 0xffffffff)
  assert.equal(visitor('Kingfisher 🐦'),bird)
  const flying = advance(initial(),{bird},.05)
  assert.equal(flying.landing,0)
  const perch = run(flying,{bird},180)
  assert.equal(perch.landing,1)
  assert.equal(perch.bird,bird)
  assert.equal(advance(perch,{bird:visitor('Dipper')},.01).landing,0)
  assert.equal(advance(perch,{bird:0},.01).bird,0)
})

test('demo covers all seasons and exact replay can resume mid-motion', () => {
  let phase = initial()
  const frames = [phase]
  for(let i=0;i<4320;i++){
    phase = advance(phase,demo(i/60),1/60)
    assert.ok(validate(phase))
    frames.push(phase)
  }
  assert.ok(Math.max(...frames.map(p=>p.mood)) > .99)
  assert.ok(frames.some(p=>p.bloom > .9))
  assert.ok(frames.some(p=>p.drop < .1))
  const saved = encode(frames)
  const replay = decode(saved)
  assert.deepEqual(replay,frames)
  assert.deepEqual(advance(replay[200],demo(200/60),1/60),frames[201])
})

test('saved phase replay restores its captured overlay layout',()=>{
  const frames=[initial(),advance(initial(),{voice:.8,smile:1,bird:visitor('Reed')},1/60)]
  const layout={scale:.55,anchor:'right',water:false,effects:false}
  const restored=decode(encode(frames,layout))
  assert.deepEqual(restored,frames)
  assert.deepEqual(restored.layout,layout)
  for(const bad of [{...layout,scale:2},{...layout,anchor:'floating'},
    {...layout,water:0},{...layout,extra:true}])assert.throws(()=>encode(frames,bad))
  assert.equal(decode(encode(frames)).layout,undefined)
})

test('reject out of range, extra data, schema drift and reversed replay', () => {
  const p = initial()
  for (const bad of [null, [], {}, {...p,voice:-1}, {...p,wind:Infinity},
    {...p,bird:2.4}, {...p,shimmer:1}, {...p,time:-1}, {...p,raw:'text'}]){
    assert.equal(validate(bad),false)
    assert.throws(()=>encode([bad]))
  }
  assert.throws(()=>encode([]))
  assert.throws(()=>encode(Array(18001).fill(p)))
  assert.throws(()=>encode([{...p,time:2},p]))
  assert.throws(()=>decode('{}'))
  assert.throws(()=>decode(encode([p]).replace('"voice"','"media"')))
})

test('supplied voice steps reach 95 percent inside 100 ms of simulated updates', () => {
  for (const hz of [15,24,30,50,60,90,120,144,240]) {
    const n = Math.ceil(hz/10) - 1
    const p = run(initial(),{voice:1},n,1/hz)
    assert.ok(p.voice >= .95, `${hz} Hz, ${n} steps reached ${p.voice}`)
  }
})

test('voice denial, recovery and numeric feedback keep phase state bounded', () => {
  let p=initial()
  const trace=[
    ...Array(24).fill({voice:.18}), ...Array(20).fill({voice:.82}),
    ...Array(90).fill({}), ...Array(18).fill({voice:.66}),
    ...Array(24).fill({voice:0})
  ]
  const states=[]
  for(let i=0;i<trace.length;i++){
    p=advance(p,trace[i],i%3===0?1/30:1/60)
    states.push(p)
    assert.ok(validate(p))
    assert.ok(p.voice>=0&&p.voice<=1&&p.glow>=0&&p.glow<=1&&p.shimmer>=0&&p.shimmer<1)
  }
  const denied=states[24+20+90-1]
  const resumed=states[24+20+90]
  assert.equal(denied.shimmer,states[43].shimmer,'silence pauses integrated loudness')
  assert.ok(denied.glow<states[43].glow,'denial decays the visible voice tail')
  assert.ok(resumed.shimmer>denied.shimmer&&resumed.shimmer-denied.shimmer<.02,
    'recovery resumes phase without a jump')
  assert.ok(states.at(-1).voice<.08)
  const input={voice:NaN,smile:Infinity,yaw:-9,tilt:9,mood:2}
  const copy={...input}
  assert.ok(validate(advance(initial(),input,.1)))
  assert.deepEqual(input,copy,'the driver never mutates supplied signals')
  const saved=encode([states[5],advance(states[5],{voice:.4,bird:visitor('private visitor')},1/60)])
  assert.doesNotMatch(saved,/private visitor|audio|video|raw/i)
  assert.ok(decode(saved).every(frame=>validate(frame)))
})

test('smile bloom has a hold threshold, ordered accumulation and prompt release',()=>{
  let p=initial()
  p=run(p,{smile:.54},30)
  assert.equal(p.held,0)
  assert.equal(p.bloom,0)
  p=run(p,{smile:.8},24)
  assert.equal(p.held,.25)
  assert.ok(p.bloom>0&&p.bloom<.5)
  const open=run(p,{smile:1},50)
  assert.equal(open.bloom,1)
  const closing=advance(open,{smile:.34},1/60)
  assert.ok(closing.bloom<open.bloom)
  assert.equal(closing.held,0)
  assert.ok(validate(closing))
})

test('smile hysteresis absorbs tracker chatter around the engagement threshold',()=>{
  let p=initial(),peak=0
  for(let i=0;i<180;i++){
    p=advance(p,{smile:i%2?.6:.5},1/60)
    peak=Math.max(peak,p.bloom)
  }
  assert.equal(p.held,.25,'alternating tracker samples retain the engaged hold')
  assert.ok(peak>.9,'authored blossoms complete opening through threshold chatter')
  assert.equal(advance(p,{smile:.34},1/60).held,0,'a clear release exits the hold')
})

test('tracking accepts missing samples as neutral targets and bounds fast reversals',()=>{
  let p=run(initial(),{yaw:.85,tilt:-.7},30)
  assert.ok(p.yaw>.75&&p.tilt<-.6)
  const lost=advance(p,{},1/30)
  assert.ok(lost.yaw<p.yaw&&lost.tilt>p.tilt,'lost tracking eases toward center')
  const reversed=advance(lost,{yaw:-1,tilt:1},.1)
  assert.ok(reversed.yaw>=lost.yaw-.5&&reversed.tilt<=lost.tilt+.4,
    'a fast tracking reversal is slew limited')
  assert.ok(reversed.sway!==p.sway,'secondary motion follows smoothed head turn')
  assert.ok(validate(reversed))
})

test('reject damaged numeric rows, oversized or non-array payloads', () => {
  const blob = JSON.parse(encode([initial()]))
  const row = blob.rows[0]
  for (const rows of [[row.slice(1)], [row.concat(0)], [null], [''], {}, []])
    assert.throws(()=>decode(JSON.stringify({...blob,rows})))
  for (let i=0;i<row.length;i++) {
    for (const value of ['0',null,{},[],false]) {
      const bad = row.with(i,value)
      assert.throws(()=>decode(JSON.stringify({...blob,rows:[bad]})))
    }
  }
  assert.throws(()=>decode(' '.repeat(10_000_001)))
})

test('layout follows each frame through reverse seeks and interrupted takes',()=>{
  const a={scale:.5,anchor:'right',water:true,effects:true}
  const b={...a,water:false,anchor:'left'}
  const frames=[initial(),advance(initial(),{},.1),advance(initial(),{},.2)]
  const data=encode(frames,a,[a,b,b])
  const restored=decode(data)
  assert.deepEqual(restored.layouts,[a,b,b])
  assert.deepEqual(restored,frames)
  const log=JSON.parse(data)
  assert.equal(log.version,3)
  for(const layouts of [[],[a,b], [a,b,{...b,scale:2}],[a,null,b]])
    assert.throws(()=>decode(JSON.stringify({...log,layouts})))
  assert.throws(()=>encode(frames,a,[a,b]))
})
