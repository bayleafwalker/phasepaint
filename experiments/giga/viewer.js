// One 16 × 16 Phasepaint patch. Each row has its own phase and speed.
// One call to the original scatter kernel updates all the animated inks.
function inks(engine){
  const stops=[
    ['6a548c','f8bbbc'],['875260','ffbb58'],['ffb547','ffffbf'],['4c456f','aebce0'],
    ['743133','fc7841'],['388b9e','b8e3cc'],['bc5851','ffda7c'],['451c39','ed6655'],
    ['121c36','2f4d75'],['1c3455','4184a0'],['325771','7ec3ca'],['8d4760','f8916a'],
    ['dd6550','fff4a8'],['703649','c14d3c'],['e09862','fff3b1'],['524465','f6b48c']
  ]
  const speeds=[7,5,11,3,13,5,3,6,1,2,3,4,7,5,2,1]
  const bytes=new Uint8ClampedArray(1024)
  const pixels=new Uint32Array(bytes.buffer),offsets=Uint32Array.from(pixels.keys()),keys=offsets.slice()
  const ramp=new Uint32Array(256)
  const tables=Array.from({length:360},(_,t)=>{
    const data=new Uint8ClampedArray(1024)
    for(let i=0;i<256;i++){
      const row=i>>4
      const u=.5-.5*Math.cos(Math.PI*2*((i&15)+t*speeds[row]/360)/16)
      for(let j=0;j<3;j++){
        const [a,b]=stops[row].map(hex=>parseInt(hex.slice(j*2,j*2+2),16))
        data[i*4+j]=a+(b-a)*u
      }
      data[i*4+3]=255
    }
    return new Uint32Array(data.buffer)
  })
  const p={x:0,y:0,image:new ImageData(bytes,16),buffers:[pixels,offsets,keys,ramp]}
  p.run=step=>{for(let i=0;i<256;i++)pixels[i]=ramp[(keys[i]&~15)+((keys[i]+step)&15)]}
  validate([p])
  bind(engine,[p])
  return t=>{
    const step=Math.floor(t/360)
    const table=tables[t%360]
    for(let i=0;i<256;i++)p.buffers[3][i]=table[(i&~15)+((i+step*(speeds[i>>4]-1))&15)]
    p.run(step&15)
    return p.image.data
  }
}

