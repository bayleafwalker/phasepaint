// Fixed profiles only. No path, script or shader comes from the query string.
const scenes={
  mail:{title:'The Night Mail',scale:20,hz:240},
  field:{title:'Drifting Static',scale:1000,hz:12},
  light:{title:'The Passing Light',scale:.5,hz:12}
}
async function openView(canvas,id){
  const scene=scenes[id]
  const bytes=async url=>{
    const response=await fetch(url)
    if(!response.ok)throw Error('Missing painting asset')
    return response
  }
  const buffer=async url=>new Uint8Array(await (await bytes(url)).arrayBuffer())
  let device
  if(id==='light'){
    const [data,pack]=await Promise.all([inflatePack(await (await bytes(assets.light)).blob()),buffer(assets.runtime)])
    device=await openDevice({profile:'indexed',bytes:data},canvas,{pack})
  }else{
    const [plate,cycle]=await Promise.all([bytes(assets.plate).then(r=>r.text()),buffer(assets.blood)])
    device=await openDevice({renderer:id},canvas,{plate,cycle})
  }
  const {gl,engine}=device
  if(!gl)throw Error('This view requires WebGL2')
  const width=3440*scene.scale,height=1440*scene.scale
  return {gl,engine,width,height,draw(tick,x,y,w,h){
    requirePack([tick,x,y,w,h].every(Number.isSafeInteger)&&tick>=0&&x>=0&&y>=0&&
      w>0&&h>0&&x+w<=width&&y+h<=height&&w*18===h*43&&
      canvas.width<=3440&&canvas.height<=1440)
    device.draw(BigInt(tick),{x,y,width:w,height:h,w:canvas.width,h:canvas.height})
  }}
}

async function exhibit(){
  const query=new URLSearchParams(location.search)
  const id=query.get('scene')||'mail'
  if(!Object.hasOwn(scenes,id))throw Error('Unknown painting')
  const scene=scenes[id],canvas=document.querySelector('canvas')
  const get=id=>document.getElementById(id)
  const play=get('play'),info=document.querySelector('output')
  document.querySelector('a[href="?scene='+id+'"]').setAttribute('aria-current','page')
  document.title=scene.title+' · Phasepaint'
  canvas.ariaLabel=scene.title
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  let paused=motion.matches||id==='field'||query.has('still')
  let timer,visible=false,elapsed=0,stamp=null,request=0,last=-1,dirty=true
  let drag=null,x=0,y=0,w=3440*scene.scale,h=1440*scene.scale
  function resize(){
    const unit=Math.max(1,Math.min(80,Math.round(canvas.clientWidth*devicePixelRatio/43)))
    if(canvas.width!==43*unit||canvas.height!==18*unit){
      canvas.width=43*unit
      canvas.height=18*unit
      dirty=true
    }
  }
  resize()
  const view=await openView(canvas,id)
  const limit=(v,max)=>Math.round(Math.max(0,Math.min(max,v)))
  function redraw(){
    request=0
    const now=performance.now()
    if(stamp!==null)elapsed+=now-stamp
    stamp=paused?null:now
    const tick=Math.floor(elapsed*scene.hz/1000)
    if(last!==tick||dirty){
      view.draw(tick,x,y,w,h)
      last=tick
      dirty=false
    }
    if(!paused){
      // Sleep between held poses. Always resample elapsed time on wake.
      if(scene.hz<=12)timer=setTimeout(schedule,(tick+1)*1000/scene.hz-elapsed)
      else schedule()
    }
  }
  function schedule(){
    clearTimeout(timer)
    if(!request&&visible&&!document.hidden&&!view.gl.isContextLost())request=requestAnimationFrame(redraw)
  }
  function update(){
    dirty=true
    play.textContent=paused?'Play':'Pause'
    info.textContent=view.engine+' · '+w.toLocaleString('en-US')+' × '+h.toLocaleString('en-US')+' · '+x+', '+y
    schedule()
  }
  function visibility(){
    cancelAnimationFrame(request)
    request=0
    stamp=null
    update()
  }
  function pan(a,b){
    x=limit(a,view.width-w)
    y=limit(b,view.height-h)
    update()
  }
  function zoom(width,u=.5,v=.5){
    const units=Math.max(1,limit(width/43,view.width/43))
    const dx=w-43*units,dy=h-18*units
    w=43*units;h=18*units
    pan(x+dx*u,y+dy*v)
  }
  play.disabled=false
  play.onclick=()=>{paused=!paused;stamp=null;update()}
  motion.onchange=()=>{if(motion.matches){paused=true;visibility()}}
  get('in').onclick=()=>zoom(w/2)
  get('out').onclick=()=>zoom(w*2)
  get('fit').onclick=()=>zoom(view.width)
  get('detail').onclick=()=>{
    zoom(id==='light'?430:3440)
    if(id==='mail')pan(12460,16600)
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    const r=canvas.getBoundingClientRect()
    zoom(w*(e.deltaY>0?1.5:2/3),(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)
  }
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x,y,a:e.clientX,b:e.clientY}
  }
  canvas.onpointermove=e=>{
    if(drag?.id===e.pointerId)pan(drag.x+(drag.a-e.clientX)*w/canvas.clientWidth,
      drag.y+(drag.b-e.clientY)*h/canvas.clientHeight)
  }
  canvas.onlostpointercapture=()=>{drag=null}
  canvas.onkeydown=e=>{
    const move={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
    if(move)pan(x+move[0]*w/8,y+move[1]*h/8)
    else if(e.key===' ')play.click()
    else if(e.key==='+'||e.key==='=')zoom(w/2)
    else if(e.key==='-')zoom(w*2)
    else return
    e.preventDefault()
  }
  new ResizeObserver(()=>{resize();schedule()}).observe(canvas)
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;visibility()}).observe(canvas)
  document.addEventListener('visibilitychange',visibility)
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault()
    visible=false;paused=true;visibility()
    play.disabled=true
    info.textContent='Graphics interrupted. Reload to restart.'
  })
  update()
}
exhibit().catch(error=>{document.querySelector('output').textContent=error.message})
