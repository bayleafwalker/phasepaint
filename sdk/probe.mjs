// Fixed consecutive samples make independent runs comparable. The first
// pass measures submissions. Canvas readback only happens in the second.
import {crc} from './media/index.mjs'

const last=(1n<<64n)-1n
export function lengthAt(sample){return Number(last-sample<59n?last-sample+1n:60n)}

// A bounded top-down colour grid for graphics hosts whose rounding can
// differ. The exact CPU report retains its full-frame checksum instead.
export function witnessGrid(rgba,width,height,bottomUp=false){
  const cols=Math.min(32,width),rows=Math.min(18,height),values=[]
  for(let j=0;j<rows;j++){
    const y=Math.floor((j+.5)*height/rows)
    const start=(bottomUp?height-1-y:y)*width
    for(let i=0;i<cols;i++){
      const at=4*(start+Math.floor((i+.5)*width/cols))
      values.push(rgba[at],rgba[at+1],rgba[at+2],rgba[at+3])
    }
  }
  return values
}

function capture(format,canvas,{outputWidth:w,outputHeight:h}){
  if(format!=='SP01')return {rgbaCRC32:crc(canvas.getContext('2d').getImageData(0,0,w,h).data)}
  const gl=canvas.getContext('webgl2')
  const rgba=new Uint8Array(4*w*h)
  gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
  if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('Graphics readback failed')
  return {grid:witnessGrid(rgba,w,h,true)}
}

// Both timing passes begin with a full frame. Freeze the measured count
// before repainting the witnesses so readback work stays out of it.
function measurement(renderer,retain){
  if(renderer.updateView){
    renderer.invalidate()
    let uploadPixels=0,uploadCalls=0
    return {
      draw(r){
        if(retain){
          const update=renderer.updateView(r)
          uploadPixels+=update.uploadPixels
          uploadCalls+=update.uploadCalls
        }else{
          renderer.draw(r)
          uploadPixels+=r.outputWidth*r.outputHeight
          uploadCalls++
        }
      },
      finish:()=>({presentation:{mode:retain?'retained':'full',uploadPixels,uploadCalls,
        linearBytes:renderer.memory.linearBytes}})
    }
  }
  if(!renderer.updatePanorama)return {draw:r=>renderer.draw(r),finish:()=>({})}
  renderer.invalidate()
  let pixelsDrawn=0
  return {
    draw(r){
      if(retain)pixelsDrawn+=renderer.updatePanorama(r).pixelsDrawn
      else{
        renderer.draw(r)
        pixelsDrawn+=r.outputWidth*r.outputHeight
      }
    },
    finish:()=>({panorama:{mode:retain?'retained':'full',pixelsDrawn}})
  }
}

export async function probe(scene,renderer,q,canvas,frame,clock,retain=false){
  const run=measurement(renderer,retain)
  const count=lengthAt(q.sample)
  const rows=[]
  let deadline,previous
  const at=i=>({...q,sample:q.sample+BigInt(i)})
  for(let i=0;i<count;i++){
    const request=at(i)
    await frame()
    const draw=!i||(deadline!==null&&request.sample>=deadline)
    const start=clock()
    let drawn
    if(draw){
      run.draw(request)
      drawn=clock()
      deadline=renderer.nextChange(request)
    }
    const end=clock()
    rows.push({draw,drawMs:draw?drawn-start:null,wakeMs:draw?end-drawn:null,intervalMs:i?start-previous:null,submitMs:draw?end-start:null,
      deadline:deadline===null?null:String(deadline)})
    previous=start
  }
  const work=run.finish()
  let checksum,events
  for(let i=0;i<count;i++){
    const row=rows[i]
    if(row.draw){
      await frame()
      run.draw(at(i))
      checksum=capture(scene.info.format,canvas,q)
      events=renderer.events(at(i))
    }
    Object.assign(row,checksum)
    row.events=events
  }
  return {...work,version:1,format:scene.info.format,hz:scene.info.hz,
    request:Array.from(scene.save(q)),rows}
}

