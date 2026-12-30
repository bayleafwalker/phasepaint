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
// After verifying the submission trace, replay every authored sample.
// Borrowed RGBA is overwritten on the next draw. Keep the current run
// and last submitted pixels only, sharing their copy when possible.
export function scanPoses(renderer,q,{samples,rows}){
  let runs=0,missed=0,delayed=0,maxDelaySamples=0,staleSamples=0,staleEventSamples=0
  let row=0,run,displayed,active,first,submitted=true,due=0,spare
  for(let offset=0;offset<samples;offset++){
    const request={...q,sample:q.sample+BigInt(offset)}
    const bytes=renderer.draw(request)
    const rgba=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const events=renderer.events(request)
    if(!run?.equals(rgba)){
      if(!submitted)missed++
      first=offset
      submitted=false
      runs++
      // Never overwrite the previous submission during an overdue gap.
      if(run===displayed){
        run=spare??Buffer.allocUnsafe(rgba.length)
        spare=displayed
      }
      rgba.copy(run)
    }
    if(rows[row]?.offset===offset){
      due=rows[row++].next??samples
      if(!submitted&&offset>first){
        delayed++
        maxDelaySamples=Math.max(maxDelaySamples,offset-first)
      }
      submitted=true
      displayed=run
      active=[...events]
    }
    const stale=displayed!==run&&!displayed.equals(run)
    const changed=active.length!==events.length||active.some((name,j)=>name!==events[j])
    assert.ok(offset>=due||(!stale&&!changed),'Missed change at '+offset)
    if(stale)staleSamples++
    if(changed)staleEventSamples++
  }
  if(!submitted)missed++
  return {runs,missed,delayed,maxDelaySamples,staleSamples,staleEventSamples}
}

export async function verifyProbe(file,report,reader,{scan=false,replayDamage=false}={}){
  report=unpackReport(report)
  const timed=report.version===2||report.version===3
  const seconds=report.version===3?report.seconds:30
  if(!timed)assert.equal(report.version,1)
  assert.ok(Array.isArray(report.request)&&report.request.length<=3632&&
    report.request.every(v=>Number.isInteger(v)&&v>=0&&v<=255),'Invalid request bytes')
  assert.ok(statSync(file).size<=36*1024*1024)
  const dir=mkdtempSync(join(tmpdir(),'pp-verify-'))
  let scene,renderer,retained
  try{
    scene=await openEdition(readFileSync(file),{
      patches:'auto',indexedScratch:'adaptive',limits:{maxPixels:3440*1440},
      backend:()=>{throw Error('Spatial reference requires native GLES')},
      life:read('../experiments/living/lifeblood/life.wasm'),indexed:read('../web/runtime.wasm')})
    const q=scene.restore(Uint8Array.from(report.request))
    assert.equal(report.format,scene.info.format)
    assert.equal(report.hz,scene.info.hz)
    const {rows,hz,samples}=report
    if(timed){
      assert.equal(samples,sampleWindow(seconds,hz,q.sample))
      if(report.version===3){
        const {frames,timers,retries=0}=report.wakes??{}
        assert.ok([frames,timers,retries,frames+timers].every(n=>Number.isSafeInteger(n)&&n>=0)&&
          frames+timers>=rows.length&&retries<=Math.floor(timers/2),'Invalid wake counts')
      }
      assert.ok(ms(report.elapsedMs)&&report.elapsedMs>=samples*1000/hz,'Short measurement')
      assert.ok(Array.isArray(rows)&&rows.length>0&&rows.length<=samples,'Invalid measurement length')
    }else assert.ok(Array.isArray(rows)&&rows.length===lengthAt(q.sample),'Incomplete playback report')
    const work=report.panorama
    const upload=report.presentation
    let pixelsDrawn=0,calls=0
    if(upload!==undefined){
      const size=q.outputWidth*q.outputHeight
      const draws=timed?rows.length:rows.filter(r=>r.draw).length
      assert.ok(['LFB1','LFD1','QFP1','QFP2'].includes(scene.info.format)&&
        ['full','retained'].includes(upload?.mode)&&
        Number.isSafeInteger(upload.linearBytes)&&upload.linearBytes>0&&upload.linearBytes%65536===0&&
        Number.isSafeInteger(upload.uploadPixels)&&upload.uploadPixels>=size&&upload.uploadPixels<=draws*size&&
        Number.isSafeInteger(upload.uploadCalls)&&upload.uploadCalls>=1&&upload.uploadCalls<=32*draws&&
        (upload.mode!=='full'||(upload.uploadPixels===draws*size&&upload.uploadCalls===draws)),
        'Invalid presentation work')
    }
    if(work!==undefined){
      const size=q.outputWidth*q.outputHeight
      const draws=timed?rows.length:rows.filter(r=>r.draw).length
      assert.ok(scene.info.format==='PN01'&&['retained','full'].includes(work?.mode)&&
        Number.isSafeInteger(work.pixelsDrawn)&&work.pixelsDrawn>=size&&work.pixelsDrawn<=draws*size&&
        (work.mode!=='full'||work.pixelsDrawn===draws*size),'Invalid panorama work')
    }
    if(replayDamage){
      assert.ok(work||upload,'Expected work data')
      if((work||upload).mode==='retained')retained=await scene.createRenderer()
    }
    function update(request){
      if(work){
        const result=retained.updatePanorama(request)
        pixelsDrawn+=result.pixelsDrawn
        return result.pixels
      }
      const result=retained.updateView(request)
      pixelsDrawn+=result.uploadPixels
      calls+=result.uploadCalls
      return result.rgba
    }
    const spatial=scene.info.format==='SP01'
    if(scan)assert.ok(timed&&!spatial,'Pose scan requires timed CPU playback')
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
        if(!witnesses.has(row)){
          if(retained)update({...q,sample:q.sample+BigInt(row.offset)})
          continue
        }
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
      if(retained&&(timed||row.draw)){
        const data=update(request)
        const pixels=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
        assert.ok(pixels.equals(Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength)),'Retained pixels at '+request.sample)
      }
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
    if(retained&&upload){
      assert.equal(pixelsDrawn,upload.uploadPixels,'Presentation work differs on replay')
      assert.equal(calls,upload.uploadCalls,'Presentation calls differ on replay')
    }
    if(retained&&work)assert.equal(pixelsDrawn,work.pixelsDrawn,'Panorama work differs on replay')
    const detail=upload?{presentation:upload}:work?{panorama:{mode:work.mode,pixelsDrawn:work.pixelsDrawn}}:{}
    if(timed)return {format:report.format,...detail,nativeChecks:witnesses.size,...timedSummary(report),
      ...(scan?{poses:scanPoses(renderer,q,report)}:{})}
    return {format:report.format,...detail,samples:report.rows.length,nativeChecks:report.rows.length,...summary(report)}
  }finally{
    retained?.close()
    renderer?.close()
    scene?.close()
    rmSync(dir,{recursive:true,force:true})
  }
}
if(import.meta.main){
  const scan=process.argv[2]==='--scan-poses'
  const replayDamage=process.argv[2]==='--replay-damage'
  const [file,path,reader]=process.argv.slice(scan||replayDamage?3:2)
  if(!file||!path)throw Error('Usage: node sdk/verify-probe.mjs [--scan-poses|--replay-damage] painting.pp playback.json [reader]')
  assert.ok(statSync(path).size<=8*1024*1024)
  console.log(await verifyProbe(file,JSON.parse(readFileSync(path)),reader,{scan,replayDamage}))
}
