import {library,paint} from './media.mjs'
import {playback,decodeView,encodeView,watch} from './time.mjs'

// A surface owns the browser clock, a view and at most one scheduled paint.
// A scene has one position per clock for the life of this document.
export function projector(book,canvas,render,root=document.baseURI){
  const media=library(book,root)
  const time=watch(performance.now())
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const scenes=new Map()
  let generation=0,active,paused=motion.matches,visible=true,lost=false
  let timer=0,animation=0
  const sleeping=()=>paused||document.hidden||!visible||lost
  const now=()=>time.read(performance.now())
  function cancel(){
    clearTimeout(timer)
    cancelAnimationFrame(animation)
    timer=animation=0
  }
  const advance=()=>draw(false)
  function draw(directed=true){
    cancel()
    if(!active||lost)return
    const {work,player,session,view}=active
    const at=now()
    const frame=session.frame(at,view.waiting,view.alt)
    paint(canvas,player,frame.pixels,view.crop)
    active.drawnAt=at
    // Refresh link destinations on a gesture, a restored view or a
    // natural stop. A running animation need not rewrite the link each tick.
    render(work,frame,view,paused,directed||!Number.isFinite(frame.delay))
    if(!sleeping()&&Number.isFinite(frame.delay)){
      // Do not rasterise the same pose on every refresh of a fast screen.
      const deadline=at+frame.delay
      function wake(){
        const remaining=deadline-now()
        if(remaining>0)timer=setTimeout(wake,Math.ceil(remaining))
        else animation=requestAnimationFrame(advance)
      }
      wake()
    }
  }
  function sync(){
    time.stop(performance.now(),sleeping())
    cancel()
    if(!lost&&visible&&!document.hidden)draw()
  }
  function pause(value){
    paused=value
    sync()
  }
  document.addEventListener('visibilitychange',sync)
  window.addEventListener('pagehide',()=>{visible=false;sync()})
  window.addEventListener('pageshow',()=>{visible=true;sync()})
  motion.addEventListener('change',()=>{if(motion.matches)pause(true)})
  canvas.addEventListener('contextlost',event=>{event.preventDefault();lost=true;sync()})
  canvas.addEventListener('contextrestored',()=>{lost=false;sync()})
  sync()

  async function show(view,saved){
    const ticket=++generation
    const work=book.works.find(w=>w.id===view.work)
    let player
    try{player=await media.open(work.id)}
    catch(error){if(ticket!==generation)return false;throw error}
    if(ticket!==generation)return false
    const at=now()
    if(!scenes.has(work.id)){
      const session=playback(work,player)
      session.apply(at,{vector:work.tracks.map(()=>[0,true])})
      if(work.start)session.apply(at,work.start)
      scenes.set(work.id,session)
    }
    const session=scenes.get(work.id)
    const frozen=saved?.startsWith('p')
    const snapshot=decodeView(work,frozen?saved.slice(1):saved)
    session.apply(at,snapshot??view)
    active={work,player,session,view}
    if(snapshot)pause(frozen||motion.matches)
    else draw()
    return true
  }
  return {
    show,pause,draw,reader:id=>media.open(id),
    get active(){return active},
    get paused(){return paused},
    get loaded(){return [...scenes.keys()]},
    current(){return active.session.current(now())},
    position(){
      // Share the sample already on screen even when the next animation
      // callback is late. Do not advance to an unseen pose on a click.
      const state=active.session.current(active.drawnAt??now())
      return (paused?'p':'')+encodeView(state)
    },
    set(indices,t,play){
      active.session.set(now(),indices,t,play)
      if(play&&paused)pause(false)
      else draw()
    },
    ink(value){
      active.session.apply(now(),{ink:value})
      draw()
    }
  }
}
