import {readFileSync,writeFileSync,mkdtempSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {openEdition} from './request.mjs'
import {crc} from './media/index.mjs'
import {lengthAt,summary} from './probe.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url))
const ms=value=>Number.isFinite(value)&&value>=0
export async function verifyProbe(file,report,reader='sdk/native/out/mole'){
  assert.equal(report.version,1)
  assert.ok(Array.isArray(report.request)&&report.request.length<=3632&&
    report.request.every(v=>Number.isInteger(v)&&v>=0&&v<=255),'Invalid request bytes')
  assert.ok(statSync(file).size<=36*1024*1024)
  const dir=mkdtempSync(join(tmpdir(),'pp-verify-'))
  let scene,renderer
  try{
    scene=await openEdition(readFileSync(file),{
      life:read('../experiments/living/lifeblood/life.wasm'),indexed:read('../web/runtime.wasm')})
    const q=scene.restore(Uint8Array.from(report.request))
    assert.equal(report.format,scene.info.format)
    assert.equal(report.hz,scene.info.hz)
    assert.ok(Array.isArray(report.rows)&&report.rows.length===lengthAt(q.sample),'Incomplete playback report')
    renderer=await scene.createRenderer()
    const record=join(dir,'view.pr')
    let deadline
    for(const [i,row] of report.rows.entries()){
      const request={...q,sample:q.sample+BigInt(i)}
      const draw=i===0||(deadline!==null&&request.sample>=deadline)
      assert.equal(row.draw,draw,'Draw decision at '+request.sample)
      assert.ok(i?ms(row.intervalMs):row.intervalMs===null)
      assert.ok(draw?ms(row.submitMs):row.submitMs===null)
      if('drawMs' in row||'wakeMs' in row){
        assert.ok(draw?ms(row.drawMs)&&ms(row.wakeMs)&&
          Math.abs(row.drawMs+row.wakeMs-row.submitMs)<1e-6:
          row.drawMs===null&&row.wakeMs===null,'Invalid timing split')
      }
      const rgba=renderer.draw(request)
      if(draw)deadline=renderer.nextChange(request)
      assert.equal(row.deadline,deadline===null?null:String(deadline),'Deadline at '+request.sample)
      assert.equal(row.rgbaCRC32,crc(rgba),'Pixels at '+request.sample)
      assert.deepEqual(row.events,renderer.events(request),'Events at '+request.sample)
      // Use a fresh process for every sample. Reusing the browser's
      // scheduling decisions here could mask the very defects we seek.
      writeFileSync(record,scene.save(request))
      const native=spawnSync(reader,[file,'--request',record],{
        maxBuffer:21*1024*1024,stdio:['ignore','pipe','pipe']})
      if(native.error)throw native.error
      assert.equal(native.status,0,native.stderr.toString())
      assert.equal(native.stderr.toString(),row.events.map(e=>e+'\n').join(''),'Native events at '+request.sample)
      assert.ok(native.stdout.equals(Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength)),'Native pixels at '+request.sample)
    }
    return {format:report.format,samples:report.rows.length,nativeChecks:report.rows.length,...summary(report)}
  }finally{
    renderer?.close()
    scene?.close()
    rmSync(dir,{recursive:true,force:true})
  }
}
if(import.meta.main){
  const [file,path,reader]=process.argv.slice(2)
  if(!file||!path)throw Error('Usage: node sdk/verify-probe.mjs painting.pp playback.json [reader]')
  assert.ok(statSync(path).size<=512*1024)
  console.log(await verifyProbe(file,JSON.parse(readFileSync(path)),reader))
}
