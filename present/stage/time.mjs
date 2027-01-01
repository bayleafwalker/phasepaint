// Host time is in performance.now() milliseconds. The only persisted positions
// are integer samples, never a rounded number of seconds.
export function decodeView(work,fragment){
  if(!fragment||fragment.length>512)return null
  const fields=fragment.split('.')
  if(fields.length!==work.tracks.length+1)return null
  if(!/^[01]$/.test(fields[0])||(+fields[0]&&!work.ink))return null
  const vector=[]
  for(const [i,track] of work.tracks.entries()){
    const m=/^(0|[1-9]\d{0,9})(h?)$/.exec(fields[i+1])
    if(!m||Number(m[1])>track.max)return null
    vector.push([Number(m[1]),m[2]!=='h'])
  }
  return {ink:+fields[0],vector}
}

export function encodeView({ink,vector}){
  return [ink,...vector.map(([t,play])=>t+(play?'':'h'))].join('.')
}

function trackClock(track){
  let start=0,base=0,running=false
  const {rate,max,finite}=track
  return {
    read(now){
      const elapsed=running?Math.max(0,now-start)*rate/1000:0
      const time=base+elapsed
      if(finite&&time>=max)return [max,false,Infinity]
      const whole=Math.floor(time)
      return [whole%(max+1),running,running?(whole+1-time)*1000/rate:Infinity]
    },
    set(now,[t,play]){
      start=now
      base=t
      running=play
    }
  }
}

export function playback(work,player){
  const {tracks}=work
  const clocks=tracks.map(trackClock)
  const poses=tracks.map((_,i)=>[...new Set(player.layers.filter(layer=>layer.clock===i).map(l=>l.poses))])
  let ink=0
  const palette=work.ink&&player.palette.map((color,i)=>work.ink.changes[i]??color)
  function current(now){
    return {ink,vector:clocks.map(clock=>clock.read(now).slice(0,2))}
  }
  // Held poses allow a sleeping host. Schedule at the earliest possible new
  // pose. Never derive the actual pixel choice, phase or event from this hint.
  function frame(now,waiting,description=work.alt){
    const state=clocks.map(c=>c.read(now))
    const phases=player.phasesAt(state.map(([time])=>time))
    let delay=Infinity
    tracks.forEach(({denominator,values,rate},i)=>{
      const [at,playing,tick]=state[i]
      if(denominator)phases[i]=[values?(waiting??values)[at]:at,denominator]
      if(!playing)return
      const [n,d]=phases[i],step=player.schedule[i][1]
      let ticks=1
      if(!denominator&&step===1&&poses[i].length){
        ticks=Math.min(...poses[i].map(slots=>Math.ceil((Math.floor(n*slots/d)+1)*d/slots)-n))
      }
      delay=Math.min(delay,tick+(ticks-1)*1000/rate)
    })
    // Describe the sample that produced the pixels. A recording may replace
    // the default values, and even linked controls can have different events.
    const events=player.eventsAtPhases(phases)
    const words=tracks.map(({eventText,values,unit},i)=>{
      if(values)return phases[i][0]+' '+unit+'.'
      if(eventText)return events.filter(id=>Object.hasOwn(eventText,id)).map(id=>eventText[id]).join(' ')
    })
    const alt=[description,work.ink?.alt?.[ink],...words].filter(Boolean).join(' ')
    return {state,phases,delay,ink,events,words,alt,
      pixels:player.drawPhases(phases,ink?palette:undefined)}
  }
  function apply(now,view){
    if(view.ink!=null)ink=view.ink
    view.vector?.forEach((value,i)=>{if(value)clocks[i].set(now,value)})
  }
  function set(now,indices,position,play){
    for(const i of indices){
      const t=position??clocks[i].read(now)[0]
      clocks[i].set(now,[play&&t===tracks[i].max&&tracks[i].finite?0:t,play])
    }
  }
  return {frame,current,apply,set}
}

// Monotonic time for the document. Hiding it or pausing the whole talk
// suspends elapsed time without disturbing the individual hold switches.
export function watch(now){
  let elapsed=0,stamp=now,stopped=true
  function read(time){return elapsed+(stopped?0:Math.max(0,time-stamp))}
  return {read,stop(time,next){elapsed=read(time);stamp=time;stopped=next}}
}
