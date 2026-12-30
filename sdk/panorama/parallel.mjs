// Browser module workers. One frame in flight, one reusable transferable
// per band. Only the host paints the canvas, after every band succeeds.
import {prepareMedia} from '../media/index.mjs'

function lane(){
  const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'})
  let pending,failed,pixels
  function fail(error){
    failed=error
    pixels=null
    worker.terminate()
    pending?.reject(error)
    pending=null
  }
  worker.onerror=e=>fail(Error(e.message||'Panorama worker failed'))
  worker.onmessageerror=()=>fail(Error('Invalid worker message'))
  worker.onmessage=({data})=>{
    if(data?.error)return fail(Error(data.error))
    pixels=data?.pixels
    pending.resolve(pixels)
    pending=null
  }
  function call(message,transfer=[]){
    return new Promise((resolve,reject)=>{
      if(failed)return reject(failed)
      pending={resolve,reject}
      try{worker.postMessage(message,transfer)}catch(e){fail(e)}
    })
  }
  return {
    open:(bytes,limits)=>call({bytes,limits}),
    draw(request,start,count){
      const size=request.outputWidth*count*4
      if(pixels?.length!==size)pixels=new Uint8ClampedArray(size)
      return call({request,start,count,pixels},[pixels.buffer])
    },
    release(){pixels=null},
    close(){fail(Error('Panorama worker closed'))}
  }
}

export async function openParallelPanorama(input,{workers=2,canvas,resize=false,limits={},partition='work'}={}){
  if(!Number.isInteger(workers)||workers<1||workers>4)throw RangeError('Expected 1–4 workers')
  if(partition!=='equal'&&partition!=='work')throw RangeError('Invalid partition')
  const {maxPixels,maxEdges,maxSourceWrites,maxSpanCacheBytes=1048576,...wire}=limits
  const policy={maxPixels,maxEdges,maxSourceWrites,maxSpanCacheBytes}
  const {media,panorama}=await prepareMedia(input,wire,policy)
  if(!panorama)throw RangeError('Expected PN01')
  const control=await panorama.createRenderer()
  const lanes=[]
  let closed=false,busy=false,cuts
  function close(){
    if(closed)return
    closed=true
    for(const l of lanes)l.close()
    control.close()
    panorama.close()
  }
  try{
    for(let i=0;i<workers;i++)lanes.push(lane())
    const share={...policy,maxSpanCacheBytes:Math.floor(maxSpanCacheBytes/workers)}
    await Promise.all(lanes.map(l=>l.open(media.bytes,share)))
  }catch(e){close();throw e}
  const ctx=canvas?.getContext('2d',{alpha:false})
  if(canvas&&!ctx){close();throw Error('Canvas unavailable')}
  const {width,height}=panorama.info
  function sized(r){
    const outputWidth=r.outputWidth??canvas?.width??r.viewport?.width??width
    const outputHeight=r.outputHeight??canvas?.height??r.viewport?.height??height
    if(canvas&&!resize&&(outputWidth!==canvas.width||outputHeight!==canvas.height))throw RangeError('Canvas size mismatch')
    return {...r,outputWidth,outputHeight}
  }
  return Object.freeze({
    info:panorama.info,close,
    nextChange(r={}){return control.nextChange(sized(r))},
    estimate(r={}){return control.estimate(sized(r))},
    async draw(r={},target){
      if(closed||busy)throw Error(closed?'Renderer closed':'Frame already in flight')
      const request=sized(r),initialWidth=canvas?.width,initialHeight=canvas?.height
      // No partial budget multiplication by the number of workers.
      const {outputWidth:w,outputHeight:h}=request
      if(target!==undefined&&(!(target instanceof Uint8Array||target instanceof Uint8ClampedArray)||target.length<4*w*h))
        throw RangeError('Invalid output buffer')
      const n=Math.min(h,workers)
      if(partition==='work')cuts=control.planBands(request,n,cuts)
      else{
        control.estimate(request)
        cuts=Array.from({length:n+1},(_,i)=>Math.floor(i*h/n))
      }
      busy=true
      try{
        const start=performance.now()
        const jobs=[]
        for(let i=n;i<workers;i++)lanes[i].release()
        for(let i=0;i<n;i++){
          jobs.push(lanes[i].draw(request,cuts[i],cuts[i+1]-cuts[i]))
        }
        const bands=await Promise.all(jobs)
        if(closed)throw Error('Renderer closed')
        if(canvas&&(canvas.width!==initialWidth||canvas.height!==initialHeight))throw Error('Canvas resized during draw')
        const ready=performance.now()
        const rgba=target??(ctx?null:new Uint8ClampedArray(w*h*4))
        if(canvas){
          // Shrink before growing so a rotation cannot exceed the pixel budget.
          if(canvas.height>h)canvas.height=h
          if(canvas.width!==w)canvas.width=w
          if(canvas.height!==h)canvas.height=h
        }
        let y=0
        for(const band of bands){
          if(ctx)ctx.putImageData(new ImageData(band,w),0,y)
          if(rgba)rgba.set(band,y*w*4)
          y+=band.length/(4*w)
        }
        return {rgba,cuts:cuts.slice(),workerMs:ready-start,outputMs:performance.now()-ready}
      }catch(e){close();throw e}
      finally{busy=false}
    }
  })
}

// Compare successive real submissions, never render a sample twice for timing.
// Prefer the cheaper direct path whenever it has ample headroom.
export function adaptiveView(direct,pool,now=()=>performance.now(),wide=false){
  const budget=1000/pool.info.hz
  const times=[]
  const warmup=[wide?7:0,0,7]
  let mode=wide?2:0,last=0,trial=false,baseline,reference=wide?budget*.5:undefined,age=0,busy=false,closed=false
  function observe(ms){
    if(warmup[mode]){warmup[mode]--;return}
    times.push(ms)
    if(times.length<7)return
    const median=times.sort((a,b)=>a-b)[3]
    times.length=0
    if(trial){
      const serial=mode?baseline:median,parallel=mode?median:baseline
      mode=serial>budget*.52&&parallel<serial*.88?2:0
      reference=mode?parallel:serial
      age=0
      trial=false
    }else if(!mode&&median<=budget*.52){
      age=0
      reference=undefined
    }else if(wide&&mode&&median<=budget*.52&&median>=reference*.65&&median<=reference*1.35){
      // A periodic switch would bring a cold, full-frame canvas into use.
      // Keep observing the pool and compare again when its cost shifts.
      age=0
    }else if(!reference||++age>=14||median>reference*1.35||(mode&&median<reference*.65)){
      trial=true
      baseline=median
      mode=mode?0:2
    }
  }
  return Object.freeze({
    info:pool.info,
    get workers(){return last},
    nextChange:r=>direct.nextChange(r),
    estimate:r=>direct.estimate(r),
    async draw(request,target){
      if(closed||busy)throw Error(closed?'Renderer closed':'Frame already in flight')
      busy=true
      try{
        const start=now()
        if(mode)await pool.draw(request,target)
        else direct.draw(request,target)
        last=mode
        observe(now()-start)
        return target
      }finally{busy=false}
    },
    close(){if(!closed){closed=true;pool.close();direct.close()}}
  })
}
