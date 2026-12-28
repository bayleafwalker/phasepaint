import {common,strip} from './figures.mjs'
import {briefs,rules,starter} from './briefs.mjs'
const $=id=>document.getElementById(id)
const wave=$('wave').getContext('2d'),bells=$('bells').getContext('2d')
const gold='#ffd48b',aqua='#69d9d4',deep='#0b2232',paper='#e9fbef'
function bar(ctx,x,y,w,h,ink){
  ctx.fillStyle=ink
  ctx.fillRect(x,y,w,h)
}

function draw(){
  const s=Number($('slope').value),t=Number($('phase').value)
  bar(wave,0,0,192,62,deep)
  for(const [slope,base] of [[1,0],[s,35]]){
    strip(slope,t).forEach((value,x)=>{
      const level=Math.cos(2*Math.PI*value/64)
      const y=base+Math.round(11-8*level)
      const light=['#1b475d','#1b6077','#248096','#3ca7ad','#69d9d4'][Math.round((level+1)*2)]
      bar(wave,x,y,1,base+26-y,light)
      bar(wave,x,y,1,1,paper)
      if(level>.96)bar(wave,x,y-2,1,2,gold)
    })
  }
  for(let x=0;x<192;x+=4)bar(wave,x,28,1,x%16?2:5,x%16?'#598097':paper)
  $('elapsed').textContent=(t/8).toFixed(3)+' s'
  $('speed').textContent='Top 16 px/s right · Bottom '+Math.abs(16/s)+' px/s '+(s>0?'right':'left')
}
let timer
function pause(){clearInterval(timer);timer=null;$('play').textContent='Play'}
function advance(){
  $('phase').value=(Number($('phase').value)+1)%32
  draw()
}
$('play').onclick=()=>{
  if(timer)return pause()
  $('play').textContent='Pause'
  timer=setInterval(advance,125)
}
$('phase').oninput=()=>{pause();draw()}
$('slope').onchange=draw
$('step').onclick=()=>{pause();advance()}
document.onvisibilitychange=()=>{if(document.hidden)pause()}
draw()

const periods=()=>[Number($('a').value),Number($('b').value)]
function timeline(){
  const [a,b]=periods(),t=Number($('time').value)
  const px=i=>4+Math.floor(i*387/132)
  bar(bells,0,0,396,68,deep)
  for(const [period,base,colour] of [[a,28,gold],[b,61,aqua]]){
    for(let i=0;i<=132;i++){
      const h=i%period===0?21:2
      bar(bells,px(i),base-h,2,h,colour)
    }
  }
  bar(bells,px(t),0,1,68,paper)
  const status=t%a===0?(t%b===0?'both ring':'gold rings'):(t%b===0?'blue rings':'quiet')
  $('rings').textContent=t+' s · '+status
}
for(const [id,initial] of [['a',6],['b',9]]){
  for(let n=2;n<=12;n++)$(id).add(new Option(n+' s',n,false,n===initial))
  $(id).onchange=()=>{
    $('time').value=0
    $('answer').value=''
    $('result').textContent=''
    timeline()
  }
}
$('time').max=132
$('time').oninput=timeline
function reveal(){
  const [a,b]=periods(),n=common(a,b)
  $('time').value=n
  timeline()
  $('result').textContent='Both ring at '+n+' s, after '+n/a+' gold and '+n/b+' blue turns.'
}
$('jump').onclick=reveal
$('guess').onsubmit=e=>{
  e.preventDefault()
  const [a,b]=periods(),n=Number($('answer').value)
  if(n===common(a,b))return reveal()
  $('time').value=n
  timeline()
  $('result').textContent=n%a===0&&n%b===0?'Both ring here. Find an earlier return.':'At least one bell is between rings. Try another second.'
}
timeline()
$('rules').textContent=rules
for(const {id,brief} of briefs){
  const li=document.createElement('li'),code=document.createElement('code')
  code.textContent=id
  li.append(code,' · '+brief)
  $('list').append(li)
}
$('download').href=URL.createObjectURL(new Blob([JSON.stringify({rules,briefs,starter},null,2)],{type:'application/json'}))
