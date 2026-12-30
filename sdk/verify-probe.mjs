import {readFileSync,writeFileSync,mkdtempSync,rmSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {openEdition} from './request.mjs'
import {crc} from './media/index.mjs'
import {unpackReport,witnessGrid,lengthAt,summary,sampleWindow,checkpoints,timedSummary} from './probe.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url))
const ms=value=>Number.isFinite(value)&&value>=0
export async function verifyProbe(file,report,reader){
  report=unpackReport(report)
  const timed=report.version===2||report.version===3
  const seconds=report.version===3?report.seconds:30
  if(!timed)assert.equal(report.version,1)
  assert.ok(Array.isArray(report.request)&&report.request.length<=3632&&
    report.request.every(v=>Number.isInteger(v)&&v>=0&&v<=255),'Invalid request bytes')
  assert.ok(statSync(file).size<=36*1024*1024)
  const dir=mkdtempSync(join(tmpdir(),'pp-verify-'))
  let scene,renderer
  try{
    scene=await openEdition(readFileSync(file),{
      backend:()=>{throw Error('Spatial reference requires native GLES')},
      life:read('../experiments/living/lifeblood/life.wasm'),indexed:read('../web/runtime.wasm')})
    const q=scene.restore(Uint8Array.from(report.request))
    assert.equal(report.format,scene.info.format)
    assert.equal(report.hz,scene.info.hz)
    const {rows,hz,samples}=report
    if(timed){
      assert.equal(samples,sampleWindow(seconds,hz,q.sample))
      if(report.version===3){
        const {frames,timers}=report.wakes??{}
        assert.ok([frames,timers,frames+timers].every(n=>Number.isSafeInteger(n)&&n>=0)&&
          frames+timers>=rows.length,'Invalid wake counts')
      }
      assert.ok(ms(report.elapsedMs)&&report.elapsedMs>=samples*1000/hz,'Short measurement')
      assert.ok(Array.isArray(rows)&&rows.length>0&&rows.length<=samples,'Invalid measurement length')
    }else assert.ok(Array.isArray(rows)&&rows.length===lengthAt(q.sample),'Incomplete playback report')
    const spatial=scene.info.format==='SP01'
    reader??=spatial?'sdk/spatial/night-mail':'sdk/native/out/mole'
    // SP01 has no events and conservatively wakes every sample.
    renderer=spatial?{
      nextChange:({sample})=>sample===(1n<<64n)-1n?null:sample+1n,
      events:()=>[],close(){}
    }:await scene.createRenderer()
    const record=join(dir,'view.pr')
    let deadline
    const witnesses=timed?new Set(checkpoints(rows,seconds)):null
    let earliest=0,due=0
    for(const [i,row] of rows.entries()){
      if(timed){
        assert.ok(ms(row.atMs)&&ms(row.submitMs)&&row.atMs+1e-6>=earliest&&
          row.atMs+row.submitMs<=report.elapsedMs+1e-6&&(!i?row.atMs===0:true),'Invalid elapsed timing')
        earliest=row.atMs+row.submitMs
        assert.equal(row.offset,Math.floor(row.atMs*hz/1000),'Incorrect sample selection')
        assert.ok(row.offset>=due&&row.offset<samples,'Unexpected redraw')
        const next=renderer.nextChange({...q,sample:q.sample+BigInt(row.offset)})
        due=next===null?samples:Math.min(samples,Number(next-q.sample))
        assert.ok(due>row.offset)
        assert.equal(row.next,due===samples?null:due,'Incorrect wake')
        if(!witnesses.has(row))continue
      }
      const request={...q,sample:q.sample+BigInt(timed?row.offset:i)}
      if(!timed){
        const draw=i===0||(deadline!==null&&request.sample>=deadline)
        assert.equal(row.draw,draw,'Draw decision at '+request.sample)
        assert.ok(i?ms(row.intervalMs):row.intervalMs===null)
        assert.ok(draw?ms(row.submitMs):row.submitMs===null)
        if('drawMs' in row||'wakeMs' in row){
          assert.ok(draw?ms(row.drawMs)&&ms(row.wakeMs)&&
            Math.abs(row.drawMs+row.wakeMs-row.submitMs)<1e-6:
            row.drawMs===null&&row.wakeMs===null,'Invalid timing split')
        }
        if(draw)deadline=renderer.nextChange(request)
        assert.equal(row.deadline,deadline===null?null:String(deadline),'Deadline at '+request.sample)
      }
      const rgba=spatial?null:renderer.draw(request)
      if(!spatial)assert.equal(row.rgbaCRC32,crc(rgba),'Pixels at '+request.sample)
      assert.deepEqual(row.events,renderer.events(request),'Events at '+request.sample)
      // Use a fresh process for every sample. Reusing the browser's
      // scheduling decisions here could mask the very defects we seek.
      writeFileSync(record,scene.save(request))
      const native=spawnSync(reader,[file,'--request',record],{
        maxBuffer:21*1024*1024,stdio:['ignore','pipe','pipe']})
      if(native.error)throw native.error
      assert.equal(native.status,0,native.stderr.toString())
      if(spatial){
        assert.equal(native.stdout.length,4*q.outputWidth*q.outputHeight)
        const grid=witnessGrid(native.stdout,q.outputWidth,q.outputHeight)
        assert.ok(Array.isArray(row.grid)&&row.grid.length===grid.length&&grid.every((value,j)=>{
          const actual=row.grid[j]
          return Number.isInteger(actual)&&actual>=0&&actual<=255&&Math.abs(value-actual)<=(j%4===3?0:1)
        }),'Spatial grid at '+request.sample)
        continue
      }
      assert.equal(native.stderr.toString(),row.events.map(e=>e+'\n').join(''),'Native events at '+request.sample)
      assert.ok(native.stdout.equals(Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength)),'Native pixels at '+request.sample)
    }
    if(timed)return {format:report.format,nativeChecks:witnesses.size,...timedSummary(report)}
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
  assert.ok(statSync(path).size<=8*1024*1024)
  console.log(await verifyProbe(file,JSON.parse(readFileSync(path)),reader))
}
