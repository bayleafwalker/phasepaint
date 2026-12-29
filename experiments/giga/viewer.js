function start(){
  const qs=new URLSearchParams(location.search)
  const el=id=>document.getElementById(id)
  const canvas=document.querySelector('canvas'),status=el('status'),retry=el('retry')
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false})
  if(!gl){status.textContent='WebGL2 unavailable. Enable graphics acceleration and reload.';return}
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  let paused=qs.has('still')||motion.matches,frame,previous=null,elapsed=0,tick=0
  let x=0,y=0,stride=20,tour='fit',dirty=true,device=null,engine,rotate,source
  let pending=null,hide,started,first=null,queued=null,replaced=0,submitted=0,loadingEngine
  const toggle=el('toggle'),panel=el('panel'),playback=el('playback')
  const metrics=el('metrics'),run=el('run'),mode=el('mode'),note=el('note')
  const warning=note.textContent
  let load=0,deadline=0,timer,priorPause,draws=0
  let gpuTimer,gpuMs=null,gpuQuery=null,gpuPoll=null
  let mark,batch,last,lag=null,gaps=0,record=null
  function reset(){
    clearTimeout(gpuPoll)
    if(gpuQuery&&!gl.isContextLost())gl.deleteQuery(gpuQuery)
    gpuQuery=gpuPoll=gpuMs=last=lag=null
    gaps=0
    begin()
  }
  function begin(){
    mark=performance.now()
    batch={frames:0,submit:0,palette:0,upload:0,pixels:0,hits:0,intervals:[]}
  }
  function collectGpuTime(){
    if(!gpuQuery)return
    if(gl.isContextLost()){
      if(gpuPoll!==null)clearTimeout(gpuPoll)
      gpuPoll=null;gpuQuery=null;gpuMs=null
      return
    }
    if(gl.getParameter(gpuTimer.GPU_DISJOINT_EXT)){
      gl.deleteQuery(gpuQuery);gpuQuery=null;gpuMs=null
      if(gpuPoll!==null){clearTimeout(gpuPoll);gpuPoll=null}
    }else if(gl.getQueryParameter(gpuQuery,gl.QUERY_RESULT_AVAILABLE)){
      gpuMs=gl.getQueryParameter(gpuQuery,gl.QUERY_RESULT)/1e6
      record?.gpu.push(gpuMs)
      gl.deleteQuery(gpuQuery);gpuQuery=null
      if(gpuPoll!==null){clearTimeout(gpuPoll);gpuPoll=null}
      if(!panel.hidden)show()
    }else if(gpuPoll===null){
      gpuPoll=setTimeout(()=>{gpuPoll=null;collectGpuTime()},16)
    }
  }
  function show(){
    if(panel.hidden)return
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
    const ms=n=>n==null?'—':n.toFixed(2)
    metrics.textContent=[
      (engine?.name||'…')+' · WebGL2 · '+(!device?'waiting':document.hidden?'hidden':paused?'paused':last?.rate||'sampling'),
      'Frame '+ms(last?.cpu)+' ms CPU submit',
      gpuTimer?'GPU draw '+ms(gpuMs)+' ms async':'GPU timer unavailable',
      'Ink '+ms(last?.palette)+' · upload '+ms(last?.upload)+' ms CPU',
      'rAF p50 / p95 '+ms(last?.median)+' / '+ms(last?.tail)+' ms',
      gaps+' intervals >6.94 ms (144 Hz target)',
      'Presentation & missed frames unknown',
      'Input → submit '+ms(lag)+' ms · '+replaced+' merged',
      'Load → submit '+ms(first)+' ms',
      w+' × '+h+' · '+((w*h*4+(device?.bytes||0))/1048576).toFixed(2)+' MiB RGBA incl. cache',
      load===1?'3,440,000 × 1,440,000 virtual':'68,800 × 28,800 · stride '+stride,
      (load||1)+' pass'+(load>1?'es':'')+' · '+(last?.mp??'—')+' MP shaded/frame',
      load?draws+' draws · '+Math.max(0,Math.ceil((deadline-performance.now())/1000))+' s left':
        (last?.hits||0)+' cached / '+(last?.count||0)+' sampled frames'
    ].join('\n')
  }
  function paint(){
    if(!device||document.hidden||gl.isContextLost())return
    dirty=false
    const stats=panel.hidden&&!record?null:batch
    const palette=stats?.palette,upload=stats?.upload
    if(stats)collectGpuTime()
    const start=performance.now(),measureGpu=stats&&gpuTimer&&!gpuQuery
    const age=load?Math.min(2400,Math.max(1,Math.floor((start-deadline+10000)*.24))):0
    if(measureGpu){gpuQuery=gl.createQuery();gl.beginQuery(gpuTimer.TIME_ELAPSED_EXT,gpuQuery)}
    if(load===8)gl.enable(gl.BLEND)
    for(let i=0;i<(load||1);i++){
      if(load===8){
        gl.blendColor(0,0,0,1/(i+1))
        gl.blendFunc(gl.CONSTANT_ALPHA,gl.ONE_MINUS_CONSTANT_ALPHA)
      }
      device.paint((tick+i)%5760,x,y,stride,load===1?age:0,paused,stats)
    }
    if(load===8)gl.disable(gl.BLEND)
    if(load)draws+=load
    submitted++
    if(measureGpu){
      gl.endQuery(gpuTimer.TIME_ELAPSED_EXT)
      if(gpuPoll===null)gpuPoll=setTimeout(()=>{gpuPoll=null;collectGpuTime()},16)
    }
    const now=performance.now()
    first??=now-started
    if(queued!==null){lag=now-queued;queued=null}
    if(!stats)return
    if(record){
      record.cpu.push(now-start)
      record.palette.push(stats.palette-palette)
      record.upload.push(stats.upload-upload)
    }
    stats.submit+=now-start
    const n=++stats.frames,span=now-mark
    if(span>=500||paused){
      const times=stats.intervals.sort((a,b)=>a-b)
      last={cpu:stats.submit/n,palette:stats.palette/n,upload:stats.upload/n,
        median:times[Math.floor(times.length*.5)],tail:times[Math.floor(times.length*.95)],
        count:n,hits:stats.hits,mp:(stats.pixels/n/1e6).toFixed(2),
        rate:(n*1000/span).toFixed(1)+' fps submitted'}
      begin()
      show()
    }
  }
  function wake(){
    if(frame==null&&device&&!document.hidden&&!gl.isContextLost()&&(dirty||!paused))
      frame=requestAnimationFrame(play)
  }
  function schedule(){
    playback.textContent=load?'Stop':paused?'Play':'Pause'
    cancelAnimationFrame(frame)
    frame=previous=null
    dirty=true
    reset()
    show()
    wake()
  }
  function stop(reason){
    if(!load)return
    clearTimeout(timer)
    const duration=performance.now()-(deadline-10000)
    load=0;paused=priorPause
    mode.disabled=false;run.textContent='Start'
    note.textContent=reason+' · '+draws+' draws in '+(duration/1000).toFixed(2)+' s. '+warning
    schedule()
  }
  run.disabled=true
  run.onclick=()=>{
    if(load){stop('Stopped');return}
    if(!device||document.hidden||gl.isContextLost())return
    pointers.clear()
    priorPause=paused;paused=false
    mode.disabled=true;run.textContent='Stop'
    load=mode.value==='8'?8:1;draws=0
    deadline=performance.now()+10000
    timer=setTimeout(()=>stop('Complete'),10000)
    note.textContent='GPU load active · Stop or Escape to cancel'
    schedule()
  }
  toggle.disabled=playback.disabled=false
  toggle.onclick=()=>{
    stop('Stopped')
    panel.hidden=!panel.hidden
    toggle.setAttribute('aria-expanded',!panel.hidden)
    toggle.textContent=panel.hidden?'Stats · S':'Close · S'
    reset()
    if(!panel.hidden){dirty=true;show();wake()}
  }
  playback.onclick=()=>{
    if(load)stop('Stopped')
    else {paused=!paused;schedule()}
  }
  function follow(){
    let centre=(870+2320*tick/5760)%2320
    if(centre>1677 || centre<43){
      tick=3840
      elapsed=tick/.24
      centre=(870+2320*tick/5760)%2320
    }
    x=Math.round(centre*40)-1720
  }
  function play(now){
    frame=null
    if(document.hidden||!device||gl.isContextLost())return
    if(load && previous!==null && now-previous>100){
      stop('Stopped after frame gap >100 ms')
      return
    }
    if(load && (performance.now()>=deadline || gpuMs>100)){
      stop(gpuMs>100?'Stopped after GPU draw >100 ms':'Complete')
      return
    }
    if(!paused){
      if(previous!==null){
        const dt=now-previous
        elapsed+=dt
        record?.intervals.push(dt)
        if(!panel.hidden){
          batch.intervals.push(dt)
          if(dt>1000/144)gaps++
        }
      }
      previous=now
      const next=Math.floor(elapsed*.24)%5760
      if(next!==tick){
        tick=next
        if(tour==='train')follow()
        dirty=true
      }
    }
    if(dirty)paint()
    wake()
  }
  function view(a,b,s,name=s===20?'fit':'manual'){
    stop('Navigation')
    tour=name
    for(const button of document.querySelectorAll('[data-view]'))
      button.setAttribute('aria-pressed',button.dataset.view===name)
    stride=s
    x=Math.round(Math.max(0,Math.min(68800-3440*s,a)))
    y=Math.round(Math.max(0,Math.min(28800-1440*s,b)))
    document.body.classList.toggle('zoom',s<20)
    el('position').textContent=(20/s).toFixed(1)+'× · '+(name==='manual'?x+', '+y:name)
    el('in').disabled=s===.25
    el('out').disabled=s===20
    if(queued!==null)replaced++
    queued=performance.now()
    dirty=true
    wake()
  }
  const pointers=new Map()
  function choose(name){
    pointers.clear()
    if(name==='train'){follow();view(x,12920,1,'train')}
    else if(name==='town')view(12460,16600,1,'town')
    else if(name==='room')view(13590,16596,.25,'room')
    else view(0,0,20,'fit')
  }
  for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>choose(button.dataset.view)
  const point=e=>{
    const r=canvas.getBoundingClientRect()
    return [(e.clientX-r.left)*3440/r.width,(e.clientY-r.top)*1440/r.height]
  }
  const clamp=s=>Math.min(20,Math.max(.25,Math.round(s*4)/4))
  function zoom(out,a=1720,b=720){
    const next=clamp(stride*(out?1.5:.66))
    view(x+a*(stride-next),y+b*(stride-next),next)
  }
  el('out').onclick=()=>zoom(true)
  el('in').onclick=()=>zoom(false)
  function gesture(){
    const [[a,b],[c,d]=[a,b]]=[...pointers.values()]
    return {a:(a+c)/2,b:(b+d)/2,distance:Math.hypot(c-a,d-b),x,y,stride}
  }
  let drag,moved
  canvas.onpointerdown=e=>{
    if(e.button!==0||pointers.size>=2)return
    stop('Navigation')
    if(e.isTrusted)canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,point(e))
    drag=gesture()
    moved=pointers.size===2
  }
  canvas.onpointermove=e=>{
    if(!pointers.has(e.pointerId))return
    pointers.set(e.pointerId,point(e))
    const {a,b,distance}=gesture()
    if(Math.hypot(a-drag.a,b-drag.b)>6)moved=true
    if(!moved)return
    const s=drag.distance?clamp(drag.stride*drag.distance/Math.max(1,distance)):drag.stride
    view(drag.x+drag.a*drag.stride-a*s,drag.y+drag.b*drag.stride-b*s,s)
  }
  canvas.onpointercancel=canvas.onlostpointercapture=canvas.onpointerup=e=>{
    if(!pointers.delete(e.pointerId))return
    if(pointers.size){drag=gesture();moved=true;return}
    if(e.type==='pointerup'&&!moved){
      const [a,b]=point(e)
      if(stride<=1)choose('fit')
      else view(x+a*stride-1720,y+b*stride-720,1)
    }
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    if(e.deltaY){pointers.clear();zoom(e.deltaY>0,...point(e))}
  }
  document.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return
    if(e.key==='Escape'){choose('fit');return}
    if(e.target.matches('select'))return
    const step=e.shiftKey?512:64
    const arrows={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}
    if(Object.hasOwn(arrows,e.key)){
      e.preventDefault()
      const [dx,dy]=arrows[e.key]
      view(x+dx*stride,y+dy*stride,stride)
    }
    if(['+','=','-'].includes(e.key))zoom(e.key==='-')
    if(e.code==='KeyT')choose('train')
    if(e.code==='KeyC')choose('town')
    if(e.code==='KeyR')choose('room')
    if(e.code==='KeyS'&&!e.repeat)toggle.click()
    if(e.code==='Space'&&!e.target.matches('button:focus-visible')){
      e.preventDefault()
      if(!e.repeat)playback.click()
    }
    if(e.key==='?'&&device){clearTimeout(hide);status.hidden=!status.hidden}
  })
  function resize(){
    if(document.hidden)return
    const scale=Math.min(1,canvas.getBoundingClientRect().width*devicePixelRatio/3440)
    const w=Math.max(1,Math.round(3440*scale)),h=Math.max(1,Math.round(1440*scale))
    if(canvas.width===w&&canvas.height===h)return
    pointers.clear()
    stop('Resized')
    canvas.width=w;canvas.height=h
    device?.discard()
    schedule()
  }
  new ResizeObserver(resize).observe(canvas)
  window.addEventListener('resize',resize)
  function trackDensity(){
    matchMedia('(resolution: '+devicePixelRatio+'dppx)').addEventListener('change',()=>{
      resize()
      trackDensity()
    },{once:true})
  }
  trackDensity()
  function suspend(){
    pointers.clear()
    stop('Hidden')
    pending?.abort()
    pending=null
    schedule()
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)suspend()
    else {
      resize()
      if(!device&&!pending&&!gl.isContextLost())open()
      else schedule()
    }
  })
  motion.onchange=()=>{stop('Motion preference changed');paused=motion.matches;schedule()}
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault()
    device=null
    run.disabled=true
    stop('Context lost')
    suspend()
    clearTimeout(hide)
    status.hidden=false
    status.textContent='Graphics lost. Waiting for the browser to restore this view.'
    retry.hidden=true
  })
  canvas.addEventListener('webglcontextrestored',open)
  retry.onclick=open
  async function open(){
    pending?.abort()
    if(document.hidden||gl.isContextLost())return
    const request=pending=new AbortController()
    const timeout=setTimeout(()=>request.abort(),15000)
    started=performance.now()
    first=null
    status.hidden=false
    status.textContent='Lighting the crossing… Choose a view while it loads.'
    retry.hidden=false
    retry.textContent='Restart load'
    try{
      resize()
      if(!source){
        const response=await fetch('experiments/giga/plate.frag',{signal:request.signal})
        if(!response.ok)throw Error('plate.frag HTTP '+response.status)
        const text=await response.text()
        if(request!==pending||request.signal.aborted)throw Error('Load interrupted')
        source=text
      }
      if(!engine){
        // The shared Wasm loader owns its fetch. A late result cannot replace a live engine.
        loadingEngine??=kernel(qs.get('engine'))
        const loaded=await Promise.race([loadingEngine,
          new Promise(resolve=>setTimeout(()=>resolve({name:'js'}),2500))])
        if(request!==pending||request.signal.aborted)throw Error('Load interrupted')
        engine=loaded
        rotate=inks(engine)
      }
      device=renderer(gl,source,rotate)
      gpuTimer=gl.getExtension('EXT_disjoint_timer_query_webgl2')
      run.disabled=false
      retry.hidden=true
      status.textContent='The Night Mail · '+engine.name+' · Tap for detail · Pinch or scroll to zoom · Drag or arrows to pan · Space pauses · ? help'
      hide=setTimeout(()=>status.hidden=true,5500)
      schedule()
      if(qs.has('still'))window.probe={gl,render:device.render,rotate,engine:engine.name,
        async sample(ms){
          if(record||!Number.isInteger(ms)||ms<500||ms>5000||paused||!panel.hidden)throw Error('Use 500–5000 ms while playing with Stats closed')
          reset()
          const samples={cpu:[],palette:[],upload:[],gpu:[],intervals:[],timer:!!gpuTimer}
          const initial=submitted
          record=samples
          try{
            performance.mark('night-start')
            await new Promise(resolve=>setTimeout(resolve,ms))
            performance.mark('night-stop')
            if(!device||gl.isContextLost()||paused||document.hidden||submitted-initial!==samples.cpu.length)
              throw Error('Interrupted sample')
            return samples
          }finally{record=null;reset()}
        },
        get view(){return [x,y,stride,tick]},get load(){return load},get draws(){return draws},
        get submitted(){return submitted},get ready(){return !!device},get replaced(){return replaced}}
    }catch(error){
      if(request!==pending)return
      source=null
      status.textContent=request.signal.aborted?'Load timed out. Retry to keep this view.':error.message
      retry.textContent='Retry'
    }finally{
      clearTimeout(timeout)
      if(request===pending)pending=null
    }
  }
  choose(qs.get('tour'))
  queued=null
  open()
}
start()
