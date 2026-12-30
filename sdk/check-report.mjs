// Exercise the complete 300,000-slot window with a synthetic clock.
// The software renderer, saved request and both file verifiers are real.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openEdition} from './request.mjs'
import {packReport,timedProbe,unpackReport} from './probe.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-report-'))
try{
  const painting=join(root,'blink.lfb')
  const file=join(root,'playback.json')
  // One opaque pixel, alternating poses every sample.
  const wire=new Uint8Array(Uint32Array.of(0x3142464c,1,1,1000,1,1,0,0xff332211,
    2,1,0,0xff778899,0,2,17,17,19,0,1).buffer)
  writeFileSync(painting,wire)
  const scene=await openEdition(wire,{life:readFileSync('experiments/living/lifeblood/life.wasm')})
  const q={sample:0n,outputWidth:1,outputHeight:1}
  const view=await scene.createRenderer()
  let ms=0,data
  const renderer={
    draw:r=>{data=view.draw(r);ms+=0.125},
    nextChange:r=>view.nextChange(r),
    events:r=>view.events(r)
  }
  const canvas={getContext:()=>({getImageData:()=>({data})})}
  const report=await timedProbe(scene,renderer,q,canvas,
    delay=>{ms=Math.floor(ms)+Math.max(1,delay)},()=>ms,300)
  view.close()
  scene.close()
  assert.equal(report.rows.length,300000)
  const expanded=Buffer.byteLength(JSON.stringify(report))
  assert.ok(expanded>8*1024*1024)
  const packed=packReport(report)
  const text=JSON.stringify(packed)
  assert.ok(Buffer.byteLength(text)<8*1024*1024)
  const restored=unpackReport(JSON.parse(text))
  assert.equal(restored.rows.length,report.rows.length)
  for(const [i,row] of restored.rows.entries())assert.deepEqual(row,report.rows[i])
  writeFileSync(file,text)
  console.log({expanded,packed:Buffer.byteLength(text),draws:report.rows.length})
  for(const [exe,args] of [[process.execPath,['sdk/verify-probe.mjs']],['python3',['-B','sdk/independent/playback.py']]]){
    const output=execFileSync(exe,[...args,painting,file],{encoding:'utf8'})
    assert.match(output,/nativeChecks: 31|"witnesses": 31/)
    console.log(output.trim())
  }
}finally{rmSync(root,{recursive:true,force:true})}
