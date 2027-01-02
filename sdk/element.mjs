import {load,get} from './host.mjs'

const max=(1n<<64n)-1n

// A cancelled decoder occupies its slot until it has actually unwound.
// A queued cancellation never instantiates the module.
function slots(){
  const waiting=new Set()
  let active=0,upgrading=false
  function pump(){
    while(active<2){
      // Look ahead two places within a run of restores. No request
      // can be passed more than twice, even if visibility keeps changing.
      let job
      const candidates=[]
      for(const next of waiting){
        if(!next.visibility&&job)break
        if(upgrading&&next.detail)continue
        if(!job||next.visibility()>job.visibility())job=next
        candidates.push(next)
        if(!next.visibility||next.passed===2||candidates.length===3)break
      }
      if(!job)return
      for(const earlier of candidates){
        if(earlier===job)break
        earlier.passed++
      }
      waiting.delete(job)
      if(job.detail)upgrading=true
      active++
      job.start()
    }
  }
  return (signal,detail=false,visibility)=>new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const cancel=()=>{
      if(waiting.delete(job))reject(signal.reason)
    }
    const job={detail,visibility,passed:0,start(){
      signal.removeEventListener('abort',cancel)
      resolve(()=>{
        active--
        if(detail)upgrading=false
        pump()
      })
    }}
    signal.addEventListener('abort',cancel,{once:true})
    waiting.add(job)
    pump()
  })
}
const decoderSlot=slots(),transferSlot=slots()
function enqueue(signal,decode,visibility){
  // Let the caller publish resident/cancelled before starting the next restore.
  return new Promise((resolve,reject)=>{
    decoderSlot(signal,false,visibility).then(release=>{
      Promise.resolve().then(()=>{signal.throwIfAborted();return decode()})
        .then(resolve,reject).finally(release)
    },reject)
  })
}

// Charge private CPU arenas and two output planes. A waiting scene has
// already been validated and can release its decoder slot immediately.
const residents=new WeakMap(),openings=new WeakMap(),sources=new WeakMap()
function budgetFor(root,galleries=residents){
  const opening=galleries===openings
  if(galleries.has(root))return galleries.get(root)
  const source=galleries===sources
  const label=source?'source':opening?'opening':'gallery'
  const limit=Number(source?root.dataset.phaseSources:opening?root.dataset.phaseOpening:root.dataset.phaseBudget)
  if(!Number.isSafeInteger(limit)||limit<1)throw RangeError('Invalid gallery byte limit')
  let used=0
  const queue=new Set(),standby=new Map()
  let pending=false
  // Only release hidden views if doing so can satisfy the head request.
  // A failed suspension never returns credit. A release can synchronously
  // cancel a request, so check the queue again after each callback.
  function reclaim(bytes,head){
    if(bytes<=limit-used||!standby.size)return
    let available=limit-used
    for(const n of standby.values())available+=n
    if(bytes>available)return
    while(bytes>limit-used&&standby.size&&queue.values().next().value===head){
      const park=standby.keys().next().value
      standby.delete(park)
      park()
    }
  }
  function pressure(){
    if(pending||!standby.size||!queue.size)return
    pending=true
    // Let visibility callbacks withdraw returning views before eviction.
    setTimeout(()=>{
      pending=false
      const head=queue.values().next().value
      if(head)reclaim(head.bytes,head)
    },0)
  }
  function pump(){
    for(const job of queue){
      if(job.bytes>limit-used){pressure();break}
      queue.delete(job)
      job.signal.removeEventListener('abort',job.cancel)
      used+=job.bytes
      job.resolve()
    }
  }
  const budget=bytes=>{
    if(!Number.isSafeInteger(bytes)||bytes<1||bytes>limit)
      throw Object.assign(RangeError('View requires '+bytes+' '+label+' bytes'),{code:'PP_WORK_LIMIT'})
    // Cold opens already own a validated decoder. Avoid discarding and
    // rebuilding it when an older hidden canvas can make room immediately.
    if(!queue.size)reclaim(bytes)
    let idle
    let held=!queue.size&&bytes<=limit-used
    if(source&&!held)throw Object.assign(RangeError('Insufficient retained source bytes'),{code:'PP_WORK_LIMIT'})
    if(held)used+=bytes
    return {
      get held(){return held},
      standby(park){
        if(!held||idle)return
        idle=park
        standby.set(park,bytes)
        pressure()
      },
      active(){standby.delete(idle);idle=undefined},
      acquire(signal){
        return new Promise((resolve,reject)=>{
          signal.throwIfAborted()
          const job={bytes,signal,resolve(){held=true;resolve()},cancel(){
            queue.delete(job)
            reject(signal.reason)
            pump()
          }}
          signal.addEventListener('abort',job.cancel,{once:true})
          queue.add(job)
          pump()
        })
      },
      release(){if(held){this.active();held=false;used-=bytes;pump()}}
    }
  }
  galleries.set(root,budget)
  return budget
}

const layerCosts=['maxSpans','maxSourceWrites','maxWakeEdges','maxWakeSpans']
function readLimits(raw,keys){
  const values=JSON.parse(raw)
  if(!values||typeof values!=='object'||Array.isArray(values))throw RangeError('Expected a playback budget object')
  for(const [key,n] of Object.entries(values)){
    if(!keys.includes(key)||!Number.isSafeInteger(n)||n<0||
       (key==='maxPixels'&&(n===0||n>3440*1440)))throw RangeError('Invalid playback budget '+key)
  }
  return values
}

