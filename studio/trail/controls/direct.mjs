import {open} from './core.mjs'
import {get} from './host.mjs'
import {openTiles,crc} from './edition.mjs'

const $=q=>document.querySelector(q)
const canvas=$('canvas'),seek=$('#seek'),play=$('#play'),rain=$('#rain'),hold=$('#hold')
const lamps=[...document.querySelectorAll('.lamp')].reverse()
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const planes=['mist','shower','drops']

async function start(){
  const wire=await get('edition.pt',undefined,128)
  const spec=JSON.parse(new TextDecoder().decode(await get('lamps.json',undefined,2048)))
  if(spec.edition!==crc(wire.subarray(0,124))||spec.patches.length!==4)throw Error('Different lamp edition')
  const view=await openTiles(wire,{canvas,get,open})
  const {ctx,w,h,tiles}=view
  // The canvas still holds the exact decoded ground. Keep only the four
  // rectangles and the tiles they touch. Never sample an animated frame.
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
      tile.base??=ctx.getImageData(left,top,w,h).data
      parts.push(lit=>{
        const src=(lit?light:dark).data
        for(let v=y0;v<y1;v++){
          const a=((v-y)*(r-x)+x0-x)*4
          tile.base.set(src.subarray(a,a+4*(x1-x0)),4*((v-top)*w+x0-left))
        }
        tile.renderer.setGround(tile.base)
      })
    }
    patches.push(lit=>parts.forEach(apply=>apply(lit)))
  }
  let n=0,fixed=null,active=false,origin=0,frame=0,visible=false
  function draw(){
    const req={sample:n,hidden:planes.slice(rain.selectedIndex)}
    if(fixed!==null)req.phases={walk:[fixed,3600]}
    for(const [i,tile] of tiles.entries()){
      const data=tile.renderer.draw(req)
      tile.image??=new ImageData(new Uint8ClampedArray(data.buffer,data.byteOffset,data.length),w,h)
      ctx.putImageData(tile.image,i%3*w,Math.floor(i/3)*h)
    }
    seek.value=n
    $('output').textContent=(n/60).toFixed(2)+' s · '+n+' / 3599'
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
    const match=/^#(\d{1,4}),([0-3]),(-|\d{1,4}),(\d{1,2})$/.exec(location.hash)
    if(match&&+match[1]<3600&&(match[3]==='-'||+match[3]<3600)&&+match[4]<16){
      n=+match[1];rain.selectedIndex=+match[2];fixed=match[3]==='-'?null:+match[3]
      hold.checked=fixed!==null
      lamps.forEach((lamp,i)=>patches[i](lamp.checked=!!(+match[4]&(1<<i))))
    }
    draw()
    run(!location.hash&&!motion.matches)
  }
  lamps.forEach((lamp,i)=>lamp.onchange=()=>{patches[i](lamp.checked);draw()})
  hold.onchange=()=>{fixed=hold.checked?n:null;draw()}
  play.onclick=()=>run(!active)
  seek.oninput=()=>{run(false);n=+seek.value;draw()}
  rain.onchange=draw
  $('#save').onclick=()=>{
    run(false)
    const mask=lamps.reduce((a,l,i)=>a|(Number(l.checked)<<i),0)
    history.replaceState(null,'','#'+[n,rain.selectedIndex,fixed??'-',mask].join(','))
  }
  addEventListener('hashchange',restore)
  document.addEventListener('visibilitychange',()=>run())
  motion.onchange=()=>{if(motion.matches)run(false)}
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;run()}).observe(canvas)
  restore()
  $('img').hidden=true
  $('fieldset').disabled=false
}
start().catch(error=>{$('output').textContent='Still image · '+error.message;console.error(error)})
