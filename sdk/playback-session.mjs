// One portable CPU renderer, owned by whichever thread holds the canvas.
// No frame messages cross the worker boundary. PR01 is the handoff format.
import {load} from './host.mjs'
import {wakeDelay} from './probe.mjs'

const last=(1n<<64n)-1n
export async function session({source,request,limits,work,trace,sent},fail,signal,runtimeLoader){
  const received=trace?performance.now():0
  let decoding
  const scene=await load(source,{portable:true,
    reserveSource:trace?()=>{decoding=performance.now()}:undefined,
    patches:limits?.maxPixels?'auto':false,privateRenderer:true,limits,signal,runtimeLoader})
  const startup=trace?{
    dispatchMs:sent===undefined?0:Math.max(0,performance.timeOrigin+received-sent),
    sourceMs:decoding-received,decodeMs:performance.now()-decoding
  }:undefined
  return bindSession(scene,{request,work,trace,startup},fail)
}

// A host can supply a clock for deterministic deadline replay.
export function bindSession(scene,{request,work,trace,startup},fail,clock=globalThis){
  const {performance}=clock
  const {format,hz,width,height,clocks}=scene.info
  function validate(r){
    const q=scene.restore(r instanceof Uint8Array?r:scene.save(r))
    scene.preflightPlayback(q,work)
    return q
  }
  let q
  try{
    if(!scene.preflightPlayback||format==='SP01')throw RangeError('CPU edition required')
    q=validate(request)
  }catch(e){scene.close();throw e}
  let canvas,renderer,deadline=null,origin,start,anchor,handle,frame=false
  let playing=false,hidden=false,lost=false,closed=false,draws=0
  const samples=[],times=[],drawUs=[]
  const running=()=>playing&&!hidden&&!lost&&!closed
  function sample(){
    if(!running())return q.sample
    const t=origin+BigInt(Math.floor(Math.max(0,performance.now()-start)*hz/1000))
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
    deadline=renderer.nextChange(q)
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
    const remaining=Number(deadline-origin)*1000/hz-(performance.now()-start)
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
      q={...q,sample:t}
      paint()
      if(t===last)playing=false
      schedule(false,deadline!==null&&deadline>t+1n?Number(deadline-due)*1000/hz:0)
    }catch(error){fail(error)}
  }
  function freeze(){
    cancel()
    const t=sample()
    q={...q,sample:t}
    if(deadline!==null&&t>=deadline)paint()
    if(t===last)playing=false
  }
  function resume(){
    if(!running())return
    origin=q.sample
    start=Math.max(anchor??0,performance.now())
    schedule()
  }
  function lose(event){
    event.preventDefault()
    if(closed||lost)return
    const t=sample()
    cancel()
    q={...q,sample:t}
    lost=true
  }
  function restore(){
    if(!lost||closed)return
    try{
      if(renderer.updateView||renderer.updatePanorama)renderer.invalidate()
      paint()
      lost=false
      resume()
    }catch(error){fail(error)}
  }
  return {
    info:{format,hz,width,height,clocks},
    async attach(target,invisible){
      canvas=target
      hidden=invisible
      canvas.width=q.outputWidth
      canvas.height=q.outputHeight
      renderer=await scene.createRenderer({canvas})
      canvas.addEventListener('contextlost',lose)
      canvas.addEventListener('contextrestored',restore)
      paint()
    },
    command(op,value){
      if(closed)throw Error('Playback closed')
      if(op==='set'){
        const next=validate(value)
        cancel()
        anchor=undefined
        q=next
        if(q.sample===last)playing=false
        if(!lost){paint();resume()}
      }else if(op==='playAt'){
        if(!Number.isFinite(value)||value<0||value>Number.MAX_SAFE_INTEGER)
          throw RangeError('Invalid playback start')
        if(playing)throw Error('Already playing')
        if(q.sample!==last){
          const now=performance.now()
          const target=value-performance.timeOrigin
          anchor=target>now?target:undefined
          playing=true
          if(running()){
            origin=q.sample
            start=target
            if(start<=now){
              const t=sample()
              q={...q,sample:t}
              if(deadline!==null&&t>=deadline)paint()
              if(t===last)playing=false
            }
            schedule()
          }
        }
      }else if(op==='play'){
        if(!playing&&q.sample!==last){playing=true;resume()}
      }else if(op==='pause'){
        if(running())freeze()
        anchor=undefined
        playing=false
      }else if(op==='hidden'){
        if(value!==hidden){
          if(running())freeze()
          hidden=value
          resume()
        }
      }else if(op!=='snapshot')throw Error('Unknown playback command')
      if(op==='snapshot'&&lost)throw Error('Canvas unavailable')
      const pixels=op==='snapshot'&&value?
        canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data:undefined
      return {startup,record:scene.save(q),events:renderer.events(q),draws,playing,hidden,lost,
        running:running(),deadline,pixels,samples:op==='snapshot'&&trace?samples.slice():undefined,
        drawUs:op==='snapshot'&&trace?drawUs.slice():undefined,
        times:op==='snapshot'&&trace?times.slice():undefined}
    },
    close(){
      closed=true
      cancel()
      canvas?.removeEventListener('contextlost',lose)
      canvas?.removeEventListener('contextrestored',restore)
      renderer?.close()
      scene.close()
    }
  }
}
