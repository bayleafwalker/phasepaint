import {openHarbour} from './harbour.mjs'

const rooms={
  talvisatama:{
    title:'What if the ferry never came?', left:'Ferry runs', right:'Cancelled',
    start:138000, divider:50,
    markers:[
      [119999,'Before the ferry','The pier light and the snow are the same in both histories.'],
      [138000,'Wake','The ferry has passed out of view. Its wake reaches the water below the beacon.'],
      [156000,'Last ripples','The disturbance has moved across the harbour, towards the waiting room.'],
      [200000,'Still water','The pictures match again. In one history the waiting room will close earlier.'],
      [690000,'Windows','After the departure the windows go dark. If the ferry was cancelled, the watch continues.']
    ]},
  kipinakoski:{
    title:'What if nobody tended the fire?', left:'Tended', right:'Unattended',
    start:690000, divider:74,
    markers:[
      [449999,'Before the log','The fire is the same in both histories, just before a log can be added.'],
      [475000,'New log','A fresh log has caught in the tended fire. The falls keep flowing at the same rate.'],
      [690000,'Kettle','The unattended fire has fallen to embers. Compare the light on the kettle.'],
      [810000,'Low embers','The light fades differently on the near bank.'],
      [937000,'Rekindled','Both fires are burning brightly again.']
    ]}
}

const get=id=>document.getElementById(id)
const group=[...document.querySelectorAll('[data-room]')]
const context=id=>get(id).getContext('2d',{alpha:false})
const left=context('left'), right=context('right'), diff=context('diff')
const stage=document.querySelector('.stage')
const number=new Intl.NumberFormat('en')
const format=ms=>[Math.floor(ms/60000),Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')

let room, edition, sample, first, second, difference, markers=[]
let playing=false, animation=0, anchor=0, began=0, marked=false, generation=0

function divider(value) {
  get('split').value=value
  stage.style.setProperty('--at',value+'%')
  get('split').setAttribute('aria-valuetext',value+'% '+edition.left+', '+(100-value)+'% '+edition.right)
  document.querySelector('.seam').hidden=marked || value===0 || value===100
  for (const [id,at] of [['first',100],['middle',edition.divider],['second',0]])
    get(id).setAttribute('aria-pressed',String(!marked && value===at))
}

function highlight(show) {
  marked=show
  get('mark').setAttribute('aria-pressed',String(show))
  get('diff').hidden=!show
  get('split').disabled=show
  divider(Number(get('split').value))
}

function compare() {
  const a=new Uint32Array(first.data.buffer), b=new Uint32Array(second.data.buffer)
  const dst=new Uint32Array(difference.data.buffer)
  let count=0
  for (let i=0; i<a.length; i++) {
    if (a[i]!==b[i]) {
      dst[i]=0xff89cbff
      count++
    } else dst[i]=0xff000000|((a[i]>>>2)&0x3f3f3f)
  }
  get('count').textContent=count ? number.format(count)+' pixels differ' : 'Identical pixels'
  diff.putImageData(difference,0,0)
}

function render(ms) {
  sample=ms
  // The reader lends one frame. Preserve the first history before drawing the second.
  first.data.set(room.draw(ms,room.branches[0]))
  second.data.set(room.draw(ms,room.branches[1]))
  left.putImageData(first,0,0)
  right.putImageData(second,0,0)
  get('seek').value=ms
  get('clock').textContent=format(ms)
  get('seek').setAttribute('aria-valuetext',format(ms))
  if (!playing) compare()
  const active=edition.markers.findIndex(([when])=>when===ms)
  markers.forEach((button,i)=>button.setAttribute('aria-pressed',String(active===i)))
  const text=active<0 ? 'Left · '+edition.left+'     /     Right · '+edition.right : edition.markers[active][2]
  if (get('description').textContent!==text) get('description').textContent=text
}

function playFrame(now) {
  if (!playing) return
  const ms=Math.floor(Math.max(began,now)-anchor)%room.durationMs
  if (Math.floor(ms*24/1000)!==Math.floor(sample*24/1000)) render(ms)
  animation=requestAnimationFrame(playFrame)
}

function pause() {
  cancelAnimationFrame(animation)
  get('play').textContent='Play'
  get('mark').disabled=false
  if (playing) {
    playing=false
    compare()
  }
}

function jump(ms) {
  pause()
  render(ms)
}

function play() {
  if (playing) { pause(); return }
  highlight(false)
  playing=true
  get('mark').disabled=true
  get('play').textContent='Pause'
  get('count').textContent='Pause to compare'
  began=performance.now()
  anchor=began-sample
  animation=requestAnimationFrame(playFrame)
}

async function select(name) {
  if (edition===rooms[name] && get('message').hidden) return
  const version=++generation
  pause()
  get('warning').textContent=''
  const message=get('message')
  message.textContent='Opening '+(name==='talvisatama'?'the harbour':'the falls')+'…'
  message.hidden=false
  for (const el of document.querySelectorAll('input,button:not([data-room])')) el.disabled=true
  try {
    const next=await openHarbour(name)
    if (generation!==version) return
    room=next
    edition=rooms[name]
    for (const button of group) button.setAttribute('aria-pressed',String(button.dataset.room===name))
    document.querySelector('h1').textContent=edition.title
    get('lead').textContent=edition.left+' on the left, '+edition.right.toLowerCase()+' on the right. Drag the divider to compare.'
    get('first').textContent=edition.left
    get('second').textContent=edition.right
    first=left.createImageData(room.width,room.height)
    second=right.createImageData(room.width,room.height)
    difference=diff.createImageData(room.width,room.height)
    markers=edition.markers.map(([time,label])=>{
      const button=document.createElement('button')
      button.textContent=format(time)+' · '+label
      button.onclick=()=>jump(time)
      return button
    })
    get('markers').replaceChildren(...markers)
    get('split').value=edition.divider
    highlight(false)
    render(edition.start)
    for (const el of document.querySelectorAll('input,button')) el.disabled=false
    message.hidden=true
  } catch (error) {
    if (generation!==version) return
    const feedback='This painting could not open. '+error.message+'. Select a painting to retry.'
    if (!room) {
      message.textContent=feedback
      return
    }
    // A missing second pack must leave the loaded painting usable offline.
    message.hidden=true
    get('warning').textContent=feedback
    for (const el of document.querySelectorAll('input,button')) el.disabled=false
    highlight(marked)
  }
}

get('play').onclick=play
get('seek').oninput=e=>jump(Number(e.target.value))
get('seek').onkeydown=event=>{
  if (event.key!=='ArrowLeft' && event.key!=='ArrowRight') return
  event.preventDefault()
  const step=(event.shiftKey ? 1 : 1000)*(event.key==='ArrowLeft'?-1:1)
  jump(Math.min(room.durationMs-1,Math.max(0,sample+step)))
}
get('mark').onclick=()=>highlight(!marked)
get('split').oninput=e=>divider(Number(e.target.value))
for (const [id,value] of [['first',100],['middle',50],['second',0]]) {
  get(id).onclick=()=>{ highlight(false); divider(id==='middle'?edition.divider:value) }
}
for (const button of group) button.onclick=()=>select(button.dataset.room)
document.addEventListener('visibilitychange',()=>{ if (document.hidden && playing) pause() })
select('talvisatama')
