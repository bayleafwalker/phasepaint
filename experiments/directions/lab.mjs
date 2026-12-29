import {chanceHash as mix} from './chance.mjs'
import {LONGFORM_EVENT_CLOCKS,nextClockBoundary,previousClockBoundary} from './event-seek.mjs'
const $=id=>document.getElementById(id)
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
let active,run=!reduced,tick=0,request=0,prior=0
const notes={
  orchard:'A clear day in 384 ticks. Open The colour of a day above to change weather and separate the clocks.',
  water:'The texture supplies its own phase. Watch the quieter water between the breaking waves. The white lip of the surf stays put.',
  clouds:'Compare the violet cloud interiors against the original. Their lighting moves while the silhouette holds.',
  original:'The original lighthouse uses hand-selected motions. Compare its silhouettes and contrast with the two band-pass studies.',
  relit:'A model estimated normals once. The rock arch and lighthouse respond to the travelling light, but the sun and its reflection remain baked into the original paint.',
  dunes:'A diffuse light travels around a synthetic relief. Each pixel chooses an amplitude and a starting angle. The player receives no normals.',
  longform:'Seven clocks take about 97,714 years to repeat together. Busiest tick seeks to an instant when 503,619 pixels change. Step back one tick with the slider to compare.',
  bar:'Watch the edge at the same tick across all three settings. Two learned curves recover this bar exactly at 384 phases.'
}
function draw(){
  if(!active)return
  active.draw(tick)
  $('seek').value=tick
  $('status').textContent=active.name+' · tick '+tick.toLocaleString('en-GB')
}
async function loadStudy(){
  const id=++request,k=$('scene').value
  active=null
  $('status').textContent='Loading…'
  const path=k==='original'?'../blood-native/packs/demo.qfp.gz':k==='longform'?'../experiments/longform/demo.qfp.gz':'../experiments/directions/'+k+'.qfp.gz'
  $('download').href=path
  $('note').textContent=notes[k]||notes.bar
  try{
    const response=await fetch(path)
    if(!response.ok)throw Error('Missing study')
    const blob=await response.blob()
    if(id!==request)return
    const next=await painting(blob,$('view'),false)
    if(id!==request)return
    active=next
    draw()
  }catch(e){if(id===request)$('status').textContent=e.message}
}
function toggle(value){run=value;$('play').textContent=run?'Pause':'Play'}
function frame(now){
  if(run&&active&&now-prior>=1000/12){
    prior=now-(now-prior)%(1000/12)
    tick=tick>=Number($('seek').max)?Number($('seek').min):tick+1
    draw()
  }
  requestAnimationFrame(frame)
}
$('scene').onchange=()=>{
  tick=tick%384
  $('seek').min=0
  $('seek').max=$('scene').value==='longform'?1036800:383
  $('previous-event').hidden=$('next-event').hidden=$('scene').value!=='longform'
  loadStudy()
}
$('peak').onclick=()=>{
  toggle(false)
  $('scene').value='longform'
  $('previous-event').hidden=$('next-event').hidden=false
  tick=22651945407000
  $('seek').min=tick-192
  $('seek').max=tick+191
  loadStudy()
}
$('play').onclick=()=>toggle(!run)
function moveToBoundary(direction){
  toggle(false)
  const target=direction<0?previousClockBoundary(tick,LONGFORM_EVENT_CLOCKS):nextClockBoundary(tick,LONGFORM_EVENT_CLOCKS)
  if(target===null){$('status').textContent=direction<0?'No earlier clock boundary.':'No later clock boundary within the safe tick range.';return}
  tick=target
  $('seek').min=Math.max(0,tick-192)
  $('seek').max=Math.min(Number.MAX_SAFE_INTEGER,tick+191)
  draw()
}
$('previous-event').onclick=()=>moveToBoundary(-1)
$('next-event').onclick=()=>moveToBoundary(1)
$('seek').oninput=e=>{toggle(false);tick=Number(e.target.value);draw()}
toggle(run);loadStudy();requestAnimationFrame(frame)
// Section 5. Windows lit by a hash of (window, night).
;(() => {
  const canvas = document.getElementById('hcanvas'), ctx = canvas.getContext('2d')
  const read = document.getElementById('h-read')
  const houses = []
  let x = 14, id = 0
  while (x < 800) {
    const w = 48 + mix(id, 1) % 60, h = 70 + mix(id, 2) % 110
    houses.push({ x, w, h, id }); x += w + 6; id++
  }
  const tower = houses[Math.floor(houses.length * .7)]
  tower.h = 196
  let night = 0
  function draw() {
    ctx.fillStyle = '#0d1030'; ctx.fillRect(0, 0, 840, 240)
    for (let s = 0; s < 70; s++) { ctx.fillStyle = '#5a5fa8'; ctx.fillRect(mix(s, 7) % 840, mix(s, 8) % 110, 2, 2) }
    let lit = 0, total = 0
    for (const b of houses) {
      ctx.fillStyle = '#241f4d'; ctx.fillRect(b.x, 240 - b.h, b.w, b.h)
      let n = 0
      for (let wy = 240 - b.h + 12; wy < 226; wy += 18) for (let wx = b.x + 8; wx < b.x + b.w - 10; wx += 14) {
        const key = b.id * 64 + n++
        const on = mix(key, night) % 100 < 18 + mix(key, 0x51) % 40
        ctx.fillStyle = on ? '#ffd76a' : '#15143a'; ctx.fillRect(wx, wy, 8, 10)
        total++; lit += on
      }
    }
    const lamp = mix(0xBEAC, night) % 97 === 0
    ctx.fillStyle = '#241f4d'; ctx.fillRect(tower.x + tower.w / 2 - 5, 240 - tower.h - 16, 10, 16)
    ctx.fillStyle = lamp ? '#ff8f6b' : '#15143a'; ctx.fillRect(tower.x + tower.w / 2 - 3, 240 - tower.h - 13, 6, 6)
    if (lamp) { ctx.fillStyle = 'rgba(255,143,107,.25)'; ctx.fillRect(tower.x + tower.w / 2 - 12, 240 - tower.h - 22, 24, 24) }
    let wait = 1; while (wait <= 4096 && mix(0xBEAC, night + wait) % 97 !== 0) wait++
    read.textContent = 'Night ' + night.toLocaleString('en-GB') + '. ' + lit + ' of ' + total + ' windows lit. Tower lamp '
      + (lamp ? 'lit tonight.' : wait>4096 ? 'dark for at least 4096 nights.' : 'dark, next lit in ' + wait + ' night' + (wait > 1 ? 's.' : '.'))
  }
  document.getElementById('h-next').onclick = () => { night += 1; draw() }
  document.getElementById('h-year').onclick = () => { night += 365; draw() }
  document.getElementById('h-age').onclick = () => { night += 365250; draw() }
  document.getElementById('h-zero').onclick = () => { night = 0; draw() }
  draw()
})()