const collections=new WeakMap()
function closeCollection(){collections.delete(this)}
export async function prepareCollection(entries,{signal,maxBytes=64*1024*1024,expectedId,limits={}}={}){
  signal?.throwIfAborted()
  if(!Array.isArray(entries)||!entries.length||entries.length>128)throw RangeError('Expected 1–128 scenes')
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1)throw RangeError('Invalid collection budget')
  const keys=new Set()
  let left=maxBytes
  const snapshot=(value,cap)=>{
    if(typeof value==='string'&&value.length)return new URL(value,document.baseURI).href
    if(!(value instanceof Uint8Array)||!value.length||value.length>cap)throw RangeError('Invalid asset')
    left-=value.length
    if(left<0)throw RangeError('Collection budget exceeded')
    return new Uint8Array(value)
  }
  const list=Array.from(entries,({key,src,view=null})=>{
    if(typeof key!=='string'||!key.length||key.length>128||keys.has(key))throw RangeError('Invalid collection key')
    keys.add(key)
    return {key,src:snapshot(src,36*1024*1024),view:view===null?null:snapshot(view,3632)}
  })
  const options={signal,maxBytes,expectedId,limits:{...limits}}
  const {prepare}=await import('./collection.mjs')
  const state=await prepare(list,options)
  const book=Object.freeze({id:state.id,bytes:state.bytes,keys:Object.freeze([...keys]),close:closeCollection})
  collections.set(book,state)
  return book
}

// Region routing is opt-in. Ordinary mixed collections never infer that
// two entries are the same world from their dimensions or titles.
export async function prepareRegionCollection(reader,views,options={}){
  options.signal?.throwIfAborted()
  if(!Array.isArray(views)||!views.length||views.length>128)throw RangeError('Expected 1–128 views')
  const snapshot=structuredClone(views)
  const policy={...options,limits:{...options.limits}}
  const {prepareRegional}=await import('./collection.mjs')
  const state=await prepareRegional(reader,snapshot,policy)
  const book=Object.freeze({id:state.id,bytes:state.bytes,keys:Object.freeze([...state.records.keys()]),
    cuts:state.cuts,close:closeCollection,archive:archiveCollection,resolve:resolveRegion})
  collections.set(book,state)
  return book
}

function archiveCollection(){
  const state=collections.get(this)
  if(!state)throw Error('Closed collection')
  return state.archive()
}

async function resolveRegion(request,{signal,limits}={}){
  const state=collections.get(this)
  if(!state)throw Error('Closed collection')
  const q=structuredClone(request)
  const index=state.choose(q.viewport)
  const cut=await state.region(q,limits,{signal,portable:true,extent:state.cuts[index]?.coverage})
  return {...cut,key:this.keys[index]??null}
}

