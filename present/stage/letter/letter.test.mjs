import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync, openSync, closeSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { exampleCases } from '../../../experiments/materials/event/cases.mjs'
import { openProgram } from '../../../experiments/living/lifeblood/program.mjs'
import { render } from '../../../experiments/living/render.mjs'
import { binding, compile } from './build.mjs'
import { painting } from './scene.mjs'

const read = name => readFileSync(new URL(name,import.meta.url))
const pack = read('letter-357.qfp.gz')
const record = JSON.parse(read('letter-357.json'))
const {scene} = painting(record)
const p = await openProgram(read('../../../experiments/living/lifeblood/life.wasm'),gunzipSync(pack))
const turns = (a,b) => [[a,32],[b,32]]
const names = (a,b) => [a>=21 && 'ack',b>=21 && 'dead'].filter(Boolean)
const coral = 0xff7062

test('the first differing completion has the same tick and ordinal in both recordings',()=>{
  const example = exampleCases().find(c=>c.data.focus===357)
  const {data} = example
  assert.deepEqual(binding(example),record)
  const {focus,tickHz,decisionTick,ordinal,attempt,branches} = record
  assert.deepEqual([focus,tickHz,decisionTick,ordinal,attempt],[357,3600,19820,1591,3])
  assert.deepEqual(branches,[
    {clock:'early',recoveryTick:19820,outcome:'ack'},
    {clock:'late',recoveryTick:19821,outcome:'dead'}
  ])
  const [a,b] = example.runs.map(r=>r.events)
  assert.equal(a.findIndex((e,i)=>e.kind!==b[i].kind),ordinal-1)
  assert.deepEqual(record.approach.map(e=>[e.tick,e.ordinal]),[
    [14240,1065],[14240,1066],[14420,1079],[16220,1215],
    [16220,1216],[16400,1232],[18200,1421],[19640,1573]
  ])
  // Rounding both recovery edits to the same time contradicts the late ledger.
  data.branches[1].edits[0].tick = decisionTick
  assert.throws(()=>binding(example),/contradicts the recorded queue policy/)
})

function checkFork(frame,a,b) {
  function pigment(x,y) {
    const k=4*(y*160+x)
    return (frame[k]<<16) + (frame[k+1]<<8) + frame[k+2]
  }
  assert.equal(pigment(42,13),0xffdf9a,'moon')
  assert.equal(pigment(151,15),0x85ffe1,'check')
  assert.equal(pigment(144,57),0xff7062,'cross')
  assert.equal(pigment(81,39),a===20||b===20 ? coral : 0x101630,'fork')
  assert.equal(pigment(129,18),a===31 ? coral : 0x1b2948,'upper cubby')
  assert.equal(pigment(129,60),b===31 ? coral : 0x1b2948,'lower cubby')
  if (a===21) assert.equal(pigment(92,32),coral,'upper route')
  if (b===21) assert.equal(pigment(92,46),coral,'lower route')
}

test('each history can stop before the fork or continue to its own destination',()=>{
  // The other letter can move while this one is stuck. Whole-image changes
  // would miss a frozen clock, whereas the intended cubby remains empty.
  assert.throws(()=>checkFork(p.drawPhases(turns(31,20)),31,31),assert.AssertionError)
  for (const a of [20,21,31]) for (const b of [20,21,31]) {
    const vector = turns(a,b)
    const actual = p.drawPhases(vector)
    checkFork(actual,a,b)
    assert.deepEqual(p.eventsAtPhases(vector),names(a,b))
    assert.deepEqual(actual,render(scene,{early:vector[0],late:vector[1]}))
  }
})

test('the native clock profile and supplied turns agree with the editable painting',()=>{
  assert.deepEqual([p.width,p.height,p.clockCount,p.hz],[160,80,2,144])
  for (let i=0; i<32; i++) {
    const [early,late] = turns(i,i)
    const wanted = render(scene,{early,late})
    for (const [x,pose] of [[27,5],[55,13]]) {
      const o=4*(29*160+x)
      assert.equal(Buffer.from(wanted).readUIntBE(o,3)===coral,i===pose||i===pose+1,'retry lamp')
    }
    for (const tick of [i*36,i*36+35,i*36+1152]) {
      assert.deepEqual(p.draw(tick),wanted)
      assert.deepEqual(p.events(tick),names(i,i))
    }
    assert.deepEqual(p.drawPhases([early,late]),wanted)
  }
})

const player = process.env.PLAYER
test('native Blood rebuilds the exact bytes and matches Wasm for all 1,024 poses and event masks',
  {skip:!player},t=>{
    assert.deepEqual(compile(binding()),pack)
    const dir = mkdtempSync(join(tmpdir(),'letter-poses-'))
    t.after(()=>rmSync(dir,{recursive:true,force:true}))
    const path = join(dir,'turns.bin')
    writeFileSync(join(dir,'demo.qfp.gz'),pack)
    const frameBytes = 160*80*4
    function stream(flag) {
      const fd = openSync(path,'r')
      try {
        const r = spawnSync(player,[flag,'demo','32'],{
          env:{...process.env,PP_PACK_DIR:dir},
          stdio:[fd,'pipe','pipe'],timeout:15000,maxBuffer:32*frameBytes+1024
        })
        assert.ifError(r.error)
        assert.equal(r.status,0,String(r.stderr))
        return r.stdout
      } finally { closeSync(fd) }
    }
    const input = Buffer.alloc(32*16)
    for (let a=0; a<32; a++) {
      for (let b=0; b<32; b++)
        turns(a,b).flat().forEach((value,i)=>input.writeUInt32LE(value,16*b+4*i))
      writeFileSync(path,input)
      const frames = stream('--phase-stream')
      const events = stream('--membership-stream')
      assert.equal(frames.length,32*frameBytes)
      assert.equal(events.length,32*8)
      for (let b=0; b<32; b++) {
        const vector = turns(a,b)
        assert.ok(frames.subarray(b*frameBytes,(b+1)*frameBytes).equals(Buffer.from(p.drawPhases(vector))),a+','+b)
        const mask = events.readBigUInt64LE(8*b)
        assert.equal(mask,(a>=21?1n:0n)+(b>=21?2n:0n))
        assert.deepEqual(p.eventsAtPhases(vector),names(a,b))
      }
    }
  })
