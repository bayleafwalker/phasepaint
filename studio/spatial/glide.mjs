// Feed both camera and motion poses to one private openPages reader.
// A displayed pose always wins. One speculative pose at most.
export function cameraDelivery(reader,spec){
  const n=spec.cameras?.length,f=spec.frames
  if(!Array.isArray(spec.cameras)||n<3||n>65||!(n%2)||spec.cameras[n>>1]!==0||
     spec.cameras.some((v,i)=>!Number.isInteger(v)||Math.abs(v)>32||i&&v<=spec.cameras[i-1])||
     !Number.isInteger(f)||f<1||n*f>4096||
     reader.clocks.length!==2||reader.clocks[0].period!==n*f||
     reader.clocks[1].period!==n||reader.hz!==spec.hz)throw Error('Mismatched camera clocks')
  function vector({slot,t}){
    if(!Number.isInteger(slot)||slot<0||slot>=n||!Number.isInteger(t)||t<0||t>=f)
      throw Error('Outside camera grid')
    return [[t*n+slot,f*n],[slot,n]]
  }
  let job,running,version=0,displayed,program
  const metrics={presented:0,waiting:0,predicted:0,skipped:0,cancelled:0,promoted:0,failed:0}
  const fits=phases=>reader.requiredBytes({phases})<=reader.cacheBytes
  const same=(a,b)=>a?.[0][0]===b[0][0]
  function abandon(){
    const stale=job
    job=null
    if(!stale)return
    stale.controller.abort()
    if(stale!==running){
      metrics.cancelled++
      stale.resolve({error:stale.controller.signal.reason})
    }
  }
  async function pump(){
    // One active batch, one replaceable waiting request. Fast scrubbing
    // releases obsolete queued promises even if fetch is slow to abort.
    if(running||!job)return
    const task=running=job
    const {signal}=task.controller
    try{
      const p=await reader.prepare({phases:task.phases,signal})
      if(p.width!==spec.width||p.height!==spec.height)throw Error('Mismatched camera size')
      signal.throwIfAborted()
      program=p
      task.resolve({program:p})
    }catch(error){
      if(signal.aborted)metrics.cancelled++
      else metrics.failed++
      task.resolve({error:signal.aborted?signal.reason:error})
    }finally{
      if(job===task)job=null
      running=null
      if(job)pump()
    }
  }
  function load(target,phases,speculative){
    abandon()
    const next={target,phases,speculative,controller:new AbortController()}
    next.result=new Promise(resolve=>{next.resolve=resolve})
    job=next
    pump()
    return next
  }
  async function seek(pose){
    const p=vector(pose)
    if(!fits([p]))throw Error('Single view exceeds camera budget')
    const request=++version
    if(!program?.coversPhases(p))metrics.waiting++
    let task=job
    if(!same(task?.target,p))task=load(p,[p],false)
    else if(task.speculative){
      task.speculative=false
      metrics.promoted++
    }
    const result=await task.result
    if(request!==version)return null
    if(result.error)throw result.error
    const rgba=new Uint8ClampedArray(result.program.drawPhases(p))
    displayed=p
    metrics.presented++
    return rgba
  }
  async function anticipate(pose){
    const p=vector(pose)
    if(!displayed||job&&!job.speculative)return false
    if(job&&same(job.target,p))return !!(await job.result).program
    abandon()
    // Pin the currently displayed camera and motion, including index 0.
    if(program.coversPhases(p))return true
    if(!fits([displayed,p])){metrics.skipped++;return false}
    metrics.predicted++
    const result=await load(p,[displayed,p],true).result
    if(result.error&&result.error.name!=='AbortError')throw result.error
    return !!result.program
  }
  function cancel(){
    version++
    abandon()
  }
  return {seek,anticipate,cancel,get stats(){
    return {...metrics,groups:program?.groups??[],bytes:reader.bytes,resident:reader.residentBytes,refetch:reader.refetchBytes,evictions:reader.evictions}
  }}
}
