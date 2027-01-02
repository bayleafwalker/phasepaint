import {openPainting,demo,resolve} from '../light/light.mjs'
import {studio} from '../../experiments/living/shell/shell.mjs'
import {weathers,minuteOf,fixedMinute,paintedWeather,forecastUrl} from './sky.mjs'

const $=id=>document.getElementById(id),query=new URLSearchParams(location.search)
const living=new URL('../../experiments/living/',import.meta.url)
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:false})
const still=matchMedia('(prefers-reduced-motion: reduce)'),fixed=fixedMinute(query.get('time'))
// Where to look when a tall screen shows only part of the painting.
const focus={'north-mole':'80% 50%','reed-light':'40% 50%'}
const fetched=async path=>{
  const r=await fetch(new URL(path,living))
  if(!r.ok)throw Error('This painting could not be loaded. Check your connection and reload.')
  return r
}
const wasm=fetched('lifeblood/life.wasm').then(r=>r.arrayBuffer())
const collection=fetched('collection.living').then(r=>r.json())
let pack,light,frame,shown='',target='clear',serial=0,refresh=0
const say=text=>{$('notice').textContent=text}

async function load(id){
  const turn=++serial
  const {pack:next}=await openPainting(await wasm,await (await fetched('lifeblood/programs/'+id+'.qfp.gz')).blob())
  const scene=(await collection).entries.find(e=>e.scene.id===id).scene
  if(turn!==serial)return
  pack=next
  light=demo(pack,scene.layers.map(l=>l.id))
  light.weather=target;light.strength=1
  canvas.width=pack.width;canvas.height=pack.height
  canvas.style.objectPosition=focus[id]
  frame=ctx.createImageData(pack.width,pack.height)
  shown=''
  draw()
}
function draw(){
  if(!pack)return
  const now=new Date()
  light.minute=fixed??minuteOf(now)
  light.sample=String(still.matches?0:Math.floor(now.getTime()*pack.hz/1000))
  light.shimmer=still.matches?0:Math.floor(now.getTime()/2)%4096
  // Weather fades out to clear before the next one fades in.
  if(still.matches){light.weather=target;light.strength=1}
  else if(light.weather!==target){
    light.strength=Math.max(0,light.strength-.01)
    if(!light.strength)light.weather=target
  }else light.strength=Math.min(1,light.strength+.01)
  light.strength=Math.round(light.strength*100)/100
  const palette=resolve(pack,light),owners=pack.owners(BigInt(light.sample)),data=new Uint32Array(frame.data.buffer)
  const inks=palette.map(({bytes:[r,g,b]})=>(r|g<<8|b<<16|0xff000000)>>>0)
  for(let i=0;i<owners.length;i++)data[i]=inks[owners[i]]
  ctx.putImageData(frame,0,0)
  const time=String(Math.floor(light.minute/60)).padStart(2,'0')+':'+String(light.minute%60).padStart(2,'0')
  if(time!==shown)$('time').textContent=shown=time
}
// Twelve pictures a second suits held poses and lets a laptop rest.
let timer
function run(){
  clearInterval(timer)
  if(document.hidden)return
  draw()
  timer=setInterval(draw,still.matches?10000:1000/12)
}
document.addEventListener('visibilitychange',run)
still.addEventListener('change',run)

const position=()=>new Promise((done,fail)=>navigator.geolocation?
  navigator.geolocation.getCurrentPosition(p=>done(p.coords),()=>fail(Error('Your location was not shared, so the weather stays as it is.')),{maximumAge:3600000,timeout:20000}):
  fail(Error('This browser cannot share a location.')))
async function local(turn){
  try{
    say('Your browser will ask for your location. Ambient sends it to Open-Meteo, rounded to about 11 km, and nowhere else.')
    const {latitude,longitude}=await position()
    const r=await fetch(forecastUrl(latitude,longitude),{referrerPolicy:'no-referrer',credentials:'omit'})
    if(!r.ok)throw Error('The forecast is unavailable. Trying again within the hour.')
    const next=paintedWeather((await r.json()).current?.weather_code)
    if(turn===refresh){target=next;say('Weather from Open-Meteo: '+$('weather').querySelector('[value='+next+']').textContent.toLowerCase()+'.')}
  }catch(e){if(turn===refresh)say(e instanceof TypeError?'The forecast is unavailable. Trying again within the hour.':e.message)}
}
let hourly
function choose(value){
  clearInterval(hourly)
  const turn=++refresh
  say('')
  if(value!=='local'){target=value;return}
  local(turn)
  hourly=setInterval(()=>local(turn),3600000)
}
$('weather').onchange=()=>choose($('weather').value)
$('scene').onchange=()=>load($('scene').value).catch(e=>say(e.message))
if(!document.documentElement.requestFullscreen)$('full').hidden=true
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>say('Full screen is not available here.'))
document.onfullscreenchange=()=>{$('full').textContent=document.fullscreenElement?'Leave full screen':'Full screen'}

let idle
function wake(){
  document.documentElement.classList.remove('idle')
  clearTimeout(idle)
  idle=setTimeout(()=>document.documentElement.classList.add('idle'),4000)
}
for(const type of ['pointermove','pointerdown','keydown'])addEventListener(type,wake)
studio('ambient')
if(query.has('clean'))document.documentElement.classList.add('clean')
if(weathers.includes(query.get('weather')))$('weather').value=target=query.get('weather')
if(Object.hasOwn(focus,query.get('scene')??''))$('scene').value=query.get('scene')
wake()
try{await load($('scene').value);run()}catch(e){say(e.message)}
