const canvas=document.querySelector('canvas')
const button=document.querySelector('button')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let state={status:'loading',tick:0,paused:reduced.matches,hidden:document.hidden,visible:false}
let timer,draw
function update(event,value) {
  state=transition(state,event,value)
  clearInterval(timer)
  button.ariaLabel=state.paused?'Play animation':'Pause animation'
  if(running(state))timer=setInterval(()=>{
    state=transition(state,'tick')
    try {draw(state.tick)} catch(error){fail(error)}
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
