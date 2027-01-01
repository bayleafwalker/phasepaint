// One portable CPU renderer, owned by whichever thread holds the canvas.
// No frame messages cross the worker boundary. PR01 is the handoff format.
import {openTake} from './take.mjs'
import {load,get} from './host.mjs'
import {wakeDelay} from './probe.mjs'

const last=(1n<<64n)-1n
function pageUs(ms){
  const us=Math.round(ms*1000)
  if(!Number.isFinite(ms)||ms<0||!Number.isSafeInteger(us))throw RangeError('Invalid start or pause time')
  return BigInt(us)
}
export async function session({source,request,take,timeUs,maxTakeBytes,limits,work,trace,sent},fail,signal,runtimeLoader){
  const received=trace?performance.now():0
  if(typeof take==='string')take=await get(take,signal,maxTakeBytes)
  let decoding
  const scene=await load(source,{portable:true,
    reserveSource:trace?()=>{decoding=performance.now()}:undefined,
    patches:limits?.maxPixels?'auto':false,privateRenderer:true,limits,signal,runtimeLoader})
  const startup=trace?{
    dispatchMs:sent===undefined?0:Math.max(0,performance.timeOrigin+received-sent),
    sourceMs:decoding-received,decodeMs:performance.now()-decoding
  }:undefined
  return bindSession(scene,{request,take,timeUs,work,trace,startup},fail)
}