export class PhasePaint extends HTMLElement {
  static observedAttributes=['src','view-src','suspend-after','portable','bounded-playback','playback-limits','detail-work','poster','autoplay','detail-src','detail-patch','detail-pin','detail-base','detail-full','detail-worker','workers','render-width','quality','updates']
  #session
  #candidate
  #runtimes=new Map()
  async selectCovered(book,request,{signal}={}){
    const state=collections.get(book)
    if(!state?.covering)throw Error('Expected an open region collection')
    signal?.throwIfAborted()
    const q=structuredClone(request)
    const active=this.#session?.member
    const current=active?.book===book?active.index:null
    const index=state.choose(q?.viewport,current)
    if(index!==undefined&&index===current&&!signal&&this.getAttribute('updates')!=='auto'){
      this.#candidate?.abort()
      await this.setView(q)
    }else{
      await this.#select(null,{signal,member:{book,index}},true,
        {book:state,request:q,extent:book.cuts[index]?.coverage})
    }
    return book.keys[index]??null
  }
  async selectFrom(book,key,{signal}={}){
    const state=collections.get(book)
    if(!state)throw Error('Unknown or closed collection')
    const entry=state.records.get(key)
    if(!entry)throw RangeError('Unknown collection key')
    signal?.throwIfAborted()
    if(state.covering)return this.#select(null,{signal,member:{book,index:entry.index}},true,
      {book:state,request:entry.request})
    for(const [name,data] of state.runtimes)this.#runtimes.set(name,data)
    return this.#select(entry.data,{view:entry.camera,signal},true)
  }
  async selectScene(src,options){
    this.#ready()
    return this.#select(src,options,false)
  }
  async selectRegion(book,request,{signal}={}){
    if(typeof book?.region!=='function')throw TypeError('Expected a panorama region reader')
    return this.#select(null,{signal},true,{book,request:structuredClone(request)})
  }
  async #select(src,{view=null,signal,member}={},prepared,regional){
    if(this.#session)this.#ready()
    signal?.throwIfAborted()
    if(document.hidden||!this.#visible)throw new DOMException('Painting hidden','AbortError')
    if(this.hasAttribute('detail-src')||this.hasAttribute('detail-patch'))
      throw Error('Selection requires single editions')
    const snapshot=(value,max)=>{
      if(typeof value==='string'&&value.length)return value
      if(value instanceof Uint8Array&&value.length&&value.length<=max)return new Uint8Array(value)
      throw RangeError('Expected a URL or bounded media bytes')
    }
    const policy=this.getAttribute('playback-limits')
    const limit=policy===null?36*1024*1024:JSON.parse(policy).maxBytes??36*1024*1024
    const input=regional??snapshot(src,Math.min(limit,36*1024*1024))
    const record=view===null?null:snapshot(view,3632)
    this.#candidate?.abort()
    const session=this.#candidate=new AbortController()
    session.member=member
    session.prepared=prepared
    session.regional=!!regional
    const cancel=()=>session.abort(signal?.reason)
    const hide=()=>{if(document.hidden)session.abort()}
    signal?.addEventListener('abort',cancel,{once:true})
    document.addEventListener('visibilitychange',hide)
    try{
      return await new Promise((resolve,reject)=>{
        const failed=()=>reject(session.signal.reason)
        session.signal.addEventListener('abort',failed,{once:true})
        session.commit=(canvas,button,sample)=>{
          const previous=this.#session
          this.#candidate=null
          this.#session=session
          session.commit=null
          session.signal.removeEventListener('abort',failed)
          signal?.removeEventListener('abort',cancel)
          document.removeEventListener('visibilitychange',hide)
          this.replaceChildren(canvas,button)
          previous?.abort()
          resolve(sample)
        }
        this.#start(session,input,record).catch(error=>session.abort(error))
      })
    }finally{
      signal?.removeEventListener('abort',cancel)
      document.removeEventListener('visibilitychange',hide)
      if(this.#candidate===session)this.#candidate=null
    }
  }
  #ready(){
    if(!this.#session?.save||this.#session.signal.aborted)throw Error('No portable frame available')
    return this.#session
  }
  play(){this.#ready().play(true)}
  pause(){this.#ready().play(false)}
  async seek(sample){
    if(Number.isSafeInteger(sample))sample=BigInt(sample)
    if(typeof sample!=='bigint'||sample<0n||sample>max)throw RangeError('Expected unsigned 64-bit sample')
    return this.#ready().seek(sample)
  }
  preflightView(request,limits){return this.#ready().preflight(request,limits)}
  preflightPlayback(request,limits){return this.#ready().preflight(request,limits,true)}
  fitPlayback(request,limits){return this.#ready().fit(request,limits)}
  inspectView(){return this.#ready().inspect()}
  trimScratch(maxExtraBytes){
    if(!Number.isSafeInteger(maxExtraBytes)||maxExtraBytes<0)throw RangeError('Invalid trim budget')
    return this.#ready().trim(maxExtraBytes)
  }
  async setPhases(changes){return this.#ready().phases(changes)}
  async restoreView(bytes){return this.#ready().restore(bytes)}
  async setView(request){return this.#ready().set(request)}
  saveView(){
    return this.#ready().save()
  }
  #visible=false
  #ratio=0
  #observer=new IntersectionObserver(entries=>{
    const entry=entries.at(-1)
    this.#ratio=entry.intersectionRatio
    if(this.#visible===entry.isIntersecting)return
    this.#visible=entry.isIntersecting
    if(!this.#visible)this.#candidate?.abort()
    if(this.#visible&&!this.#session)this.#start()
    this.#session?.sync?.()
  },{threshold:[0,.25,.5,.75,1]})
  #reenter=()=>{
    if(!document.hidden&&this.#visible&&!this.#session)this.#start()
  }
  connectedCallback(){this.#observer.observe(this)}
  disconnectedCallback(){this.#observer.disconnect();this.#visible=false;this.#stop()}
  attributeChangedCallback(){this.#stop();if(this.#visible)this.#start()}
  #stop(){
    this.#candidate?.abort()
    this.#candidate=null
    this.#runtimes.clear()
    document.removeEventListener('visibilitychange',this.#reenter)
    this.#session?.abort()
    this.#session=null
    this.replaceChildren()
  }
  async #start(candidate,src=this.getAttribute('src'),view){
    if(!src)return
    const session=candidate??(this.#session=new AbortController())
    const {signal}=session
    const poster=document.createElement('img'),canvas=document.createElement('canvas')
    if(!candidate&&this.hasAttribute('poster')){
      poster.src=this.getAttribute('poster')
      poster.alt=this.getAttribute('aria-label')||'Painting'
      this.replaceChildren(poster)
    }else if(!candidate)this.replaceChildren()
    const fail=error=>{
      if(signal.aborted)return
      if(session.commit){session.abort(error);return}
      session.abort()
      this.#candidate?.abort()
      const message=document.createElement('span')
      message.textContent=error.message
      this.replaceChildren(...(poster.src?[poster]:[]),message)
      this.dispatchEvent(new CustomEvent('error',{detail:error}))
    }
    try{
      const policy=this.getAttribute('playback-limits')
      const limits=policy===null?{}:readLimits(policy,[...layerCosts,'maxLinearBytes','maxBytes','maxDecodedBytes','maxPixels','maxGridPixels','maxGridStrips','maxEdges'])
      const bounded=policy!==null||this.hasAttribute('bounded-playback')
      const delay=this.getAttribute('suspend-after')
      if(delay!==null&&(!/^\d+$/.test(delay)||Number(delay)>2147483647))
        throw RangeError('Expected suspend-after in milliseconds')
      const privateRenderer=delay!==null
      const portable=this.getAttribute('quality')==='responsive'||!!candidate||privateRenderer||bounded||this.hasAttribute('portable')||this.hasAttribute('view-src')
      const group=privateRenderer&&this.closest('[data-phase-opening]')
      const workspace=limits.maxLinearBytes
      if(workspace!==undefined&&(!privateRenderer||workspace<17*65536||workspace>2**32||this.hasAttribute('detail-src')))
        throw RangeError('Expected private single-edition decoder budget')
      const claim=()=>group?budgetFor(group,openings)(wire+decoded+(workspace??0)):null
      const open=()=>{
        const loading=this.#open(src,session,canvas,fail,{policy,limits,bounded,delay,privateRenderer,portable,claim,view})
        src=view=null
        return loading
      }
      const wire=limits.maxBytes??36*1048576,decoded=limits.maxDecodedBytes??35*1048576
      if(wire<1||wire>36*1048576||decoded<1||decoded>35*1048576)
        throw RangeError('Invalid media byte limits')
      if(!privateRenderer)return await open()
      // Acquire the same slot as a resume before fetching even the camera.
      // Once sync is installed, visibility follows the resident grace period.
      const leave=session.sync=()=>{
        if(this.#visible&&!document.hidden)return
        session.abort()
        if(candidate)return
        this.#session=null
        if(document.hidden)document.addEventListener('visibilitychange',this.#reenter)
      }
      document.removeEventListener('visibilitychange',this.#reenter)
      document.addEventListener('visibilitychange',leave,{signal})
      leave()
      let opening
      try{
        opening=claim()
        if(opening&&!opening.held)await opening.acquire(signal)
        await enqueue(signal,open)
      }finally{
        opening?.release()
        document.removeEventListener('visibilitychange',leave)
      }
    }catch(error){fail(error)}
  }
  async #open(src,session,canvas,fail,{policy,limits,bounded,delay,privateRenderer,portable,claim,view}){
    const {signal}=session
    const motion=matchMedia('(prefers-reduced-motion: reduce)')
    const button=document.createElement('button')
    let source,lease,scene,renderer,timer,frame,stamp=null,ms=0,last=null,lost=false
    let playing=!session.commit&&this.hasAttribute('autoplay')&&!motion.matches
    function cancel(){clearTimeout(timer);cancelAnimationFrame(frame)}
    signal.addEventListener('abort',()=>{cancel();renderer?.close();scene?.close();lease?.release();source?.release()},{once:true})
    try{
      if(session.regional){
        const cut=await src.book.region(src.request,limits,{signal,portable:true,extent:src.extent})
        signal.throwIfAborted()
        src=cut.media
        view=cut.record
      }
      const camera=session.commit?view:this.getAttribute('view-src')
      const record=typeof camera==='string'?await get(camera,signal,3632):camera
      const updates=this.getAttribute('updates')??'full'
      if(!['auto','full'].includes(updates))throw RangeError('Expected auto or full updates')
      const patches=updates==='auto'?(record||limits.maxPixels!==undefined?'auto':true):false
      if(patches&&record)limits.maxPixels=Math.min(limits.maxPixels??Infinity,
        (await import('./request.mjs')).outputLimit(record))
      const setting=this.getAttribute('workers')
      const workers=session.prepared?0:setting==='auto'?setting:Number(setting)
      if(workers!=='auto'&&(!Number.isInteger(workers)||workers<0||workers>4))throw RangeError('Expected auto or 0–4 workers')
      const reuseWorker=this.getAttribute('detail-worker')==='reuse'
      const patchURL=this.getAttribute('detail-patch')
      const patch=patchURL&&{url:patchURL,worker:this.hasAttribute('detail-worker'),
        pin:this.getAttribute('detail-pin'),basePin:this.getAttribute('detail-base'),fullPin:this.getAttribute('detail-full')}
      const pool=privateRenderer&&this.closest('[data-phase-sources]')
      if(pool&&(patch||this.hasAttribute('detail-src')))throw Error('Source budget requires a single CPU edition')
      const reserveSource=pool?bytes=>{source=budgetFor(pool,sources)(bytes)}:undefined
      scene=await load(src,{signal,portable,privateRenderer,patch,patches,limits,workers,reuseWorker,reserveSource,prepared:session.prepared,runtimes:this.#runtimes,onFallback:error=>{
        this.dispatchEvent(new CustomEvent('workerfallback',{detail:error}))
      }})
      if(signal.aborted){scene.close();return}
      if(pool&&!scene.info.retainedSourceBytes)throw Error('Source budget requires a single CPU edition')
      const {width,height,title,hz,profile,renderer:id,coverage}=scene.info
      let retained=patches&&(profile==='layers'||(portable&&profile==='indexed'&&patches==='auto'))
      let saved=record?scene.restore(record):null
      let origin=saved?.sample??0n
      const position=(elapsed=ms)=>{
        const t=origin+BigInt(Math.floor(elapsed*hz/1000))
        return t>max?max:t
      }
      const cap=Number(this.getAttribute('render-width')??(workers||width>1720?3440:1720))
      if(!Number.isInteger(cap)||cap<1||cap>3440)throw RangeError('Expected render-width from 1 to 3440')
      const {width:vw,height:vh}=coverage??scene.info
      // A recorded camera owns its output grid, even in a responsive card.
      const quality=this.getAttribute('quality')
      const fit=portable&&(quality==='auto'||quality==='responsive')&&
        (profile==='layers'||profile==='indexed')
      const displayWidth=()=>Math.max(1,this.clientWidth||innerWidth)*devicePixelRatio
      let measured=displayWidth(),resizePending=false,observer,retry,attempt=0
      function resetRetry(){
        clearTimeout(retry)
        attempt=0
      }
      signal.addEventListener('abort',resetRetry,{once:true})
      // A large canvas that the host or browser cannot hold is shown fitted.
      const oversized=(scene.info.format==='LFB2'||scene.info.format==='LFD2')&&
        (vw>8192||vh>8192||vw*vh>(limits.maxPixels??3440*1440))
      const scale=profile==='spatial'||fit||oversized?Math.min(1,
        measured/vw,
        (fit||id==='panorama'?cap:3440)/vw,1440/vh):1
      let outputWidth=saved?.outputWidth??Math.max(1,Math.round(vw*scale))
      let outputHeight=saved?.outputHeight??Math.max(1,Math.round(vh*scale))
      if(!saved&&coverage){
        const request={viewport:coverage,outputWidth,outputHeight}
        saved=policy===null?request:scene.fitPlayback(request).request
        outputWidth=saved.outputWidth
        outputHeight=saved.outputHeight
      }
      canvas.ariaLabel=title||this.getAttribute('aria-label')||'Painting'
      if(id==='field')playing=false
      const admit=bounded?request=>scene.preflightPlayback(request):null
      if(bounded&&!scene.preflightPlayback)throw Error('No portable work bounds for this renderer')
      if(policy!==null&&!saved){
        const {request}=scene.fitPlayback({outputWidth,outputHeight})
        outputWidth=request.outputWidth
        outputHeight=request.outputHeight
      }
      if(outputWidth*outputHeight>limits.maxPixels)
        throw Object.assign(RangeError('View exceeds the resident pixel budget'),{code:'PP_WORK_LIMIT'})
      const root=privateRenderer&&this.closest('[data-phase-budget]')
      if(root){
        if(!scene.info.memory||this.hasAttribute('detail-src'))
          throw Error('Gallery budget requires a single CPU edition')
        limits.maxPixels??=outputWidth*outputHeight
        lease=budgetFor(root)(scene.info.memory.maxLinearBytes+8*limits.maxPixels)
        if(signal.aborted){lease.release();return}
        if(session.commit&&!lease.held)
          throw Object.assign(RangeError('Insufficient space for scene handoff'),{code:'PP_WORK_LIMIT'})
      }
      let surface
      function dropSurface(w=canvas.width,h=canvas.height){
        surface=[w,h,canvas.style.aspectRatio]
        canvas.style.aspectRatio=w+'/'+h
        canvas.width=canvas.height=0
      }
      if(lease&&!lease.held)dropSurface(outputWidth,outputHeight)
      else{
        canvas.width=outputWidth
        canvas.height=outputHeight
      }
      let grid
      if(!saved&&id==='panorama'&&this.getAttribute('quality')==='auto'){
        const {outputGrid}=await import('./panorama/quality.mjs')
        if(signal.aborted)return
        grid=outputGrid(canvas.width,canvas.height,hz,admit?size=>{
          try{admit(size);return true}
          catch(error){
            if(error.code==='PP_WORK_LIMIT')return false
            throw error
          }
        }:undefined)
        canvas.style.aspectRatio=canvas.width+'/'+canvas.height
      }
      if(admit&&!grid)admit(saved??{outputWidth,outputHeight})
      renderer=await scene.createRenderer({canvas,resize:portable||!!grid,indexedCanvasOnly:portable})
      if(patches&&id==='panorama'&&renderer.updatePanorama)retained=true
      if(signal.aborted){renderer.close();return}
      if(lease&&!lease.held)renderer.suspend()
      // Drawing may sleep for the whole edition. Settle the elapsed
      // visible time before any transition that changes its clock.
      const settle=running=>{
        const now=performance.now()
        if(stamp!==null)ms+=now-stamp
        stamp=running?now:null
        return now
      }
      // Undefined means unqueried. Null holds until the renderer changes.
      let pending=false,next,presented,jump
      signal.addEventListener('abort',()=>jump?.reject(signal.reason),{once:true})
      // A saved camera can make distributed motion as expensive to
      // present as a full draw. Periodically seed fresh patch history
      // so a quiet interval returns to incremental presentation.
      // Pose boxes are a cost hint only. They never suppress a draw.
      // damage() describes default clocks, so retain the short retry
      // interval for saved holds and for fragmented local changes.
      let defaultClocks=saved&&!Object.keys(saved.phases??{}).length
      let fullUploads=0,direct=0,wide=false,updateMode
      function widespread(view,q){
        if(profile!=='layers'||!defaultClocks||!presented)return false
        const box=view.damage(presented.sample,q.sample)
        if(!box)return false
        const v=q.viewport
        const w=Math.min(v.x+v.width,box.x+box.width)-Math.max(v.x,box.x)
        const h=Math.min(v.y+v.height,box.y+box.height)-Math.max(v.y,box.y)
        return w>0&&h>0&&w*h*2>=v.width*v.height
      }
      const submit=(view,q)=>{
        if(retained&&id==='panorama'){
          const result=view.updatePanorama(q)
          updateMode=result.pixelsDrawn===canvas.width*canvas.height?'draw':'patch'
          return result
        }
        if(retained&&profile==='indexed'){
          const result=view.updateIndexed(q)
          updateMode=result.blocks?'patch':'draw'
          return result
        }
        if(view!==renderer){direct=0;fullUploads=0}
        if(direct&&wide&&!widespread(view,q))direct=0
        if(!retained||direct||patches===true&&(q.viewport||canvas.width!==width||canvas.height!==height)){
          if(direct)direct--
          updateMode='draw'
          return view.draw(q)
        }
        updateMode='patch'
        const result=view.patch(q)
        if(saved){
          fullUploads=result.fullUpload?fullUploads+1:0
          if(fullUploads===3){
            wide=widespread(view,q)
            direct=wide?120:24
            fullUploads=0
          }
        }
        return result
      }
      let holds=saved?.phases
      const requestAt=sample=>{
        const q=saved?{...saved,sample}:grid?{sample,...grid.dimensions}:{sample}
        if(holds)q.phases=holds
        return q
      }
      const remember=request=>{
        presented=request
        if(!portable)return
        const current={...request,outputWidth:canvas.width,outputHeight:canvas.height}
        session.save=()=>{
          // During a visual hold, time and event membership still advance.
          // Never export a future frame while its draw is in flight.
          const t=position(ms+(stamp===null?0:performance.now()-stamp))
          return scene.save(next===null||next!==undefined&&t<next?{...current,sample:t}:current)
        }
      }
      let starting=!!saved||!!session.commit
      const render=async(frameTime)=>{
        if(pending||renderer.suspended||lost||signal.aborted||document.hidden||!this.#visible)return
        try{
          // Select at the browser frame timestamp. Callback arrival includes
          // unrelated work on the page. Wake timers still use actual time.
          const previous=stamp
          const now=settle(playing)
          const lag=previous!==null&&frameTime>=previous&&frameTime<=now?now-frameTime:0
          let selected=ms-lag
          if(starting){
            // Preserve the saved sample after any startup wait. Keep up to
            // half a sample of visible time to avoid anchoring on a boundary.
            selected=Math.min(selected,500/hz)
            ms=selected+lag
            starting=false
          }
          const target=jump
          if(target?.sample!==undefined)selected=0
          const sample=target?.sample??position(selected)
          // Coalesce layout changes into the next visible draw. A seek or
          // phase edit can share that draw without restarting free clocks.
          let resized
          if(resizePending&&!target?.view){
            resizePending=false
            const scale=Math.min(1,measured/width,cap/width,1440/height)
            const size={outputWidth:Math.max(1,Math.round(width*scale)),
              outputHeight:Math.max(1,Math.round(height*scale))}
            const q=policy!==null||lease?scene.fitPlayback(size,
              lease?{outputBytes:4*limits.maxPixels}:{}).request:size
            if(q.outputWidth!==canvas.width||q.outputHeight!==canvas.height)
              resized={outputWidth:q.outputWidth,outputHeight:q.outputHeight}
          }
          const measure=this.hasAttribute('stats')
          const start=measure||grid?performance.now():0
          const change=target?.view??resized
          if(change&&renderer.reserveView){
            try{
              renderer.reserveView(change,!!retained)
              resetRetry()
            }catch(error){
              if(error.code!=='PP_WORK_LIMIT')throw error
              if(target?.view){
                jump=undefined
                target.reject(error)
                sync()
                return
              }
              // Preserve the last committed output. Ordinary seeks and
              // free clocks can still advance on the existing grid.
              resized=undefined
              const delay=[250,1000,4000][attempt++]
              if(delay)retry=setTimeout(()=>{
                resizePending=true
                if(visible())sync()
              },delay)
              this.dispatchEvent(new CustomEvent('resizeerror',{detail:error}))
              if(signal.aborted||jump!==target)return
            }
          }
          if(resized||target||sample!==last&&(next===undefined||(next!==null&&sample>=next))){
            const request=target?.view??requestAt(sample)
            if(target?.holds)request.phases=target.holds
            if(target?.view||resized){
              direct=0
              fullUploads=0
              // Panoramas resize after validating work and finishing worker
              // bands. Other profiles need a matching canvas on entry.
              if(id!=='panorama'){
                const {outputWidth:w,outputHeight:h}=resized??request
                if(canvas.height>h)canvas.height=h
                if(canvas.width!==w)canvas.width=w
                if(canvas.height!==h)canvas.height=h
                if(retained&&profile!=='indexed')renderer.invalidate()
              }
            }
            const result=submit(renderer,request)
            if(result?.then){
              pending=true
              try{await result}finally{pending=false}
              if(lost||signal.aborted)return
              cancel()
            }
            // Commit the new epoch only after successful presentation.
            // A queued replacement may have arrived during a worker draw.
            if(target&&target===jump){
              if(target.view){
                observer?.disconnect()
                observer=null
                resizePending=false
                saved=request
                grid=undefined
                canvas.style.aspectRatio=''
              }
              if(target.view||target.holds){
                holds=request.phases
                defaultClocks=saved&&!Object.keys(holds??{}).length
              }
              // A phase edit leaves the timebase of every free clock intact.
              if(target.sample!==undefined){
                origin=sample
                ms=0
                stamp=playing&&!document.hidden&&this.#visible?performance.now():null
              }
              button.disabled=false
              button.textContent=playing?'Pause':'Play'
              jump=undefined
              target.resolve(sample)
            }
            const first=last===null
            remember(request)
            last=sample
            next=undefined
            const submitMs=measure||grid?performance.now()-start:0
            if(jump){sync();return}
            if(grid&&playing&&!target)grid.observe(selected+lag-Number(sample-origin)*1000/hz+submitMs,submitMs)
            if(session.commit){
              const intent=this.#session?.isPlaying()??(this.hasAttribute('autoplay')&&!motion.matches)
              playing=intent&&id!=='field'
              stamp=playing?performance.now():null
              button.textContent=playing?'Pause':'Play'
              session.commit(canvas,button,sample)
            }
            if(portable&&first){
              this.dispatchEvent(new Event('viewready'))
              if(signal.aborted)return
            }
            if(document.hidden||!this.#visible)return
            if(measure){
              this.dispatchEvent(new CustomEvent('framesubmit',{detail:{
                ...(workers==='auto'?{workers:renderer.workers??0}:{}),
                ...(retained?{updateMode}:{}),
                sample,hz,selectedMs:selected,callbackLagMs:lag,submitMs,width:canvas.width,height:canvas.height
              }}))
              if(signal.aborted)return
            }
          }
          if(jump)return
          if(sample===max){
            playing=false
            stamp=null
            button.disabled=true
            button.textContent='End'
          }
          if(!playing)return
          cancel()
          if(next===undefined)next=renderer.nextChange(presented,false)
          // Even a final held pose must stop at the end of the u64 domain.
          if(next!==null||Number(max-origin)*1000/hz-ms<=2147483647){
            // Spend only the time left after drawing and finding the wake.
            // Leave room for the browser to deliver the animation callback.
            settle(playing)
            const lead=12
            const delay=Math.min(2147483647,Number((next??max)-origin)*1000/hz-ms-lead)
            if(delay<lead)frame=requestAnimationFrame(render)
            else timer=setTimeout(()=>{frame=requestAnimationFrame(render)},delay)
          }
        }catch(error){
          jump?.reject(error)
          fail(error)
        }
      }
      let idle,restore,inspection,failed=false
      const visible=()=>!lost&&!document.hidden&&this.#visible&&!signal.aborted
      const notify=(state,bytes)=>this.dispatchEvent(new CustomEvent('residencychange',{detail:{state,bytes}}))
      signal.addEventListener('abort',()=>{clearTimeout(idle);restore?.abort()},{once:true})
      const park=()=>{
        clearTimeout(idle)
        lease?.active()
        idle=undefined
        if(visible()||signal.aborted||renderer.suspended||!renderer.suspend)return
        try{
          inspection=session.save?session.inspect():null
          const bytes=renderer.suspend()
          if(lease){dropSurface();lease.release()}
          notify('suspended',bytes)
        }catch(error){this.dispatchEvent(new CustomEvent('suspenderror',{detail:error}))}
      }
      const wake=async()=>{
        const view=renderer
        const controller=restore=new AbortController()
        let opening
        notify('queued')
        try{
          if(lease)await lease.acquire(controller.signal)
          opening=claim()
          if(opening&&!opening.held)await opening.acquire(controller.signal)
          await enqueue(controller.signal,()=>{
            notify('restoring')
            const {signal}=controller
            return view.resume({signal,yieldValidation:()=>
              globalThis.scheduler?.postTask?.(()=>{},{signal})??new Promise(resolve=>setTimeout(resolve,0))})
          },()=>this.#ratio)
          if(signal.aborted||renderer!==view)return
          if(surface){
            const [w,h,aspect]=surface
            canvas.width=w
            canvas.height=h
            canvas.style.aspectRatio=aspect
            surface=null
          }
          inspection=null
          if(presented){last=undefined;next=undefined}
          direct=fullUploads=0
          notify('resident',view.memory.linearBytes)
        }catch(error){
          if(signal.aborted||renderer!==view)return
          lease?.release()
          if(controller.signal.aborted)notify('cancelled')
          else{
            failed=true
            jump?.reject(error)
            jump=undefined
            this.dispatchEvent(new CustomEvent('restoreerror',{detail:error}))
          }
        }finally{
          opening?.release()
          restore=null
          if(!signal.aborted)sync()
        }
      }
      const sync=session.sync=()=>{
        cancel()
        const showing=visible()
        settle(playing&&showing&&!renderer.suspended&&!restore)
        button.textContent=button.disabled?'End':playing?'Pause':'Play'
        if(!showing){
          restore?.abort()
          failed=false
          if(privateRenderer&&renderer.suspend&&!renderer.suspended&&idle===undefined&&!signal.aborted){
            idle=setTimeout(park,Number(delay))
            lease?.standby(park)
          }
          return
        }
        clearTimeout(idle)
        lease?.active()
        idle=undefined
        if(renderer.suspended||restore){
          button.disabled=false
          button.textContent=failed?'Retry restore':'Restoring…'
          if(!restore&&!failed)wake()
          return
        }
        frame=requestAnimationFrame(render)
      }
      session.isPlaying=()=>playing
      session.play=value=>{
        if(!failed&&(playing===value||value&&button.disabled&&!jump))return
        failed=false
        playing=value
        sync()
      }
      session.preflight=(request,limits,playback)=>{
        if(!scene.preflight)throw Error('No portable work bounds for this renderer')
        return playback?scene.preflightPlayback(request,limits):scene.preflight(request,limits)
      }
      session.fit=(input,bounds)=>{
        if(!scene.fitPlayback)throw Error('No portable work bounds for this renderer')
        const request=input instanceof Uint8Array?scene.restore(input):input
        const fit=scene.fitPlayback(request,bounds)
        if(!lease||fit.work.outputBytes<=4*limits.maxPixels)return fit
        return scene.fitPlayback(request,{...bounds,outputBytes:4*limits.maxPixels})
      }
      session.trim=headroom=>{
        // Rebuilding an index temporarily needs a second arena. A gallery
        // lease or explicit linear-memory ceiling cannot lend those bytes.
        if(!privateRenderer||lease||limits.maxLinearBytes!==undefined||playing||
          pending||jump||restore||renderer.suspended||!renderer.trimScratch)return 0
        return renderer.trimScratch(headroom)
      }
      session.inspect=()=>{
        if(renderer.suspended)return {...structuredClone(inspection),playing}
        // Read a single presentation instant even if a held pose is sleeping.
        const request=scene.restore(session.save())
        const {format,title,clocks}=scene.info
        const nextVisualChange=renderer.nextChange(request,false)
        return {format,title,width,height,hz,clocks:[...clocks],playing,request,
          work:scene.preflight?.(request)??null,
          events:profile==='layers'?[...renderer.events(request)]:[],
          nextVisualChange,nextChange:profile==='layers'?renderer.nextChange(request):nextVisualChange}
      }
      session.phases=changes=>{
        if(!changes||![Object.prototype,null].includes(Object.getPrototypeOf(changes)))
          throw RangeError('Expected named phase edits')
        const names=Object.keys(changes)
        const clocks=scene.info.clocks
        if(!names.length||names.some(name=>!clocks.includes(name)))throw RangeError('Expected known clocks')
        // Compose fast slider updates against the last accepted edit. Detach
        // the pairs and check every ratio before superseding a pending draw.
        const view=jump?.view
        const phases=Object.assign(Object.create(null),jump?.holds??view?.phases??holds)
        for(const name of names){
          const value=changes[name]
          if(value===null)delete phases[name]
          else phases[name]=value
        }
        const q=view??scene.restore(session.save())
        const checked=scene.restore(scene.save({...q,sample:jump?.sample??q.sample,phases}))
        if(admit)admit(checked)
        else if(id==='panorama')renderer.estimate(checked)
        return session.seek(jump?.sample,view,checked.phases)
      }
      session.restore=bytes=>{
        const view=scene.restore(bytes)
        if(view.outputWidth*view.outputHeight>(limits?.maxPixels??3440*1440))
          throw RangeError('View exceeds the resident pixel budget')
        // Validate the aggregate cost before cancelling an accepted seek.
        if(admit)admit(view)
        else if(id==='panorama')renderer.estimate(view)
        return session.seek(view.sample,view)
      }
      session.set=request=>session.restore(scene.save(request))
      session.seek=(sample,view,holds)=>new Promise((resolve,reject)=>{
        failed=false
        jump?.reject(new DOMException('Superseded seek','AbortError'))
        jump={sample,view,holds,resolve,reject}
        sync()
      })
      button.onclick=()=>session.play(failed?playing:!playing)
      document.addEventListener('visibilitychange',sync,{signal})
      motion.addEventListener('change',()=>{if(motion.matches){playing=false;sync()}},{signal})
      if(retained||privateRenderer)canvas.addEventListener('contextrestored',()=>{
        direct=0;fullUploads=0
        if(retained&&!renderer.suspended)renderer.invalidate()
        last=privateRenderer&&presented?undefined:null
        next=undefined
        sync()
      },{signal})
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
      if(fit&&quality==='responsive'&&!saved){
        const layout=()=>{
          if(!observer||signal.aborted||!this.clientWidth)return
          const value=displayWidth()
          if(value===measured)return
          resetRetry()
          measured=value
          resizePending=true
          if(visible())sync()
        }
        observer=new ResizeObserver(layout)
        observer.observe(this)
        window.addEventListener('resize',layout,{signal})
        signal.addEventListener('abort',()=>observer?.disconnect(),{once:true})
      }
      if(!session.commit)this.replaceChildren(canvas,button)
      const detail=this.getAttribute('detail-src')
      if(detail&&profile==='layers'){
        const more=document.createElement('button')
        more.textContent='Load detail'
        this.append(more)
        // At most two transfers including completed packages awaiting
        // their turn. Only ready candidates take the detail decoder.
        const upgrade=async()=>{
          let edition,candidate,release
          const ready=async()=>{
            release=await decoderSlot(signal,true)
            signal.throwIfAborted()
            if(document.hidden||!this.#visible)throw Error('Painting hidden before decoding')
          }
          try{
            if(document.hidden||!this.#visible)throw Error('Painting hidden before upgrade')
            // Hints only decline a download. The decoder enforces the real costs.
            if(policy!==null&&this.hasAttribute('detail-work')){
              const hint=readLimits(this.getAttribute('detail-work'),layerCosts)
              for(const [key,n] of Object.entries(hint)){
                if(n>limits[key])throw Object.assign(RangeError('Detail exceeds '+key),{code:'PP_WORK_LIMIT'})
              }
            }
            if(scene.upgrade){
              try{edition=await scene.upgrade(detail,ready)}
              catch(error){
                release?.()
                release=null
                if(signal.aborted)return
                if(document.hidden||!this.#visible||error.code==='PP_WORK_LIMIT')throw error
                this.dispatchEvent(new CustomEvent('patchfallback',{detail:error}))
                if(signal.aborted)return
              }
            }
            edition??=await load(detail,{signal,beforeDecode:ready,runtimes:this.#runtimes,
              cooperative:true,reuseWorker,detailWorker:this.hasAttribute('detail-worker'),portable,privateRenderer,patches,limits,
              onFallback:error=>this.dispatchEvent(new CustomEvent('workerfallback',{detail:error})),expected:patch?.fullPin})
            const info=edition.info
            if(info.profile!==profile||info.width!==width||info.height!==height||info.hz!==hz||
              info.clocks.join(',')!==scene.info.clocks.join(','))throw Error('Incompatible edition')
            candidate=await edition.createRenderer({canvas,resize:portable})
            if(signal.aborted)return
            // The layer renderer fills a private buffer before presentation. Failure must keep the original usable.
            if(document.hidden||!this.#visible)throw Error('Painting hidden during upgrade')
            if(renderer.suspended||restore)throw Error('Wait for playback restoration')
            settle(playing)
            const request=requestAt(position())
            if(admit)edition.preflightPlayback({...request,outputWidth:canvas.width,outputHeight:canvas.height})
            submit(candidate,request)
            if(jump?.view){
              jump.reject(new DOMException('Edition replaced','AbortError'))
              jump=undefined
            }
            renderer.close();scene.close()
            scene=edition;renderer=candidate
            edition=candidate=null
            remember(request)
            last=request.sample
            next=undefined
            more.remove()
            if(portable)this.dispatchEvent(new Event('viewready'))
            if(!signal.aborted)sync()
          }catch(error){
            if(!signal.aborted){
              more.disabled=false
              more.textContent='Retry detail'
              this.dispatchEvent(new CustomEvent('detailerror',{detail:error}))
            }
          }finally{
            try{candidate?.close();edition?.close()}
            finally{release?.()}
          }
        }
        more.onclick=async()=>{
          if(more.disabled)return
          more.disabled=true
          let done
          try{
            done=await transferSlot(signal)
            signal.throwIfAborted()
            await upgrade()
          }
          catch(error){if(!signal.aborted)fail(error)}
          finally{done?.()}
        }
      }
      sync()
    }catch(error){fail(error)}
  }
}
customElements.define('phase-paint',PhasePaint)
