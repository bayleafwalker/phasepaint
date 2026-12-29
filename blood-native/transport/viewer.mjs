import {openPages} from './pages.mjs'

const $=id=>document.getElementById(id)
const status=(text,error=false)=>{
  $('status').textContent=text
  $('status').toggleAttribute('data-error',error)
  $('retry').hidden=!error
}
async function binary(path){
  const res=await fetch(path)
  if(!res.ok)throw Error('Missing local reader')
  return res.arrayBuffer()
}
async function open(){
  const [wasm,flow]=await Promise.all([
    binary('/experiments/living/lifeblood/life.wasm'),
    binary('/studio/current/current.wasm')
  ])
  const {current_phase:phase,ink}=(await WebAssembly.instantiate(flow)).instance.exports
  const pages=await openPages(wasm,document.body.dataset.url,document.body.dataset.pin,{cacheBytes:Number(document.body.dataset.cache)})
  const {clocks,hz}=pages
  if(!clocks.length || hz<1 || hz>1000)throw Error('Expected a painting with current clocks')
  const minute=60*hz,day=1440*minute,max=100000*day-1
  const canvas=$('water'),ctx=canvas.getContext('2d',{alpha:false})
  let current,frame,displayed,pending,playing=false,timer,deadline,ahead,failed
  let desired={tick:0,pins:clocks.map(()=>null),solo:null,frozen:null,amount:0,light:0}
  const millis=tick=>BigInt(Math.ceil(tick*1000/hz))
  const phases=state=>clocks.map(({period,step,offset},i)=>{
    const held=state.solo===null?state.pins[i]:state.solo===i?null:state.frozen[i]
    const n=phase(millis(state.tick),i,71,state.amount,hz,period,step,offset,held??0xffffffff)>>>0
    return [n,period]
  })
  const pad=n=>String(n).padStart(2,'0')
  const count=n=>n.toLocaleString('en-US')
  function sync(state,ratios){
    const sec=Math.floor(state.tick/hz)
    $('sample').value=state.tick
    $('scrub').value=state.tick%minute
    $('time').value='Day '+(Math.floor(state.tick/day)+1)+' · '+[
      Math.floor(sec/3600)%24,Math.floor(sec/60)%60,sec%60].map(pad).join(':')
    $('strength').value=state.amount+'%'
    $('variation').value=state.amount
    $('light').value=state.light
    $('prev').disabled=state.tick===0
    $('next').disabled=state.tick===max
    $('release').disabled=state.solo===null && state.pins.every(p=>p===null)
    rows.forEach(({range,hold,solo,position},i)=>{
      const held=state.solo===null?state.pins[i]!==null:state.solo!==i
      range.value=ratios[i][0]
      range.toggleAttribute('data-held',held)
      hold.disabled=state.solo!==null
      hold.setAttribute('aria-pressed',held)
      solo.setAttribute('aria-pressed',state.solo===i)
      position.value=ratios[i].join('/')
    })
    $('transfer').textContent=count(pages.bytes)+' painting bytes · '+current.groups.length+' of '+pages.groupCount+' groups'
    $('residency').textContent=count(current.programBytes)+' / '+count(pages.cacheBytes)+
      ' decoded group bytes · '+count(pages.evictions)+' evictions · '+count(pages.refetchBytes)+' repeat bytes'
    bars.forEach((bar,i)=>bar.classList.toggle('loaded',current.groups.includes(i)))
    $('groups').title='Loaded groups '+current.groups.map(n=>n+1).join(', ')
  }
  function fit(window){
    let low=1,high=window.length
    if(pages.requiredBytes({phases:window})<=pages.cacheBytes)return window
    while(low<high){
      const mid=Math.ceil((low+high)/2)
      if(pages.requiredBytes({phases:window.slice(0,mid)})<=pages.cacheBytes)low=mid
      else high=mid-1
    }
    return window.slice(0,low)
  }
  function prefetch(){
    if(!playing || ahead || current.complete)return
    const window=[]
    for(let i=1;i<=Math.min(max-desired.tick,Math.ceil(hz/2));i++)
      window.push(phases({...desired,tick:desired.tick+i}))
    const predicted=fit(window)
    if(predicted.every(p=>current.coversPhases(p)))return
    const abort=new AbortController()
    // Only the foreground request may present. A failed prediction
    // retries on demand without replacing the displayed view.
    const ready=pages.prepare({phases:predicted,signal:abort.signal}).catch(()=>null)
    ahead={abort,ready}
  }
  function stop(){
    playing=false
    ahead?.abort.abort()
    ahead=undefined
    clearTimeout(timer)
    $('play').textContent='Play'
  }
  function schedule(){
    if(!playing)return
    if(desired.tick===max){stop();return}
    deadline=Math.max(deadline+1000/hz,performance.now())
    timer=setTimeout(()=>show({...desired,tick:desired.tick+1}),deadline-performance.now())
    prefetch()
  }
  async function show(state){
    desired=state
    clearTimeout(timer)
    pending?.abort()
    const intent=new AbortController()
    pending=intent
    try{
      const ratios=phases(state)
      let view=current
      if(ahead && !view.coversPhases(ratios)){
        const candidate=await ahead.ready
        intent.signal.throwIfAborted()
        ahead=undefined
        if(candidate)view=candidate
      }
      if(!view?.coversPhases(ratios)){
        status(displayed?'Loading motion…':'Opening the painting…')
        const window=[ratios]
        // During playback include the next half-second of the same drivers.
        if(playing)for(let i=1;i<=Math.min(max-state.tick,Math.ceil(hz/2));i++)
          window.push(phases({...state,tick:state.tick+i}))
        view=await pages.prepare({phases:fit(window),signal:intent.signal})
      }
      intent.signal.throwIfAborted()
      const period=state.light*1000
      const slot=period?Math.floor(Number(millis(state.tick)%BigInt(period))*1024/period):0
      const rgba=view.drawPhases(ratios,period?view.palette.map(c=>ink(c,slot)>>>0):undefined)
      if(!frame){
        canvas.width=view.width
        canvas.height=view.height
        frame=ctx.createImageData(view.width,view.height)
        $('dimensions').textContent=view.width+' × '+view.height+' pixels · '+hz+' fps'
        $('timeline').disabled=$('mix').disabled=false
      }
      frame.data.set(rgba)
      ctx.putImageData(frame,0,0)
      canvas.dataset.tick=state.tick
      current=view
      displayed=state
      sync(state,ratios)
      const held=state.pins.filter(v=>v!==null).length
      status(state.solo!==null?'Only current '+(state.solo+1)+' moves':
        held?held+' of '+clocks.length+' held':'All currents linked')
      schedule()
    }catch(error){
      if(intent.signal.aborted)return
      stop()
      failed=state
      if(displayed){desired=displayed;sync(displayed,phases(displayed))}
      if(error.message.includes('cache budget'))return status('This pose needs more decoded group space. Increase --cache-bytes or choose a different pose.')
      status(displayed?'Could not load this view. The last frame is still visible.':'The painting could not open.',true)
    }
  }
  function change(update){
    stop()
    show({...desired,...update})
  }
  function seek(tick){
    if(!Number.isSafeInteger(tick) || tick<0 || tick>max){
      $('sample').value=displayed.tick
      return
    }
    change({tick})
  }
  const bars=Array.from({length:pages.groupCount},()=>$('groups').appendChild(document.createElement('span')))
  const rows=clocks.map(({period},i)=>{
    const row=document.createElement('div')
    row.className='track'
    const name='Current '+(i+1)
    row.innerHTML='<div class="row"><label></label><output></output><button>Hold</button><button>Solo</button></div><input type="range">'
    const [hold,solo]=row.querySelectorAll('button')
    const range=row.querySelector('input'),position=row.querySelector('output')
    range.id='current'+i
    range.min=0
    range.max=period-1
    row.querySelector('label').htmlFor=range.id
    row.querySelector('label').textContent=name
    hold.id='hold'+i
    solo.id='solo'+i
    hold.setAttribute('aria-label','Hold current '+(i+1))
    solo.setAttribute('aria-label','Solo current '+(i+1))
    function set(value){
      const pins=desired.pins.slice()
      pins[i]=value
      change({pins,solo:null,frozen:null})
    }
    range.oninput=()=>set(Number(range.value))
    hold.onclick=()=>set(desired.pins[i]===null?phases(desired)[i][0]:null)
    solo.onclick=()=>change(desired.solo===i?{solo:null,frozen:null}:
      {solo:i,frozen:phases(desired).map(([n])=>n)})
    $('tracks').append(row)
    return {range,hold,solo,position}
  })
  $('sample').max=max
  $('sample').onchange=()=>seek($('sample').valueAsNumber)
  $('scrub').max=minute-1
  $('scrub').oninput=()=>seek(desired.tick-desired.tick%minute+Number($('scrub').value))
  $('variation').oninput=()=>change({amount:Number($('variation').value)})
  $('light').onchange=()=>change({light:Number($('light').value)})
  $('release').onclick=()=>change({pins:clocks.map(()=>null),solo:null,frozen:null})
  $('reset').onclick=()=>seek(0)
  $('prev').onclick=()=>seek(desired.tick-1)
  $('next').onclick=()=>seek(desired.tick+1)
  for(const [id,n] of [['hour',minute*60],['day',day],['later',day*45]])
    $(id).onclick=()=>seek(Math.min(max,desired.tick+n))
  $('retry').onclick=()=>show(failed)
  $('play').onclick=()=>{
    if(playing){
      stop()
      pending?.abort()
      if(displayed)show(displayed)
      return
    }
    playing=true
    $('play').textContent='Pause'
    deadline=performance.now()
    show({...desired,tick:desired.tick===max?0:desired.tick})
  }
  document.addEventListener('keydown',e=>{
    if(e.code==='Space' && e.target===document.body){e.preventDefault();$('play').click()}
  })
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && playing)$('play').click()
  })
  await show(desired)
}
$('full').hidden=!document.fullscreenEnabled
$('full').onclick=()=>$('stage').requestFullscreen().catch(()=>{$('full').hidden=true})
open().catch(error=>{
  if(error.message.includes('cache budget'))return status('Increase --cache-bytes to fit the painting index.')
  status('Could not open the local painting. Check the server and retry.',true)
  $('retry').onclick=()=>location.reload()
})