// Section 6. Two clock phases on an unrolled torus.
;(() => {
  const canvas = document.getElementById('tcanvas'), ctx = canvas.getContext('2d')
  const read = document.getElementById('t-read')
  const gcd = (a, b) => b ? gcd(b, a % b) : a
  let moving=!reduced
  const pause=()=>$('t-hold').textContent=moving?'Hold':'Play'
  $('t-hold').onclick=()=>{moving=!moving;pause()}
  pause()
  let pair = [96, 156], t = 0, last = 0
  function draw() {
    const [a, b] = pair, S = 300, lcm = a * b / gcd(a, b)
    ctx.fillStyle = '#0d1030'; ctx.fillRect(0, 0, S, S)
    ctx.strokeStyle = '#4fd6b9'; ctx.globalAlpha = .75; ctx.lineWidth = 1
    ctx.beginPath()
    for (let s = 0; s <= lcm; s++) {
      const px = (s % a) / a * S, py = S - (s % b) / b * S
      if (s % a === 0 || s % b === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py)
    }
    ctx.stroke(); ctx.globalAlpha = 1
    ctx.fillStyle = '#ffd76a'
    ctx.beginPath(); ctx.arc((t % a) / a * S, S - (t % b) / b * S, 4.5, 0, 7); ctx.fill()
    read.textContent = (b / gcd(a, b)) + ' distinct alignments. The pair repeats after ' + lcm.toLocaleString('en-GB')
      + ' ticks, ' + (lcm / 12 / 60).toFixed(1) + ' minutes.'
  }
  function loop(now) {
    if (moving && now - last > 1000 / 24) { t += 1; last = now; draw() }
    requestAnimationFrame(loop)
  }
  const pairs = { 't-ship': [96, 156], 't-find': [95, 158] }
  for (const id in pairs) document.getElementById(id).onclick = () => {
    pair = pairs[id]; t = 0
    for (const other in pairs) document.getElementById(other).setAttribute('aria-pressed', other === id)
    draw()
  }
  draw(); requestAnimationFrame(loop)
})()
