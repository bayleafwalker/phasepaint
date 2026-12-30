// Fixed consecutive samples make independent runs comparable. The first
// pass measures submissions. Canvas readback only happens in the second.
import {crc} from './media/index.mjs'

const last=(1n<<64n)-1n
export function lengthAt(sample){return Number(last-sample<59n?last-sample+1n:60n)}

export async function probe(scene,renderer,q,canvas,frame,clock){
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
      renderer.draw(request)
      drawn=clock()
      deadline=renderer.nextChange(request)
    }
    const end=clock()
    rows.push({draw,drawMs:draw?drawn-start:null,wakeMs:draw?end-drawn:null,intervalMs:i?start-previous:null,submitMs:draw?end-start:null,
      deadline:deadline===null?null:String(deadline)})
    previous=start
  }
  let checksum,events
  for(let i=0;i<count;i++){
    const row=rows[i]
    if(row.draw){
      await frame()
      renderer.draw(at(i))
      const context=canvas.getContext('2d')
      checksum=crc(context.getImageData(0,0,q.outputWidth,q.outputHeight).data)
      events=renderer.events(at(i))
    }
    row.rgbaCRC32=checksum
    row.events=events
  }
  return {version:1,format:scene.info.format,hz:scene.info.hz,
    request:Array.from(scene.save(q)),rows}
}

export function summary({rows}){
  const timings=rows.filter(r=>r.draw).map(r=>r.submitMs).sort((a,b)=>a-b)
  return {draws:timings.length,skipped:rows.length-timings.length,
    p95Ms:timings[Math.ceil(timings.length*.95)-1],
    intervalMs:rows.length>1?rows.slice(1).reduce((sum,r)=>sum+r.intervalMs,0)/(rows.length-1):null}
}