async function start(){
  const qs=new URLSearchParams(location.search)
  const canvas=document.querySelector('canvas'),status=document.querySelector('#status')
  const [engine,source]=await Promise.all([kernel(qs.get('engine')),fetch('experiments/giga/plate.frag').then(r=>r.text())])
  const rotate=inks(engine)
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false})
  if(!gl || gl.drawingBufferWidth!==3440 || gl.drawingBufferHeight!==1440)throw Error('Requires WebGL2 and a 3440 × 1440 drawing buffer.')
  const program=gl.createProgram()
  function shader(type,src){
    const s=gl.createShader(type)
    gl.shaderSource(s,'#version 300 es\n'+src)
    gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(program,s)
    gl.deleteShader(s)
  }
  shader(gl.VERTEX_SHADER,'void main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.0*v-1.0,0.,1.);}')
  shader(gl.FRAGMENT_SHADER,source)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.disable(gl.DITHER)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,16,16)
  const camera=gl.getUniformLocation(program,'camera'),time=gl.getUniformLocation(program,'time')
  const drift=gl.getUniformLocation(program,'drift')
  function render(t,x=0,y=0,stride=20,offset=0){
    gl.uniform1i(drift,offset)
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,16,16,gl.RGBA,gl.UNSIGNED_BYTE,rotate(t))
    gl.uniform3i(camera,x,y,stride)
    gl.uniform1f(time,(t%5760)/5760)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  let paused=qs.has('still')||motion.matches,frame,previous=null,elapsed=0,tick=0
  let x=0,y=0,stride=20,drag,tour='fit'
  function selectView(name){
    tour=name
    for(const button of document.querySelectorAll('[data-view]'))
      button.setAttribute('aria-pressed',button.dataset.view===name)
  }
  function follow(){
    let centre=(870+2320*tick/5760)%2320
    // Rejoin the inbound train when the carriage leaves the canvas.
    if(centre>1677 || centre<43){
      tick=3840
      elapsed=tick/.24
      centre=(870+2320*tick/5760)%2320
    }
    x=Math.round(centre*40)-1720
  }
  function choose(name){
    if(name==='fit')stop('Stopped')
    if(name==='train'){follow();view(x,12920,1,'train')}
    else if(name==='town')view(12460,16600,1,'town')
    else view(0,0,20,'fit')
  }
  for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>choose(button.dataset.view)
  const toggle=document.querySelector('#toggle'),panel=document.querySelector('#panel')
  const metrics=document.querySelector('#metrics'),run=document.querySelector('#run')
  const mode=document.querySelector('#mode'),note=document.querySelector('#note')
  const warning=note.textContent
  let load=0,deadline=0,timer,priorPause,draws=0
  let mark=performance.now(),frames=0,submit=0,gpuMs=null,gpuQuery=null,gpuPoll=null
  const gpuTimer=gl.getExtension('EXT_disjoint_timer_query_webgl2')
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
      gl.deleteQuery(gpuQuery);gpuQuery=null
      if(gpuPoll!==null){clearTimeout(gpuPoll);gpuPoll=null}
      if(!panel.hidden)show()
    }else if(gpuPoll===null){
      gpuPoll=setTimeout(()=>{gpuPoll=null;collectGpuTime()},16)
    }
  }
  function show(fps){
    const staticMode=load===1
    metrics.textContent=[
      engine.name+' · WebGL2 · '+(paused?'paused':fps==null?'sampling':fps.toFixed(1)+' fps submitted'),
      'Frame '+(frames?(submit/frames).toFixed(2):'—')+' ms CPU submit',
      gpuTimer?'GPU draw '+(gpuMs==null?'—':gpuMs.toFixed(2))+' ms async':'GPU timer unavailable',
      '3440 × 1440 · 18.9 MiB RGBA',
      staticMode?'3,440,000 × 1,440,000 virtual':'68,800 × 28,800 · stride '+stride,
      (load||1)+' pass'+(load>1?'es':'')+' · '+((load||1)*4.9536).toFixed(2)+' MP/frame',
      load?draws+' draws · '+Math.max(0,Math.ceil((deadline-performance.now())/1000))+' s left':'240 Hz clock · 1 KiB palette'
    ].join('\n')
  }
  function toggleStats(){
    if(load)stop('Stopped')
    panel.hidden=!panel.hidden
    toggle.setAttribute('aria-expanded',!panel.hidden)
    toggle.textContent=panel.hidden?'Stats · S':'Close · S'
    mark=performance.now();frames=submit=0;gpuMs=null
    if(!panel.hidden){paint();if(!paused)show()}
  }
  toggle.disabled=false
  toggle.onclick=toggleStats
  const paint=()=>{
    if(panel.hidden){render(tick,x,y,stride);return}
    collectGpuTime()
    const start=performance.now(),measureGpu=!panel.hidden&&gpuTimer&&!gpuQuery
    const age=load?Math.min(2400,Math.max(1,Math.floor((start-deadline+10000)*.24))):0
    if(measureGpu){gpuQuery=gl.createQuery();gl.beginQuery(gpuTimer.TIME_ELAPSED_EXT,gpuQuery)}
    if(load===8)gl.enable(gl.BLEND)
    for(let i=0;i<(load||1);i++){
      // Every supersample contributes to the visible frame.
      if(load===8){
        gl.blendColor(0,0,0,1/(i+1))
        gl.blendFunc(gl.CONSTANT_ALPHA,gl.ONE_MINUS_CONSTANT_ALPHA)
      }
      render((tick+i)%5760,x,y,stride,load===1?age:0)
    }
    if(load===8)gl.disable(gl.BLEND)
    if(load)draws+=load
    submit+=performance.now()-start
    frames++
    if(measureGpu){
      gl.endQuery(gpuTimer.TIME_ELAPSED_EXT)
      if(gpuPoll===null)gpuPoll=setTimeout(()=>{gpuPoll=null;collectGpuTime()},16)
    }
    const span=performance.now()-mark
    if(span>=500||paused){
      show(frames*1000/span)
      mark=performance.now();frames=submit=0
    }
  }
  function stop(reason){
    if(!load)return
    clearTimeout(timer)
    const duration=performance.now()-(deadline-10000)
    load=0;paused=priorPause
    mode.disabled=false;run.textContent='Start'
    note.textContent=reason+' · '+draws+' draws in '+(duration/1000).toFixed(2)+' s. '+warning
    gpuMs=null;frames=submit=0;mark=performance.now()
    schedule()
    if(!gl.isContextLost()&&!document.hidden)paint()
    show()
  }
  run.onclick=()=>{
    if(load){stop('Stopped');return}
    if(document.hidden||gl.isContextLost())return
    priorPause=paused;paused=false
    mode.disabled=true;run.textContent='Stop'
    load=mode.value==='8'?8:1;draws=0
    mark=performance.now();frames=submit=0;gpuMs=null
    deadline=mark+10000
    timer=setTimeout(()=>stop('Complete'),10000)
    note.textContent='GPU load active · Stop or Escape to cancel'
    show()
    schedule()
  }
  function play(now){
    if(load && previous!==null && now-previous>100){
      stop('Stopped after frame gap >100 ms')
      return
    }
    if(load && (performance.now()>=deadline || gpuMs>100)){
      stop(gpuMs>100?'Stopped after GPU draw >100 ms':'Complete')
      return
    }
    if(previous!==null)elapsed+=now-previous
    previous=now
    const next=Math.floor(elapsed*.24)%5760
    if(next!==tick){tick=next;if(tour==='train')follow();paint()}
    frame=requestAnimationFrame(play)
  }
  const playback=document.querySelector('#playback')
  playback.disabled=false
  playback.onclick=()=>{
    if(load)stop('Stopped')
    else {paused=!paused;schedule();show()}
  }
  function schedule(){
    playback.textContent=load?'Stop':paused?'Play':'Pause'
    cancelAnimationFrame(frame)
    previous=null
    if(!paused&&!document.hidden)frame=requestAnimationFrame(play)
  }
  function view(a,b,s,name=s===20?'fit':'manual'){
    selectView(name)
    stride=s
    x=Math.round(Math.max(0,Math.min(68800-3440*s,a)))
    y=Math.round(Math.max(0,Math.min(28800-1440*s,b)))
    document.body.classList.toggle('zoom',s<20)
    paint()
  }
  const point=e=>{
    const r=canvas.getBoundingClientRect()
    return [(e.clientX-r.left)*3440/r.width,(e.clientY-r.top)*1440/r.height]
  }
  canvas.onpointerdown=e=>{
    if(load)return
    canvas.setPointerCapture(e.pointerId)
    drag={p:point(e),x,y,moved:false}
  }
  canvas.onpointermove=e=>{
    if(!drag)return
    const [a,b]=point(e),dx=a-drag.p[0],dy=b-drag.p[1]
    if(Math.hypot(dx,dy)>6)drag.moved=true
    if(drag.moved && stride<20)view(drag.x-dx*stride,drag.y-dy*stride,stride)
  }
  canvas.onpointercancel=()=>drag=null
  canvas.onpointerup=e=>{
    if(drag&&!drag.moved){
      const [a,b]=point(e)
      if(stride===1)view(0,0,20)
      else view(x+a*stride-1720,y+b*stride-720,1)
    }
    drag=null
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    if(load)return
    const [a,b]=point(e),next=Math.max(1,Math.min(20,Math.round(stride*(e.deltaY>0?1.5:.66))))
    view(x+a*(stride-next),y+b*(stride-next),next)
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){stop('Stopped');view(0,0,20);return}
    if(e.code==='KeyT'&&!e.ctrlKey&&!e.metaKey)choose('train')
    if(e.code==='KeyC'&&!e.ctrlKey&&!e.metaKey)choose('town')
    if(e.code==='KeyS'&&!e.ctrlKey&&!e.metaKey&&!e.repeat)toggleStats()
    if(e.code==='Space'&&!e.target.matches('button:focus-visible,select')){
      e.preventDefault()
      playback.click()
    }
    if(e.key==='?')status.hidden=!status.hidden

  })
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)stop('Hidden')
    else paint()
    schedule()
  })
  motion.onchange=()=>{stop('Motion preference changed');paused=motion.matches;schedule()}
  const hide=setTimeout(()=>status.hidden=true,5500)
  canvas.onwebglcontextlost=e=>{
    e.preventDefault();stop('Context lost');paused=true;schedule();clearTimeout(hide);run.disabled=playback.disabled=true
    status.hidden=false;status.textContent='Graphics context lost. Reload to restore.'
  }
  choose(qs.get('tour'))
  schedule()
  status.textContent='The Night Mail · 68,800 × 28,800 · '+engine.name+' · Click for detail · Scroll to zoom · Drag to pan · Space pauses · ? toggles help'
  if(qs.has('still'))window.probe={gl,render,rotate,engine:engine.name,get view(){return [x,y,stride,tick]},get load(){return load},get draws(){return draws}}
}
start().catch(e=>{document.querySelector('#status').textContent=e.message;console.error(e)})
