import {plan} from './present.mjs'
import {open} from './core.mjs'
import {get} from './host.mjs'
import {openTiles,crc} from './edition.mjs'

const $=q=>document.querySelector(q)
const canvas=$('canvas'),seek=$('#seek'),play=$('#play'),rain=$('#rain'),hold=$('#hold')
const lamps=[...document.querySelectorAll('.lamp')].reverse()
const motion=matchMedia('(prefers-reduced-motion: reduce)')
import {planes,weather,readWeather,writeWeather} from './bindings/revisions.mjs'
import {fragment} from './bindings/index.mjs'
import {moments} from './bindings/panel.mjs'
const layers=[...document.querySelectorAll('.plane')]
const bits=items=>items.reduce((a,l,i)=>a|(Number(l.checked)<<i),0)
function reflect(){
  const preset=[0,1,3,7].indexOf(bits(layers))
  rain.selectedIndex=preset<0?4:preset
}

async function start(){
  const wire=await get('edition.pt',undefined,128)
  const data=await get('lamps.json',undefined,2048)
  const spec=JSON.parse(new TextDecoder().decode(data))
  const edition=crc(data).toString(16).padStart(8,'0')
  if(spec.edition!==crc(wire.subarray(0,124))||spec.patches.length!==4)throw Error('Different lamp edition')
  const mode=new URLSearchParams(location.search).get('gpu')
  const direct=mode==='resident',batch=mode==='1'||direct
  // This canvas is the source of nine ground reads and four lamp crops.
  canvas.getContext('2d',{alpha:false,willReadFrequently:true})
  const view=await openTiles(wire,{canvas,get,open,patches:direct?false:batch?'batch':true})
  const {ctx,w,h,tiles}=view
  // The canvas still holds the exact decoded ground. Keep only the four
  // replacement pairs split on tile boundaries. Never sample an animated frame.
  const patches=[]
  for(const [i,{box,crc:sum}] of spec.patches.entries()){
    const [x,y,r,b]=box
    const png=await get('dark-'+i+'.png',undefined,2048*1024)
    const head=new DataView(png.buffer,png.byteOffset,png.byteLength)
    if(!box.every(Number.isInteger)||x<0||y<0||r>3*w||b>3*h||r<=x||b<=y||r-x>512||b-y>680||
       crc(png)!==sum||head.getUint32(16)!==r-x||head.getUint32(20)!==b-y)throw Error('Different lamp plate')
    const bitmap=await createImageBitmap(new Blob([png],{type:'image/png'}),{colorSpaceConversion:'none'})
    const light=ctx.getImageData(x,y,r-x,b-y)
    ctx.drawImage(bitmap,x,y)
    bitmap.close()
    const dark=ctx.getImageData(x,y,r-x,b-y)
    ctx.putImageData(light,x,y)
    const parts=[]
    for(let j=0;j<9;j++){
      const left=j%3*w,top=Math.floor(j/3)*h
      const x0=Math.max(left,x),y0=Math.max(top,y),x1=Math.min(left+w,r),y1=Math.min(top+h,b)
      if(x0>=x1||y0>=y1)continue
      const tile=tiles[j]
      const rect={x:x0-left,y:y0-top,width:x1-x0,height:y1-y0}
      function cut(src){
        if(rect.width===r-x&&rect.height===b-y)return src
        const data=new Uint8ClampedArray(rect.width*rect.height*4)
        for(let v=y0;v<y1;v++){
          const a=((v-y)*(r-x)+x0-x)*4
          data.set(src.subarray(a,a+4*rect.width),4*(v-y0)*rect.width)
        }
        return data
      }
      const on=cut(light.data),off=cut(dark.data)
      parts.push(lit=>tile.renderer.updateGround(rect,lit?on:off))
    }
    patches.push(lit=>parts.forEach(apply=>apply(lit)))
  }
  let n=0,fixed=null,active=false,origin=0,frame=0,visible=false
  let gpu=null,layer
  if(batch){
    layer=canvas.cloneNode(false)
    layer.removeAttribute('aria-label')
    layer.setAttribute('aria-hidden','true')
    layer.id='accelerated'
    layer.style.cssText='position:absolute;inset:0;pointer-events:none'
    try{
      const engine=await import(direct?'./resident.mjs':'./scatter.mjs')
      function setup(initial=false){
        gpu=direct?engine.resident(layer,tiles,{avoidSoftware:true,compact:true,indexedBase:true}):engine.scatter(layer,w,h)
        if(!direct)for(const t of tiles)t.renderer.invalidate()
        if(!initial)draw()
        if(!gpu)return
        layer.style.visibility='visible'
        canvas.after(layer)
      }
      layer.addEventListener('webglcontextlost',event=>{
        event.preventDefault()
        gpu=null
        layer.style.visibility='hidden'
        draw()
      })
      layer.addEventListener('webglcontextrestored',()=>{
        try{setup()}catch(error){console.error(error);gpu=null;layer.remove();draw()}
      })
      setup(true)
    }catch{gpu=null;layer.remove()}
  }
  function draw(force=false){
    const req={sample:n,hidden:planes.filter((_,i)=>!layers[i].checked)}
    if(fixed!==null)req.phases={walk:[fixed,3600]}
    if(gpu){
      try{
        if(direct)gpu.draw(req)
        else for(const [i,tile] of tiles.entries())
          gpu.upload(i%3*w,Math.floor(i/3)*h,tile.renderer.patch(req))
      }catch{
        // Loss can precede the event. Finish this request in Canvas
        // from tile zero, including any earlier successful uploads.
        layer.style.visibility='hidden'
        gpu.close()
        gpu=null
      }
    }
    if(!gpu)for(const [i,tile] of tiles.entries()){
      const x=i%3*w,y=Math.floor(i/3)*h
      if(batch){
        const rgba=tile.renderer.draw(req)
        tile.image??=new ImageData(rgba,w,h)
        ctx.putImageData(tile.image,x,y)
        continue
      }
      const patch=tile.renderer.patch(req)
      tile.image??=new ImageData(patch.rgba,w,h)
      for(const box of force===true?[[0,0,w,h]]:plan(patch,w,h))
        ctx.putImageData(tile.image,i%3*w,Math.floor(i/3)*h,...box)
    }
    seek.value=n
    $('output').textContent=(n/60).toFixed(2)+' s · '+n+' / 3599'+(batch?(gpu?(direct?' · Resident WebGL2':' · WebGL2'):' · Canvas'):'')
  }
  function tick(now){
    const value=Math.floor(Math.max(0,now-origin)*.06)%3600
    if(value!==n){n=value;draw()}
    frame=requestAnimationFrame(tick)
  }
  function run(want=active){
    active=want
    play.textContent=active?'Pause':'Play'
    cancelAnimationFrame(frame)
    if(active&&visible&&!document.hidden){
      origin=performance.now()-n/.06
      frame=requestAnimationFrame(tick)
    }
  }
  function restore(){
    if(location.hash){
      let saved
      try{
        saved=readWeather(location.hash,edition)
      }catch{
        run(false)
        draw()
        $('output').textContent='Cannot restore this bookmark · check the edition'
        return
      }
      n=saved.sample
      fixed=saved.controls.walk
      hold.checked=fixed!==null
      layers.forEach((l,i)=>l.checked=!!saved.controls[planes[i]])
      reflect()
      lamps.forEach((lamp,i)=>patches[i](lamp.checked=!!saved.controls[['lamp-iv','lamp-iii','lamp-ii','lamp-i'][i]]))
    }
    draw()
    run(!location.hash&&!motion.matches)
  }
  lamps.forEach((lamp,i)=>lamp.onchange=()=>{patches[i](lamp.checked);draw()})
  hold.onchange=()=>{fixed=hold.checked?n:null;draw()}
  play.onclick=()=>run(!active)
  seek.oninput=()=>{run(false);n=+seek.value;draw()}
  rain.onchange=()=>{
    layers.forEach((l,i)=>l.checked=i<rain.selectedIndex)
    draw()
  }
  layers.forEach(l=>l.onchange=()=>{reflect();draw()})
  canvas.addEventListener('contextrestored',()=>draw(true))
  function capture(){
    run(false)
    return writeWeather(readWeather('#v2.'+edition+'.'+[n,bits(layers),fixed??'-',bits(lamps)].join(','),edition),edition)
  }
  $('#save').onclick=()=>history.replaceState(null,'',capture())
  if(edition===weather.edition.slice(0,8))moments({capture,convert:text=>{
    const saved=readWeather(text)
    return {saved,named:fragment(weather,saved)}
  },apply:({named})=>{history.replaceState(null,'',named);restore()}})
  addEventListener('hashchange',restore)
  document.addEventListener('visibilitychange',()=>run())
  motion.onchange=()=>{if(motion.matches)run(false)}
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;run()}).observe(canvas)
  restore()
  $('img').hidden=true
  $('fieldset').disabled=false
}
start().catch(error=>{$('output').textContent='Still image · '+error.message;console.error(error)})
