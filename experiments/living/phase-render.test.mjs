import test from 'node:test'
import assert from 'node:assert/strict'
import scene from './scene.json' with {type:'json'}
import legacy from './legacy.json' with {type:'json'}
import {render,renderOnion} from './render.mjs'
import {sample,adjacentPose,activeEvents,entriesAt,driversFor} from './drivers.mjs'
import {exportNative} from './native.mjs'

test('both legacy clocks retain all original held poses and ripple masks',()=>{
  for(const t of [...Array(164).keys(),15810,15811,Number.MAX_SAFE_INTEGER]){
    assert.deepEqual(render(scene,sample(scene,t)),render(legacy,t))
  }
  assert.throws(()=>render(scene,0),/named phases/)
  assert.throws(()=>render(scene,{sway:[1,3]}),/count/)
  assert.throws(()=>render(scene,{sway:[1,3],ghost:[1,3]}),/Missing/)
  assert.throws(()=>renderOnion(scene,sample(scene,0)),/previous/)
})
test('scrubs across the seam hold the other clock and sample event ingress once',()=>{
  const edited={...scene,events:[{id:'dawn',clock:'sway',start:[3,4],end:[1,4]}]}
  const p=sample(scene,0)
  const left=adjacentPose(scene,p,'sway',-1)
  assert.deepEqual(left.sway,[3n,4n])
  assert.deepEqual(left.glow,p.glow)
  assert.deepEqual(activeEvents(edited,left),['dawn'])
  assert.deepEqual(activeEvents(edited,adjacentPose(scene,p,'sway',1)),[])
  assert.deepEqual(entriesAt(edited,73n),[{id:'dawn',tick:73n}])
  assert.deepEqual(entriesAt(edited,97),[])
})
test('eight held poses at classic speed, exact sampling and explicit lossy native export',()=>{
  const path=Array.from({length:8},(_,i)=>[i,0])
  const s={...scene,layers:[scene.layers[0],{...scene.layers[2],path}],events:[],clocks:[scene.clocks[0]]}
  const drivers=[{...driversFor(s)[0],seconds:[160,351]}]
  for(const hz of [12,144]){
    for(let i=0;i<257;i++){
      const pixels=render(s,sample(s,i,drivers,hz),'wick')
      const pose=Math.floor((i*351%(160*hz))*8/(160*hz))
      assert.equal(pixels.findIndex(v=>v!==0)/4,11*64+23+pose)
    }
    const {profile,pack}=exportNative(s,{hz,drivers})
    assert.ok(pack.length)
    const period=hz===12?5:66
    assert.equal(profile.loop,String(period))
    const [n,d]=profile.errors[0].speedError.map(BigInt)
    assert.equal(n*351n*BigInt(period),d*BigInt(160*hz-351*period))
  }
  assert.throws(()=>exportNative(s,{drivers:[]}),/every clock/)
})

test('resampling a legacy ripple preserves its authored masks',()=>{
  const options={hz:6}
  assert.deepEqual(exportNative(legacy,options).pack,exportNative(scene,options).pack)
})
test('over-budget ripple edits fail before any baking',()=>{
  const huge={...scene,width:1024,height:1024,layers:[{...scene.layers[1],rect:[0,0,1024,1024]}]}
  assert.throws(()=>render(huge,sample(huge,0)),/ripple tables/)
})

import {phaseReport} from './phase-report.mjs'
import {beacon} from './beacon.mjs'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

function changes(a,b){
  let count=0
  for(let i=0;i<a.length;i+=4)
    if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]||a[i+3]!==b[i+3])count++
  return count
}

test('replay both extremal scrubs and exact 12 Hz peak witnesses',t=>{
  for(const [s,scrub,peak,tick] of [[scene,626,29,2547],[beacon(),136,40,50]]){
    const report=phaseReport(s)
    assert.equal(report.scrub.peak,scrub)
    assert.equal(changes(...report.scrub.phases.map(p=>render(s,p))),scrub)
    assert.equal(report.profile.peak,peak)
    assert.equal(report.profile.witness,tick)
    assert.equal(changes(...[tick-1,tick].map(i=>render(s,sample(s,i)))),peak)
    if(process.env.PLAYER){
      const dir=mkdtempSync(join(tmpdir(),'phase-witness-'))
      t.after(()=>rmSync(dir,{recursive:true,force:true}))
      writeFileSync(join(dir,'demo.qfp.gz'),exportNative(s).pack)
      const seek=i=>execFileSync(process.env.PLAYER,['--seek','demo',String(i)],{
        env:{...process.env,PP_PACK_DIR:dir},maxBuffer:6000000})
      assert.equal(changes(seek(tick-1),seek(tick)),peak)
    }
  }
  assert.throws(()=>phaseReport(scene,driversFor(scene),1000),/comparison budget/)
})
