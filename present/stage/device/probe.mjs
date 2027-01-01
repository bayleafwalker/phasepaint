// Look only at the pixels that this talk actually submits. The deck carries
// no meter, timing hook or device permission.
export function probe(){
  function check(ok,why){if(!ok)throw Error(why)}
  function landmarks(image,mode){
    const {width:w,height:h,data}=image
    const px=(x,y)=>4*(y*w+x)
    const rgb=(x,y)=>{const i=px(x,y);return data[i]*65536+data[i+1]*256+data[i+2]}
    let light=-1,water=0
    if(mode==='post'){
      check(w===256&&h===128,'Expected sorting rack')
      for(let i=0;i<60;i++){
        const c=rgb(19+9*(i%10),38+9*Math.floor(i/10))
        check(c===(i<57?0xffefb6:0x111831),'Lost the 57-letter hold')
      }
      for(let x=207;x<=221;x++)if(rgb(x,24)===0xfff9da){light=x;break}
      check(light>=207,'Missing lighthouse lamp')
      for(let y=68;y<74;y++)for(let x=148;x<168;x++)
        water=Math.imul(water^rgb(x,y),16777619)
    }else{
      check(w===160&&h===80,'Expected ferry')
      for(let y=50;y<54&&light===-1;y++)for(let x=85;x<109;x++){
        if(rgb(x,y)===0xfff2ac){light=x;break}
      }
      check(light>=90&&light<=105,'Missing bow lamp')
      if(mode==='moored')check(light===105,'Ferry moved off the eastern hold')
      for(let y=69;y<=72;y++)for(let x=95;x<121;x++)
        water=Math.imul(water^rgb(x,y),16777619)
    }
    return {light,water}
  }
  // The host can reuse the same ImageData storage. Compare with an owned
  // snapshot to catch exact repeats, including poses with different times.
  function tracker(initial){
    const rgba=image=>new Uint32Array(image.data.buffer,image.data.byteOffset,image.data.length/4)
    const previous=rgba(initial).slice()
    return image=>{
      const next=rgba(image)
      check(previous.length===next.length,'Frame changed size')
      for(let i=0;i<next.length;i++)if(previous[i]!==next[i]){
        previous.set(next)
        return true
      }
      return false
    }
  }
  // Both lists include the two window edges. Measure the longest gap
  // in timer callbacks *inside* the longest gap in submitted frames.
  function silence(writes,timer){
    for(const times of [writes,timer])check(times.length>=2&&times.every((t,i)=>
      Number.isFinite(t)&&(!i||times[i-1]<=t)),'Unordered observations')
    const begin=writes[0]
    check(begin===timer[0]&&writes.at(-1)===timer.at(-1),'Different windows')
    let start=begin,end=begin
    for(let i=1;i<writes.length;i++)if(writes[i]-writes[i-1]>end-start){
      start=writes[i-1]
      end=writes[i]
    }
    let timerMaxMs=0,overlapMs=0
    for(let i=1;i<timer.length;i++){
      timerMaxMs=Math.max(timerMaxMs,timer[i]-timer[i-1])
      overlapMs=Math.max(overlapMs,Math.min(end,timer[i])-Math.max(start,timer[i-1]))
    }
    return {startMs:start-begin,endMs:end-begin,timerMaxMs,overlapMs,callbacks:timer.length-2}
  }
  if(typeof window==='undefined')return {landmarks,tracker,silence}
  let started=false,hidden=false,resized=false,lastImage
  document.addEventListener('visibilitychange',()=>{if(started&&document.hidden)hidden=true})
  window.addEventListener('resize',()=>{if(started)resized=true})
  const draw=CanvasRenderingContext2D.prototype.putImageData
  let inspect,continuous
  CanvasRenderingContext2D.prototype.putImageData=function(image,...rest){
    draw.call(this,image,...rest)
    if(this.canvas!==document.querySelector('main canvas'))return
    lastImage=image
    inspect?.(image)
    continuous?.(image)
  }
  window.measureStage=async({mode,duration,diagnose})=>{
    const canvas=document.querySelector('main canvas'),r=canvas.getBoundingClientRect()
    check(!document.hidden&&!canvas.hidden&&r.width>0&&r.height>0&&r.x>=0&&r.y>=0&&
      r.right<=innerWidth+1&&r.bottom<=innerHeight+1,'Artwork outside viewport')
    check(lastImage,'Missing first write')
    started=true
    if(mode==='post'&&!continuous){
      const start=performance.now()
      let last=start,writes=0,maxGapMs=0
      continuous=image=>{
        if(!inspect)landmarks(image,mode)
        const now=performance.now()
        maxGapMs=Math.max(maxGapMs,now-last)
        last=now
        writes++
      }
      window.finishStage=()=>{
        check(!hidden&&!document.hidden&&!resized,'Lost visibility during hold')
        const end=performance.now()
        continuous=null
        return {elapsedMs:end-start,writes,maxGapMs:Math.max(maxGapMs,end-last)}
      }
    }
    const times=[],lamps=new Set(),water=new Set()
    const sample=image=>{
      const v=landmarks(image,mode)
      lamps.add(v.light)
      water.add(v.water)
    }
    sample(lastImage)
    const changed=tracker(lastImage)
    let updates=0
    inspect=image=>{
      times.push(performance.now())
      if(changed(image))updates++
      sample(image)
    }
    const begin=performance.now(),timer=[begin]
    const id=diagnose?setInterval(()=>timer.push(performance.now()),100):undefined
    await new Promise(resolve=>setTimeout(resolve,duration))
    const end=performance.now()
    if(diagnose)clearInterval(id)
    inspect=null
    check(!hidden&&!document.hidden&&!resized,'Page hidden or resized during measurement')
    const edges=[begin,...times,end]
    const gaps=edges.slice(1).map((t,i)=>t-edges[i]).sort((a,b)=>a-b)
    return {elapsedMs:end-begin,writes:times.length,updates,lamps:lamps.size,water:water.size,
      writeP95Ms:gaps[Math.floor(.95*gaps.length)],writeMaxMs:gaps.at(-1),
      ...(diagnose?{timer:silence(edges,[...timer,end])}:{}),canvasCss:[r.width,r.height]}
  }
}
