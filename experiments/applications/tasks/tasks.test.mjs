import test from 'node:test'
import assert from 'node:assert/strict'
import {briefs,starter} from './briefs.mjs'
import {score} from './score.mjs'
import {common,strip} from './figures.mjs'

const encode=s=>Buffer.from(JSON.stringify(s))
const controls={
  east:['23456789','44444444'],west:['cba98765','44444444'],rise:['33333333','98765432'],
  drift:['12345678','12345678'],rest:['22334455','44444444'],return:['23456543','44444444'],
  orbit:['23444322','44456665'],cutout:['23456789','44444444'],watch:['22446688','44444444'],
  crossing:['23456543','44444444'],veiled:['23456789','44444444']
}
function solve(id){
  const scene=structuredClone(starter),lamp=scene.layers[1]
  const [xs,ys]=controls[id]
  lamp.path=Array.from(xs,(x,i)=>[parseInt(x,16)-2,Number(ys[i])-4])
  if(id==='cutout'||id==='veiled')lamp.coverage=Buffer.from([255,255,0,255]).toString('base64')
  if(id==='watch'||id==='veiled')lamp.clock='watch'
  if(id==='crossing'||id==='veiled')scene.events=[{id:'dock',clock:id==='veiled'?'watch':'tide',start:[6,8],end:[1,8]}]
  return scene
}

test('ten known controls pass, and one damaged pose fails each task',()=>{
  assert.equal(briefs.length,11)
  assert.equal(new Set(briefs.map(b=>b.id)).size,11)
  for(const {id} of briefs){
    const scene=solve(id)
    const result=score(id,encode(scene))
    assert.ok(result.pass,JSON.stringify(result))
    scene.layers[1].path[0][0]++
    const broken=score(id,encode(scene))
    assert.equal(broken.pass,false,id)
    assert.equal(broken.checks.pixels,false,id)
  }
})
test('wrong clock, changed occluder, excessive size and off-grid events fail',()=>{
  const watch=solve('watch')
  watch.layers[1].clock='tide'
  assert.equal(score('watch',encode(watch)).checks.cadence,false)
  const crossing=solve('crossing')
  crossing.events[0].start=[13,18]
  assert.equal(score('crossing',encode(crossing)).checks.events,false)
  const east=solve('east')
  east.layers[2].rect[0]++
  assert.equal(score('east',encode(east)).pass,false)
  assert.equal(score('east',Buffer.alloc(2049)).pass,false)
  assert.equal(score('east',Buffer.from('{')).pass,false)
})
test('static, wrong-clock, hidden-mask and event-boundary cheats fail hard cases',()=>{
  const watch=solve('watch')
  watch.layers[1].path=Array.from({length:8},()=>[0,0])
  assert.equal(score('watch',encode(watch)).checks.pixels,false)
  const wrongClock=solve('watch')
  wrongClock.layers[1].clock='tide'
  assert.equal(score('watch',encode(wrongClock)).pass,false)

  const veiled=solve('veiled')
  veiled.layers[1].coverage=Buffer.from([255,255,255,255]).toString('base64')
  const maskResult=score('veiled',encode(veiled))
  assert.equal(maskResult.checks.geometry,false)
  assert.equal(maskResult.checks.pixels,false)
  veiled.layers[1].coverage=Buffer.from([255,255,0,255]).toString('base64')
  veiled.events[0].start=[13,18]
  assert.equal(score('veiled',encode(veiled)).checks.events,false)

  // Repeated coordinates in a valid held path are required by this task;
  // the test distinguishes those intentional holds from an all-static answer.
  assert.equal(score('watch',encode(solve('watch'))).pass,true)
})
test('all 121 bell pairs return first at the predicted second',()=>{
  for(let a=2;a<=12;a++)for(let b=2;b<=12;b++){
    let first=1
    while(first%a||first%b)first++
    assert.equal(common(a,b),first)
  }
  assert.throws(()=>common(1,2))
})
test('one second moves the crest inversely to slope and a full turn closes',()=>{
  for(const slope of [-4,-2,-1,1,2,4]){
    const a=strip(slope,0),b=strip(slope,8)
    assert.deepEqual(strip(slope,32),a)
    for(let i=16;i<176;i++)assert.equal(a[i],b[i+16/slope])
  }
  assert.throws(()=>strip(0,0))
})

import {cohort} from './cohort.mjs'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

test('cohort retains all eleven attempts per entry including missing and malformed responses',t=>{
  const dir=mkdtempSync(join(tmpdir(),'briefs-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const dirs=['a','b','c'].map(n=>join(dir,n))
  dirs.forEach(d=>mkdirSync(d))
  writeFileSync(join(dirs[0],'east.json'),encode(solve('east')))
  writeFileSync(join(dirs[1],'east.json'),'{')
  assert.throws(()=>cohort([dirs[0],dirs[0],dirs[2]]))
  const result=cohort(dirs)
  assert.deepEqual(result.map(r=>r.passRate),[1/11,0,0])
  assert.deepEqual(result.map(r=>r.attempts),[11,11,11])
  assert.equal(result[2].results[0].error,'Missing response')
})

import {replay} from './replay.mjs'
test('native Blood replay visits every pair in the same order',{skip:!process.env.PLAYER},()=>{
  for(const id of ['cutout','watch']){
    const bytes=encode(solve(id))
    const result=replay(id,bytes)
    assert.equal(result.samples,64)
    assert.equal(result.framesSha256,score(id,bytes).framesSha256)
  }
  assert.throws(()=>replay('west',encode(solve('east'))),/passing scene/)
})