export function summary({rows}){
  const timings=rows.filter(r=>r.draw).map(r=>r.submitMs).sort((a,b)=>a-b)
  return {draws:timings.length,skipped:rows.length-timings.length,
    p95Ms:timings[Math.ceil(timings.length*.95)-1],
    intervalMs:rows.length>1?rows.slice(1).reduce((sum,r)=>sum+r.intervalMs,0)/(rows.length-1):null}
}

// Use the same wake policy as ordinary offline playback. A long hold can
// outlast the entire measurement, so the caller caps the final timer.
export function wakeDelay(ms,early=false,holdMs=0){
  // A delayed callback can leave only part of a long pose. Keep its
  // next wake on the timer path once, then return to normal sampling.
  // Reserve 1 ms for the bounded early-timer retry.
  if(holdMs>25&&ms>1&&ms<=25)return Math.ceil(ms)
  if(ms>25)return Math.min(Math.ceil(ms),2147483646)
  // A fractional early wake after a long hold would otherwise cost
  // a whole display interval. Only long timers qualify for a retry.
  return early&&ms>0&&ms<=1?1:0
}

export function timedSummary({rows,hz,samples,wakes}){
  let late=0,overdue=0,scheduled=0,expiredBySubmit=0,finished=0
  // Count whole overdue sample windows already closed when the
  // previous draw and deadline query returned. The rest expired
  // between submissions. Neither count measures display presentation.
  function gap(end){
    overdue+=end-scheduled
    expiredBySubmit+=Math.max(0,Math.min(end,finished)-scheduled)
  }
  for(const row of rows){
    gap(row.offset)
    finished=Math.floor((row.atMs+row.submitMs)*hz/1000)
    if((row.atMs+row.submitMs)*hz>=(row.offset+1)*1000)late++
    scheduled=row.next??samples
  }
  gap(samples)
  const sorted=rows.map(r=>r.submitMs).sort((a,b)=>a-b)
  return {samples,wakes,draws:rows.length,late,overdue,expiredBySubmit,
    expiredAfterSubmit:overdue-expiredBySubmit,held:samples-rows.length-overdue,
    p95Ms:sorted[Math.ceil(rows.length*.95)-1]}
}

export function checkpoints(rows,seconds=30){
  const bucket=1000*(seconds/30)
  return rows.filter((row,i)=>!i||i===rows.length-1||
    Math.floor(row.atMs/bucket)!==Math.floor(rows[i-1].atMs/bucket))
}

export function sampleWindow(seconds,hz,start){
  if(![30,120,300].includes(seconds))throw RangeError('Unsupported measurement duration')
  return Math.min(seconds*hz,Number(last-start+1n))
}

export async function timedProbe(scene,renderer,q,canvas,wait,clock,seconds=30,retain=false){
  const run=measurement(renderer,retain)
  const {hz,format}=scene.info
  const samples=sampleWindow(seconds,hz,q.sample)
  const duration=samples*1000/hz
  const rows=[]
  await wait(0)
  const start=clock()
  let atMs=0,due=0,frames=0,timers=0,retries=0,longTimer=false
  while(atMs<duration){
    const offset=Math.floor(atMs*hz/1000)
    if(offset>=samples)break
    const early=longTimer&&offset<due
    let holdMs=0
    if(offset>=due){
      const request={...q,sample:q.sample+BigInt(offset)}
      run.draw(request)
      const next=renderer.nextChange(request)
      const submitMs=clock()-start-atMs
      const previousDue=due
      due=next===null? samples : Math.min(samples,Number(next-q.sample))
      if(due<samples&&due>offset+1)holdMs=(due-previousDue)*1000/hz
      if(due<=offset)throw Error('Non-advancing playback deadline')
      rows.push({offset,atMs,submitMs,next:due===samples?null:due})
    }
    const remaining=due*1000/hz-(clock()-start)
    const delay=wakeDelay(remaining,early,holdMs)
    if(delay===1)retries++
    longTimer=delay>25
    if(delay)timers++
    else frames++
    await wait(delay)
    atMs=clock()-start
  }
  const elapsedMs=clock()-start
  const work=run.finish()
  // Repaint witnesses separately so readback does not affect timed draws.
  for(const row of checkpoints(rows,seconds)){
    await wait(0)
    const request={...q,sample:q.sample+BigInt(row.offset)}
    run.draw(request)
    Object.assign(row,capture(format,canvas,q))
    row.events=renderer.events(request)
  }
  return {...work,version:3,seconds,wakes:{frames,timers,retries},format,hz,samples,elapsedMs,request:Array.from(scene.save(q)),rows}
}

