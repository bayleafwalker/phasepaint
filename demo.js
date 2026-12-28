const canvas=document.querySelector('canvas')
const button=document.querySelector('button')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let state={status:'loading',tick:0,paused:reduced.matches,hidden:document.hidden,visible:false}
let timer,draw
const hud=document.querySelector('#stats')
let since,count,total,peak
function resetStats(){
  since=performance.now()
  count=total=peak=0
  hud.textContent=(canvas.dataset.engine||state.status)+' · 1720 × 720 · '+(running(state)?'sampling…':'idle')
}
hud.hidden=!new URLSearchParams(location.search).has('stats')
document.addEventListener('keydown',e=>{
  if(e.repeat || e.altKey || e.ctrlKey || e.metaKey || !['s','S','F3'].includes(e.key))return
  e.preventDefault()
  hud.hidden=!hud.hidden
  if(!hud.hidden)resetStats()
})
function renderTick(){
  if(hud.hidden)return draw(state.tick)
  const start=performance.now()
  draw(state.tick)
  const end=performance.now(),ms=end-start
  count++
  total+=ms
  peak=Math.max(peak,ms)
  if(end-since>=1000){
    hud.textContent=canvas.dataset.engine+' · 1720 × 720 · tick '+state.tick+'/383\n'+
      (1000*count/(end-since)).toFixed(1)+' draw FPS · target 12 · mean '+(total/count).toFixed(2)+' ms · peak '+peak.toFixed(2)+' ms'
    since=end
    count=total=peak=0
  }
}
function update(event,value) {
  state=transition(state,event,value)
  clearInterval(timer)
  if(!hud.hidden)resetStats()
  button.ariaLabel=state.paused?'Play animation':'Pause animation'
  if(running(state))timer=setInterval(()=>{
    state=transition(state,'tick')
    try {renderTick()} catch(error){fail(error)}
  },1000/12)
}
function fail(error) {
  update('fault')
  console.error(error)
  button.replaceWith('Unable to render the painting. Serve this directory over HTTP and reload.')
}
button.onclick=()=>update('pause',!state.paused)
document.addEventListener('visibilitychange',()=>update('hide',document.hidden))
new IntersectionObserver(([entry])=>update('view',entry.isIntersecting)).observe(canvas)
reduced.onchange=()=>update('pause',reduced.matches)
async function load() {
  const artwork=scenes[0]
  update('request',artwork)
  const plate=new Image()
  plate.src=artwork.id+'.png'
  const [engine]=await Promise.all([kernel(new URLSearchParams(location.search).get('engine')),plate.decode()])
  if(plate.naturalWidth!==canvas.width || plate.naturalHeight!==canvas.height)throw Error('Incorrect plate dimensions')
  const ctx=canvas.getContext('2d',{alpha:false})
  ctx.drawImage(plate,0,0)
  draw=compile(ctx,artwork.id,engine)
  draw(0)
  canvas.dataset.engine=engine.name
  update('ready',artwork)
}
load().catch(fail)