// A host can supply a clock for deterministic deadline replay.
export function bindSession(scene,{request,take:wire,timeUs,work,trace,startup},fail,clock=globalThis){
  const {performance}=clock
  const {format,hz,width,height,clocks}=scene.info
  function validate(r){
    const q=scene.restore(r instanceof Uint8Array?r:scene.save(r))
    scene.preflightPlayback(q,work)
    return q
  }
  // Check every camera before transferring the canvas. A full motion
  // envelope covers all later phases of the same view. When it cannot
  // fit, evaluate the actual holds of each key against the tighter cap.
  function admit(take){
    let lastView
    for(let i=0;i<take.count;i++){
      const q=take.key(i).request
      const {x,y,width,height}=q.viewport
      const id=[x,y,width,height,q.outputWidth,q.outputHeight].join(',')
      if(id===lastView)continue
      try{
        scene.preflightPlayback({...q,phases:{}},work)
        lastView=id
        if(take.fixedCamera)break
      }catch(error){
        if(format!=='PN01'||!Object.keys(q.phases??{}).length)throw error
        scene.preflightPlayback(q,work)
      }
    }
  }
  let q,take,position
  let timed=wire!==undefined
  try{
    if(!scene.preflightPlayback||format==='SP01')throw RangeError('CPU edition required')
    if(timed){
      if(request!==undefined)throw RangeError('Ambiguous initial request')
      take=openTake(scene,wire)
      q=take.at(timeUs===undefined?0n:timeUs)
      position=BigInt(timeUs===undefined?0n:timeUs)
      admit(take)
      wire=undefined
    }else{
      if(timeUs!==undefined)throw RangeError('Time requires a take')
      q=validate(request)
      position=q.sample
    }
  }catch(e){scene.close();throw e}
  let canvas,renderer,deadline=null,origin,start,anchor,firstUs,handle,frame=false
  let playing=false,following=false,hidden=false,lost=false,dirty=false,closed=false,draws=0
  const samples=[],times=[],drawUs=[]
  const running=()=>playing&&!hidden&&!lost&&!closed
  // The scheduling coordinate is a take timestamp or a painting sample.
  // A take can jump back from the final painting sample at a later key.
  const rate=()=>timed?1000000:hz
  function select(t){
    position=t
    q=timed?take.at(t):{...q,sample:t}
  }
  function sample(){
    if(!running())return position
    const t=origin+BigInt(Math.floor(Math.max(0,performance.now()-start)*rate()/1000))
    return t>last?last:t
  }
  function cancel(){
    if(handle!==undefined){
      if(frame)clock.cancelAnimationFrame(handle)
      else clock.clearTimeout(handle)
      handle=undefined
    }
  }
  function paint(){
    const begin=trace?performance.now():0
    if(canvas.width!==q.outputWidth)canvas.width=q.outputWidth
    if(canvas.height!==q.outputHeight)canvas.height=q.outputHeight
    if(renderer.updatePanorama)renderer.updatePanorama(q)
    else if(renderer.updateView)renderer.updateView(q)
    else renderer.draw(q)
    deadline=timed?take.nextChange(renderer,position):renderer.nextChange(q)
    dirty=false
    draws++
    if(trace&&samples.length<trace){
      samples.push(q.sample)
      const end=performance.now()
      times.push(performance.timeOrigin+end)
      drawUs.push((end-begin)*1000)
    }
  }
  function schedule(early=false,hold=0){
    if(!running()||deadline===null)return
    const remaining=Number(deadline-origin)*1000/rate()-(performance.now()-start)
    const delay=wakeDelay(remaining,early,hold)
    frame=!delay&&typeof clock.requestAnimationFrame==='function'
    handle=frame?clock.requestAnimationFrame(()=>tick(false)):clock.setTimeout(()=>tick(delay>25),delay||1)
  }
  function tick(long){
    handle=undefined
    if(!running())return
    try{
      const t=sample(),due=deadline
      if(t<due){schedule(long);return}
      select(t)
      paint()
      if(t===last)playing=false
      schedule(false,deadline!==null&&deadline>t+1n?Number(deadline-due)*1000/rate():0)
    }catch(error){fail(error)}
  }
  function advance(){
    const t=sample()
    select(t)
    if(dirty||(deadline!==null&&t>=deadline))paint()
    if(t===last)playing=false
  }
  function freeze(){
    cancel()
    advance()
  }
  function resume(){
    if(hidden||lost)return
    if(following&&running())advance()
    else{
      if(dirty)paint()
      if(!running())return
      origin=position
      start=Math.max(anchor??0,performance.now())
    }
    schedule()
  }
  function lose(event){
    event.preventDefault()
    if(closed||lost)return
    const t=sample()
    cancel()
    select(t)
    lost=true
  }
  function restore(){
    if(!lost||closed)return
    try{
      if(renderer.updateView||renderer.updatePanorama)renderer.invalidate()
      lost=false
      dirty=true
      resume()
    }catch(error){fail(error)}
  }
  return {
    info:{format,hz,width,height,clocks,...(take?{takeCount:take.count}:{})},
    async attach(target,invisible){
      canvas=target
      hidden=invisible
      canvas.width=q.outputWidth
      canvas.height=q.outputHeight
      renderer=await scene.createRenderer({canvas})
      canvas.addEventListener('contextlost',lose)
      canvas.addEventListener('contextrestored',restore)
      dirty=true
      resume()
    },
    command(op,value){
      if(closed)throw Error('Playback closed')
      if(op==='set'||op==='seekTime'){
        const seek=op==='seekTime'
        if(seek&&!take)throw RangeError('No take loaded')
        const next=seek?take.at(value):validate(value)
        cancel()
        anchor=undefined
        following=false
        q=next
        timed=seek
        position=timed?BigInt(value):q.sample
        deadline=null
        if(position===last)playing=false
        dirty=true
        resume()
      }else if(op==='playAt'||op==='followAt'){
        const epoch=op==='followAt'?value.epoch:value
        if(!Number.isFinite(epoch)||epoch<0||epoch>Number.MAX_SAFE_INTEGER)
          throw RangeError('Invalid playback start')
        if(playing)throw Error('Already playing')
        if(position!==last){
          firstUs=op==='followAt'?pageUs(value.page):undefined
          start=epoch-performance.timeOrigin
          origin=position
          anchor=start>performance.now()?start:undefined
          following=op==='followAt'
          playing=true
          if(running()){
            advance()
            schedule()
          }
        }
      }else if(op==='play'){
        if(!playing&&position!==last){playing=true;resume()}
      }else if(op==='pauseAt'){
        if(!following)throw Error('Shared pause requires a follower')
        const elapsed=pageUs(value)-firstUs
        if(elapsed<0n)throw RangeError('Invalid playback pause before start')
        cancel()
        const t=origin+elapsed*BigInt(rate())/1000000n
        const sample=t>last?last:t
        // Delivery can lag behind a more recent draw. Seek backwards
        // explicitly instead of trusting the forward-only deadline.
        if(sample!==position){
          select(sample)
          deadline=null
          dirty=true
        }
        playing=following=false
        anchor=undefined
        resume()
      }else if(op==='pause'){
        if(running())freeze()
        anchor=undefined
        following=false
        playing=false
      }else if(op==='hidden'){
        if(value!==hidden){
          if(running())freeze()
          hidden=value
          resume()
        }
      }else if(op!=='snapshot')throw Error('Unknown playback command')
      if(op==='snapshot'&&lost)throw Error('Canvas unavailable')
      if(op==='snapshot'&&value&&dirty)paint()
      const pixels=op==='snapshot'&&value?
        canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data:undefined
      return {startup,record:scene.save(q),events:renderer.events(q),draws,playing,hidden,lost,
        running:running(),deadline:timed?null:deadline,pixels,
        ...(timed?{timeUs:position,wakeUs:deadline}:{}),samples:op==='snapshot'&&trace?samples.slice():undefined,
        drawUs:op==='snapshot'&&trace?drawUs.slice():undefined,
        times:op==='snapshot'&&trace?times.slice():undefined}
    },
    close(){
      closed=true
      cancel()
      take=undefined
      canvas?.removeEventListener('contextlost',lose)
      canvas?.removeEventListener('contextrestored',restore)
      renderer?.close()
      scene.close()
    }
  }
}
