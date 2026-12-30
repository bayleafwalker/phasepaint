import {load} from './host.mjs'

export class PhasePaint extends HTMLElement {
  static observedAttributes=['src','poster','autoplay','detail-src','workers','render-width','quality']
  #session
  #visible=false
  #observer=new IntersectionObserver(([entry])=>{
    this.#visible=entry.isIntersecting
    if(this.#visible&&!this.#session)this.#start()
    this.#session?.sync?.()
  })
  connectedCallback(){this.#observer.observe(this)}
  disconnectedCallback(){this.#observer.disconnect();this.#visible=false;this.#stop()}
  attributeChangedCallback(){this.#stop();if(this.#visible)this.#start()}
  #stop(){
    this.#session?.abort()
    this.#session=null
    this.replaceChildren()
  }
  async #start(){
    const src=this.getAttribute('src')
    if(!src)return
    const session=this.#session=new AbortController()
    const {signal}=session
    const poster=document.createElement('img'),canvas=document.createElement('canvas')
    if(this.hasAttribute('poster')){
      poster.src=this.getAttribute('poster')
      poster.alt=this.getAttribute('aria-label')||'Painting'
      this.replaceChildren(poster)
    }else this.replaceChildren()
    const motion=matchMedia('(prefers-reduced-motion: reduce)')
    const button=document.createElement('button')
    let scene,renderer,timer,frame,stamp=null,ms=0,last=null,lost=false
    let playing=this.hasAttribute('autoplay')&&!motion.matches
    function cancel(){clearTimeout(timer);cancelAnimationFrame(frame)}
    signal.addEventListener('abort',()=>{cancel();renderer?.close();scene?.close()},{once:true})
    const fail=error=>{
      if(signal.aborted)return
      session.abort()
      const message=document.createElement('span')
      message.textContent=error.message
      this.replaceChildren(...(poster.src?[poster]:[]),message)
      this.dispatchEvent(new CustomEvent('error',{detail:error}))
    }
    try{
      const setting=this.getAttribute('workers')
      const workers=setting==='auto'?setting:Number(setting)
      if(workers!=='auto'&&(!Number.isInteger(workers)||workers<0||workers>4))throw RangeError('Expected auto or 0–4 workers')
      scene=await load(src,{signal,workers,onFallback:error=>{
        this.dispatchEvent(new CustomEvent('workerfallback',{detail:error}))
      }})
      if(signal.aborted){scene.close();return}
      const {width,height,title,hz,profile,renderer:id}=scene.info
      const cap=Number(this.getAttribute('render-width')??(workers?3440:1720))
      if(!Number.isInteger(cap)||cap<1||cap>3440)throw RangeError('Expected render-width from 1 to 3440')
      const scale=profile==='spatial'?Math.min(1,Math.max(1,this.clientWidth||innerWidth)*devicePixelRatio/width,(id==='panorama'?cap:3440)/width,1440/height):1
      canvas.width=Math.max(1,Math.round(width*scale))
      canvas.height=Math.max(1,Math.round(height*scale))
      canvas.ariaLabel=title||this.getAttribute('aria-label')||'Painting'
      if(id==='field')playing=false
      let grid
      if(id==='panorama'&&this.getAttribute('quality')==='auto'){
        const {outputGrid}=await import('./panorama/quality.mjs')
        if(signal.aborted)return
        grid=outputGrid(canvas.width,canvas.height,hz)
        canvas.style.aspectRatio=canvas.width+'/'+canvas.height
      }
      renderer=await scene.createRenderer({canvas,resize:!!grid})
      if(signal.aborted){renderer.close();return}
      // Drawing may sleep for the whole edition. Settle the elapsed
      // visible time before any transition that changes its clock.
      const settle=running=>{
        const now=performance.now()
        if(stamp!==null)ms+=now-stamp
        stamp=running?now:null
      }
      // Undefined means unqueried. Null holds until the renderer changes.
      let pending=false,next
      const render=async()=>{
        if(pending||lost||signal.aborted||document.hidden||!this.#visible)return
        try{
          settle(playing)
          const sample=BigInt(Math.floor(ms*hz/1000))
          if(sample!==last&&(next===undefined||(next!==null&&sample>=next))){
            const measure=this.hasAttribute('stats')
            const start=measure||grid?performance.now():0
            const selected=ms
            const result=renderer.draw(grid?{sample,...grid.dimensions}:{sample})
            if(result?.then){
              pending=true
              try{await result}finally{pending=false}
              if(lost||signal.aborted||document.hidden||!this.#visible)return
              cancel()
            }
            last=sample
            next=undefined
            const submitMs=measure||grid?performance.now()-start:0
            if(grid&&playing)grid.observe(selected-Number(sample)*1000/hz+submitMs,submitMs)
            if(measure){
              this.dispatchEvent(new CustomEvent('framesubmit',{detail:{
                ...(workers==='auto'?{workers:renderer.workers??0}:{}),
                sample,hz,selectedMs:selected,submitMs,width:canvas.width,height:canvas.height
              }}))
              if(signal.aborted)return
            }
          }
          if(!playing)return
          if(next===undefined)next=renderer.nextChange({sample},false)
          if(next!==null){
            // Spend only the time left after drawing and finding the wake.
            // Leave room for the browser to deliver the animation callback.
            settle(playing)
            const lead=12
            const delay=Math.min(2147483647,Number(next)*1000/hz-ms-lead)
            if(delay<lead)frame=requestAnimationFrame(render)
            else timer=setTimeout(()=>{frame=requestAnimationFrame(render)},delay)
          }
        }catch(error){fail(error)}
      }
      const sync=session.sync=()=>{
        cancel()
        settle(playing&&!lost&&!document.hidden&&this.#visible&&!signal.aborted)
        button.textContent=playing?'Pause':'Play'
        if(!lost&&!document.hidden&&this.#visible&&!signal.aborted)frame=requestAnimationFrame(render)
      }
      button.onclick=()=>{playing=!playing;sync()}
      document.addEventListener('visibilitychange',sync,{signal})
      motion.addEventListener('change',()=>{if(motion.matches){playing=false;sync()}},{signal})
      canvas.addEventListener('webglcontextlost',event=>{
        event.preventDefault()
        cancel()
        settle(false)
        lost=true
        button.disabled=true
        button.textContent='Restoring graphics…'
      },{signal})
      canvas.addEventListener('webglcontextrestored',async()=>{
        try{
          // Resources on the old context are invalid. Recreate from resident bytes.
          const replacement=await scene.createRenderer({canvas})
          if(signal.aborted){replacement.close();return}
          renderer=replacement
          lost=false
          last=null
          next=undefined
          button.disabled=false
          sync()
        }catch(error){fail(error)}
      },{signal})
      this.replaceChildren(canvas,button)
      const detail=this.getAttribute('detail-src')
      if(detail&&profile==='layers'){
        const more=document.createElement('button')
        more.textContent='Load detail'
        this.append(more)
        more.onclick=async()=>{
          more.disabled=true
          let edition,candidate
          try{
            edition=await load(detail,{signal})
            const info=edition.info
            if(info.profile!==profile||info.width!==width||info.height!==height||info.hz!==hz||
              info.clocks.join(',')!==scene.info.clocks.join(','))throw Error('Incompatible edition')
            candidate=await edition.createRenderer({canvas})
            if(signal.aborted)return
            // The layer renderer fills a private buffer before presentation. Failure must keep the original usable.
            if(document.hidden||!this.#visible)throw Error('Painting hidden during upgrade')
            settle(playing)
            const request={sample:BigInt(Math.floor(ms*hz/1000))}
            candidate.draw(request)
            renderer.close();scene.close()
            scene=edition;renderer=candidate
            edition=candidate=null
            last=request.sample
            next=undefined
            more.remove()
            sync()
          }catch(error){
            if(!signal.aborted){
              more.disabled=false
              more.textContent='Retry detail'
              this.dispatchEvent(new CustomEvent('detailerror',{detail:error}))
            }
          }finally{candidate?.close();edition?.close()}
        }
      }
      sync()
    }catch(error){fail(error)}
  }
}
customElements.define('phase-paint',PhasePaint)