// A timed run can submit 300,000 draws. Keep both measured doubles and
// both reported sample positions, including wakes missed by the host.
function valid(ok){
  if(!ok)throw RangeError('Invalid packed playback report')
}
function base64(bytes){
  let out=''
  for(let i=0;i<bytes.length;i+=24576)
    out+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)))
  return out
}
export function packReport(report){
  if(report.version!==3)return report
  const {rows,samples,...meta}=report
  valid(Number.isInteger(samples)&&samples>0&&samples<=300000&&rows.length>0&&rows.length<=samples)
  // Sparse reports are cheaper as ordinary JSON. At the maximum window
  // this branch retains fewer than 9,375 rows.
  if(rows.length*32<samples)return report
  const data=new Uint8Array(samples+16*rows.length)
  const view=new DataView(data.buffer)
  let due=0,pos=samples
  const witnesses=[]
  for(const {offset,next,atMs,submitMs,...capture} of rows){
    valid(Number.isInteger(offset)&&offset>=due&&offset<samples&&(pos!==samples||offset===0))
    data[offset]|=1
    due=next===null?samples:next
    valid(Number.isInteger(due)&&due>offset&&(next===null||due<samples))
    if(next!==null)data[next]|=2
    view.setFloat64(pos,atMs,true)
    view.setFloat64(pos+8,submitMs,true)
    pos+=16
    if(Object.keys(capture).length)witnesses.push({offset,...capture})
  }
  valid(witnesses.length<=31)
  return {...meta,version:4,samples,trace:base64(data),crc32:crc(data),witnesses}
}
export function unpackReport(report){
  if(report.version!==4)return report
  const {trace,crc32,witnesses,samples,...meta}=report
  valid(!Object.hasOwn(meta,'rows')&&Number.isInteger(samples)&&samples>0&&samples<=300000&&
    typeof trace==='string'&&trace.length<=4*Math.ceil(samples*17/3)&&
    Array.isArray(witnesses)&&witnesses.length<=31)
  valid(trace.length%4===0&&!/[^A-Za-z0-9+/=]/.test(trace))
  const raw=atob(trace)
  valid(raw.length>samples&&(raw.length-samples)%16===0&&raw.length<=samples*17)
  const data=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i)
  valid(crc(data)===crc32&&data[0]===1)
  const rows=[],view=new DataView(data.buffer)
  let pos=samples,seen=0,pending=null
  for(let i=0;i<samples;i++){
    const flag=data[i]
    valid(flag<=3)
    if(flag&2){
      valid(pending!==null)
      pending.next=i
      pending=null
    }
    if(flag&1){
      valid(!pending&&pos+16<=data.length)
      pending={offset:i,atMs:view.getFloat64(pos,true),submitMs:view.getFloat64(pos+8,true),next:null}
      pos+=16
      if(witnesses[seen]?.offset===i){
        const {offset,...fields}=witnesses[seen++]
        valid(Object.keys(fields).every(k=>['rgbaCRC32','events','grid'].includes(k)))
        Object.assign(pending,fields)
      }
      rows.push(pending)
    }
  }
  valid(pos===data.length&&seen===witnesses.length)
  return {...meta,version:3,samples,rows}
}
