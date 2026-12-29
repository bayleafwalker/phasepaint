import {wavePlate,bellPlate} from './art.mjs'
import {common} from './figures.mjs'
import {briefs,rules,starter} from './briefs.mjs'
const $=id=>document.getElementById(id)
const wave=$('wave').getContext('2d'),bells=$('bells').getContext('2d')
function draw(){
  const s=Number($('slope').value),t=Number($('phase').value)
  wavePlate(wave,s,t)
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
  bellPlate(bells,a,b,t)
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
