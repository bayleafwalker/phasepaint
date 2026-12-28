'use strict'
const $=id=>document.getElementById(id)
const canvas=document.querySelector('canvas'),out=document.querySelector('output')
const root='experiments/tidebook/', journalName='phasepaint.tides.v1'
const W=68800,H=28800,TAU=Math.PI*2
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const now=()=>Date.now()/1000
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
let live=true
function load(){
  try{
    const list=JSON.parse(localStorage.getItem(journalName)||'[]')
    if(Array.isArray(list))return list.filter(l=>l&&[l.x,l.y,l.born,l.care,l.last,l.visits].every(Number.isFinite)
      &&l.born>=0&&l.care>=0&&l.visits>=0&&l.x>=.31*W&&l.x<=.92*W&&l.y>=.64*H&&l.y<=.95*H).slice(0,12)
  }catch{live=false}
  return []
}
let lights=load()
const opened=now()
function save(){
  try{localStorage.setItem(journalName,JSON.stringify(lights))}
  catch{live=false}
}
function report(text){
  out.textContent=text+(live?'':' · Session only, local storage unavailable')
}
function info(){
  const date=new Date(((paused?held:now())+offset)*1000).toLocaleDateString(undefined,{dateStyle:'long'})
  report(offset?'Preview · '+date+' · No changes saved':lights.length?
    lights.length+' of 12 lights · '+lights.reduce((n,l)=>n+l.visits,0)+' return marks · Preview a later year':
    'Place a light on the water. Return on another tide to see it flower.')
}
let paused=reduced.matches,held=opened,offset=0,planting=false
let zoom=1,cx=W/2,cy=H/2,draw,frame,previous=0,written=0,activeTime=0
function camera(){
  const w=W/zoom,h=H/zoom
  cx=clamp(cx,w/2,W-w/2);cy=clamp(cy,h/2,H-h/2)
  return [cx-w/2,cy-h/2,w/canvas.width]
}
function focus(scale,x=cx,y=cy){
  zoom=clamp(scale,1, W/canvas.width);cx=x;cy=y
  camera()
  paint()
}
function place(x,y){
  if(offset)return
  if(x<W*.31||x>W*.92||y<H*.64||y>H*.95)return report('Choose open water away from the shore.')
  if(lights.length>=12)return report('All twelve lights are on the water.')
  if(lights.some(l=>Math.hypot(l.x-x,l.y-y)<1900))return report('Give the other roots more room.')
  const t=now()
  lights.push({x:Math.floor(x),y:Math.floor(y),born:t,last:t,care:0,visits:0})
  lights.sort((a,b)=>a.y-b.y)
  save();arm(false);paint()
}
function arm(value){
  planting=value
  document.body.toggleAttribute('data-plant',value)
  $('plant').setAttribute('aria-pressed',String(value))
  $('plant').textContent=value?'Cancel':'Leave a light'
  if(value)report('Click open water below the moon or the archive.')
  else info()
}
function paint(){
  if(!draw)return
  const t=(paused?held:now())+offset
  draw(t,camera(),lights)
}
function tick(ms){
  if(paused||document.hidden)return
  frame=requestAnimationFrame(tick)
  if(ms-previous<1000/24)return
  const dt=previous?Math.min(.2,(ms-previous)/1000):0
  previous=ms
  if(!offset&&document.hasFocus()&&!document.querySelector('dialog').open){
    const t=now()
    const [left,top]=camera()
    for(const l of lights){
      if(l.x<left||l.x>left+W/zoom||l.y<top||l.y>top+H/zoom)continue
      if(t-l.last>=44712){l.visits=Math.min(6,l.visits+1);if(!planting)info()}
      l.last=t
      l.care=Math.min(3600,l.care+dt)
    }
    activeTime+=dt
    if(lights.length&&activeTime-written>4){save();written=activeTime}
  }
  paint()
}
function schedule(){
  cancelAnimationFrame(frame);previous=0
  $('play').textContent=paused?'Play':'Pause'
  if(!paused&&!document.hidden)frame=requestAnimationFrame(tick)
}
function pause(value){
  if(value&&!paused)held=now()
  paused=value;schedule();paint()
}
function resize(){
  const old=zoom
  canvas.width=clamp(Math.round(canvas.clientWidth*devicePixelRatio/43),16,80)*43
  canvas.height=canvas.width*18/43
  focus(old)
}
function actions(){
  $('play').onclick=()=>pause(!paused)
  $('fit').onclick=()=>focus(1)
  $('tree').onclick=()=>focus(6,8700,22000)
  $('town').onclick=()=>focus(6,54000,8200)
  $('near').onclick=()=>focus(zoom*2)
  $('far').onclick=()=>focus(zoom/2)
  $('plant').onclick=()=>arm(!planting)
  $('future').onchange=e=>{
    offset=Number(e.target.value)
    $('plant').disabled=offset!==0
    arm(false);paint()
  }
  $('about').onclick=()=>document.querySelector('dialog').showModal()
  $('clear').onclick=()=>{
    if(!confirm('Remove all the lights you planted in this browser?'))return
    lights=[];save();arm(false);paint();document.querySelector('dialog').close()
  }
  let drag
  function where(e){
    const r=canvas.getBoundingClientRect()
    return [(e.clientX-r.left)/r.width-.5,(e.clientY-r.top)/r.height-.5]
  }
  function magnify(e,by){
    const [u,v]=where(e),z=clamp(zoom*by,1,W/canvas.width)
    focus(z,cx+u*W*(1/zoom-1/z),cy+v*H*(1/zoom-1/z))
  }
  canvas.onwheel=e=>{e.preventDefault();magnify(e,e.deltaY<0?1.5:1/1.5)}
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    canvas.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,cx,cy,moved:false}
  }
  canvas.onpointermove=e=>{
    if(!drag||!e.isPrimary)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(Math.hypot(dx,dy)>4)drag.moved=true
    if(drag.moved)focus(zoom,drag.cx-dx*W/zoom/canvas.clientWidth,drag.cy-dy*H/zoom/canvas.clientHeight)
  }
  canvas.onpointercancel=()=>{drag=null}
  canvas.onpointerup=e=>{
    if(!drag||!e.isPrimary)return
    const [u,v]=where(e)
    if(!drag.moved){
      if(planting)place(cx+u*W/zoom,cy+v*H/zoom)
      else focus(zoom===W/canvas.width?1:zoom*3,cx+u*W/zoom,cy+v*H/zoom)
    }
    drag=null
  }
  addEventListener('keydown',e=>{
    if(document.querySelector('dialog').open||e.target.tagName==='SELECT')return
    if(e.key==='Escape'){arm(false);focus(1)}
    if(e.code==='Space'&&e.target.tagName!=='BUTTON'){e.preventDefault();pause(!paused)}
    if(e.target===canvas){
      if(e.key==='Enter'&&planting)place(cx,cy)
      if(e.key.startsWith('Arrow')){
        e.preventDefault()
        focus(zoom,cx+(Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'))*W/zoom*.08,
          cy+(Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp'))*H/zoom*.08)
      }
    }
  })
  let timer
  function wake(){
    clearTimeout(timer);document.body.classList.remove('rest')
    timer=setTimeout(()=>{if(!planting&&!paused)document.body.classList.add('rest')},4000)
  }
  for(const name of ['pointermove','pointerdown','keydown'])addEventListener(name,wake)
  wake()
  reduced.onchange=()=>pause(reduced.matches)
  addEventListener('resize',resize)
  addEventListener('pagehide',()=>{if(!document.hidden)save()})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)save();schedule()})
  addEventListener('storage',e=>{if(e.key===journalName){lights=load();info();paint()}})
}
async function start(){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false})
  if(!gl)throw Error('This painting needs WebGL2.')
  const files=['common','sky','harbour','water','tree','finish']
  const [engine,wasm,sources]=await Promise.all([kernel(),fetch(root+'time.wasm').then(r=>r.arrayBuffer()),
    Promise.all(files.map(async name=>{
      const r=await fetch(root+name+'.glsl')
      if(!r.ok)throw Error(name+' layer unavailable')
      return r.text()
    }))])
  const clock=(await WebAssembly.instantiate(wasm)).instance.exports
  clock.__wasm_call_ctors()
  const program=gl.createProgram()
  function shader(type,src){
    const obj=gl.createShader(type)
    gl.shaderSource(obj,'#version 300 es\n'+src);gl.compileShader(obj)
    if(!gl.getShaderParameter(obj,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(obj))
    gl.attachShader(program,obj);gl.deleteShader(obj)
  }
  shader(gl.VERTEX_SHADER,'void main(){vec2 v=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(2.*v-1.,0.,1.);}')
  shader(gl.FRAGMENT_SHADER,sources.join('\n'))
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program);gl.disable(gl.DITHER)
  const u=Object.fromEntries(['hour','heightPx','origin','pixel','seconds','night','season','age','tide','count','lamps','visits'].map(k=>[k,gl.getUniformLocation(program,k)]))
  const image=new ImageData(16,1),addr=Uint32Array.from({length:16},(_,i)=>i)
  const ramp=addr.map(i=>{
    const f=.5+.5*Math.cos(i*TAU/16)
    return 0xff0000ff|((130+113*f)<<8)|((40+136*f)<<16)
  })
  const patch={x:0,y:0,image,buffers:[new Uint32Array(image.data.buffer),addr,addr.slice(),ramp],
    run(i){for(let j=0;j<16;j++)this.buffers[0][j]=ramp[(j+i)&15]}}
  validate([patch]);bind(engine,[patch])
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,16,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
  const uniform=new Float32Array(48),visits=new Float32Array(12)
  draw=(t,[left,top,step],list)=>{
    gl.viewport(0,0,canvas.width,canvas.height)
    gl.uniform1f(u.heightPx,canvas.height)
    gl.uniform2f(u.origin,left,top);gl.uniform1f(u.pixel,step)
    const hour=(t/86400)%1
    gl.uniform1f(u.hour,hour)
    // Keep fast gestures independent of the civil midnight boundary.
    gl.uniform1f(u.seconds,t-opened-offset+offset%86400)
    gl.uniform1f(u.night,.5+.5*Math.cos(TAU*hour))
    gl.uniform1f(u.season,(t/31557600)%1)
    gl.uniform1f(u.tide,Math.sin(t*TAU/44712)*(.76+.24*Math.cos(t*TAU/1275700)))
    let max=0
    list.forEach((l,i)=>{
      const elapsed=BigInt(Math.floor(Math.max(0,t-l.born))),care=BigInt(Math.floor(l.care))
      const size=clock.shoot(elapsed,care)/10000
      visits[i]=l.visits
      uniform.set([l.x,l.y,size,clock.bloom(elapsed,care,l.visits)/10000],4*i)
      max=Math.max(max,size)
    })
    gl.uniform1fv(u.visits,visits)
    gl.uniform1f(u.age,max);gl.uniform1i(u.count,list.length);gl.uniform4fv(u.lamps,uniform)
    patch.run(Math.floor(t*4)&15)
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,16,1,gl.RGBA,gl.UNSIGNED_BYTE,patch.image.data)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
  canvas.onwebglcontextlost=e=>{e.preventDefault();cancelAnimationFrame(frame);report('Graphics context lost. Waiting for recovery…')}
  canvas.onwebglcontextrestored=()=>location.reload()
  resize();actions();info();schedule()
  canvas.dataset.ready=engine.name
}
start().catch(e=>{report(e.message);console.error(e)})
