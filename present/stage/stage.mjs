import {projector} from './projector.mjs'
import {$,node,link,button,modal,notify,connect,parts,cover,showArt,status} from './common.mjs'

const book=JSON.parse($('book').textContent)
const canvas=document.querySelector('canvas')
let index=-1,target=-1,updates=[],currentView,lastFrame
const stage=projector(book,canvas,(work,frame,view,paused,refresh)=>{
  lastFrame=frame
  showArt(canvas,work,paused,frame)
  if(currentView!==view){
    currentView=view
    setup(work,view)
  }
  for(const update of updates)update(frame,paused)
  if(refresh)paintingLink()
})
const fragment=()=>currentView.id+'/'+stage.position()
const group=()=>node('div',null,'group')
const cycle=(at,hz)=>(at/hz).toFixed(1)+' s'

function control(work,item){
  const {tracks}=item
  const track=work.tracks[tracks[0]]
  const name=item.name??track.name
  const block=node('div',null,'control')
  const row=group()
  let playing=false
  const toggle=button('',()=>{
    stage.set(tracks,null,!playing)
  },'drive')
  const value=node('span',null,'reading')
  const range=node('input')
  range.type='range'
  range.min=0
  range.max=track.max
  range.setAttribute('aria-label',name+' position')
  range.oninput=()=>stage.set(tracks,+range.value,false)
  row.append(toggle,value)
  block.append(row,range)
  if(item.cue!=null)block.append(button(item.cueLabel,()=>stage.set(tracks,item.cue,false),'jump'))
  updates.push(({state,events,phases,words},paused)=>{
    const [at,running]=state[tracks[0]]
    playing=running&&!paused
    let verb=playing?'Hold':at===track.max&&track.finite?'Replay':'Run'
    let label=verb+' '+name.toLowerCase()
    if(!playing&&item.startLabel&&at===item.cue)label=item.startLabel
    if(!playing&&track.values&&at===0)label='Play recording'
    if(!playing&&track.values&&at===item.cue)label=phases[tracks[0]][0]?'Watch it drain':'Run queue'
    if(track.marks&&tracks.length===1)label=(playing?'Hold ':'Play ')+name.replace('Recovery at ','')
    if(toggle.textContent!==label){
      toggle.textContent=label
      toggle.classList.toggle('running',playing)
      toggle.title=playing?'Pause '+name:'Play '+name
    }
    let text=cycle(at,track.rate)
    if(track.values)text+=' · '+phases[tracks[0]][0]+' '+track.unit
    if(track.marks){
      text=track.marks.findLast(([pose])=>pose<=at)?.[1]??''
      if(tracks.length===1&&events.includes(track.event))text=track.result
    }
    if(value.textContent!==text)value.textContent=text
    if(+range.value!==at)range.value=at
    const spoken=track.values?text:[text,...tracks.map(i=>words[i])].filter(Boolean).join(' ')
    if(range.getAttribute('aria-valuetext')!==spoken)range.setAttribute('aria-valuetext',spoken)
  })
  return block
}

function paintingLink(){
  const a=$('painting')
  if(a&&currentView)a.href='painting/#'+currentView.work+'/'+stage.position()+'/'+currentView.id
}
for(const name of ['focus','pointerdown','contextmenu','click'])$('painting')?.addEventListener(name,paintingLink)

async function save(studio=false){
  if(!AUTHORING||!book.export||!currentView)return
  try{
    const snapshot=structuredClone(book),id=currentView.id,position=stage.position()
    const templates=studio?JSON.parse($('book').textContent).slides:undefined
    notify('Preparing the paintings and player…')
    const {download}=await import('./publish.mjs')
    await download(snapshot,id,position,false,templates)
    notify(studio?'Saved the editor with the paintings.':'Saved the talk with its player.')
  }catch{notify('Could not load all the files. Try saving again.')}
}

function setup(work,slide){
  index=book.slides.indexOf(slide)
  target=index
  updates=[]
  describe(slide)
  $('actions').replaceChildren()
  $('actions').classList.toggle('many',slide.controls.length>1)
  if(slide.switchInk){
    const swap=button('',()=>stage.ink(1-stage.current().ink),'switch')
    updates.push(({ink})=>{
      const text=ink?work.ink.off:work.ink.on
      if(swap.textContent!==text)swap.textContent=text
    })
    $('actions').append(swap)
  }
  for(const item of slide.controls)$('actions').append(control(work,item))
  if(slide.finish){
    if(AUTHORING&&book.export)$('actions').append(button('Save offline',()=>save(),'primary'))
    $('actions').append(button('Inside the talk',inside,'jump'))
  }
  $('count').textContent=(index+1)+' / '+book.slides.length
  $('prev').disabled=index===0
  const last=index===book.slides.length-1
  $('next').firstChild.data=last?'Again ':'Next '
  $('next').title=last?'Start again':'Next slide (right arrow)'
  $('route').replaceChildren(...book.slides.map((s,i)=>{
    const btn=button('',()=>navigate(i))
    btn.setAttribute('aria-label','Slide '+(i+1)+', '+s.chapter)
    btn.title=s.title
    btn.className=i<index?'done':''
    if(index===i)btn.setAttribute('aria-current','step')
    return btn
  }))
  if(scrollY>0)window.scrollTo(0,0)
}

function describe(slide){
  $('chapter').textContent=slide.chapter
  $('heading').textContent=slide.title
  $('body').textContent=slide.body
  document.title=slide.title+' · Phasepaint Present'
}
async function show(i,saved){
  const slide=book.slides[i]
  target=i
  if(!stage.active){
    describe(slide)
    cover(book.works.find(w=>w.id===slide.work))
  }
  status(true)
  try{
    if(await stage.show(slide,saved))status(false)
  }catch{
    status(false,true)
  }
}
function route(){
  const {id,saved}=parts()
  const i=book.slides.findIndex(s=>s.id===id)
  const initial=book.initial
  if(i>=0)show(i,saved)
  else if(initial&&!id&&book.slides.some(s=>s.id===initial.id))show(book.slides.findIndex(s=>s.id===initial.id),initial.saved)
  else show(0)
}
function navigate(i){
  if(i<0||i>=book.slides.length)return
  const hash='#'+book.slides[i].id
  if(location.hash===hash)show(i)
  else location.hash=hash
}
$('retry').onclick=route
$('next').onclick=()=>navigate((target+1)%book.slides.length)
$('prev').onclick=()=>navigate(target-1)
$('chapters').onclick=()=>{
  modal('Slides',...book.slides.map((s,i)=>{
    const row=button('',()=>{$('panel').close();navigate(i)},'list')
    const heading=node('strong',s.title)
    heading.dir='auto'
    row.append(node('span',String(i+1)),heading)
    if(i===index)row.setAttribute('aria-current','step')
    return row
  }),button('Inside the talk',inside,'jump'))
}

// The exact inputs of the frame on screen when the dialog opened. Reading
// the host clock again here could land on a different sample.
function inspectFrame({work,player},{phases,ink}){
  const detail=node('details',null,'snapshot')
  const rows=node('dl')
  // Query only on inspection. Ordinary playback needs no per-layer copies.
  const {poses,events}=player.evaluate(phases)
  for(const [i,[n,d]] of phases.entries()){
    const label=node('dt',work.tracks[i].name)
    const choices=new Set()
    player.layers.forEach((layer,j)=>{
      if(layer.clock===i)choices.add(poses[j]+' of '+layer.poses)
    })
    if(choices.size)label.append(node('small','Pose '+[...choices].join(' · ')))
    rows.append(label,node('dd',n+' / '+d))
  }
  rows.append(node('dt','Active events'),node('dd',events.join(', ')||'None'))
  if(work.ink)rows.append(node('dt',work.ink.name),node('dd',ink?'Off':'On'))
  detail.append(node('summary','Inspect this frame · '+work.title),
    node('p','Each fraction shows where a clock was when you opened this panel. Lifeblood uses it to select poses and test for active events. Layers can have different pose counts. The first pose is 0.'),
    rows,node('h3','Phaseblood · WebAssembly'),
    node('p','Phaseblood draws the layers in order using the selected inks. Change a slider and reopen this panel to compare frames.'))
  return detail
}

function inside(){
  const format=n=>n.toLocaleString('en-US')+' B'
  const files=node('dl')
  const entries=[{title:'Drawing engine · WebAssembly',program:book.engine},...book.works]
  for(const item of entries){
    const asset=item.program
    const name=asset.path&&!asset.data?link(item.title,asset.path):node('span',item.title)
    if(name.href)name.download=asset.path.split('/').pop()
    const label=node('dt')
    label.append(name)
    files.append(label,node('dd',format(asset.size)))
  }
  const actions=group()
  actions.append(button('Handout',async()=>{
    $('panel').close()
    try{
      const {handout}=await import('./handout.mjs')
      await handout(book,stage)
    }catch{notify('Could not load all the paintings for the handout.')}
  },'switch'))
  if(AUTHORING&&book.export){
    actions.append(button('Save offline',()=>{$('panel').close();save()},'primary'))
    const edit=async open=>{
      try{
        const view={index,position:stage.position(),show}
        const current=$('panelBody').firstChild
        const {compose}=await import('./compose.mjs')
        if($('panel').open&&current===$('panelBody').firstChild)compose(book,view,open)
      }catch{$('panel').close();notify('Could not open the slide editor.')}
    }
    actions.append(button(book.changed?'Edit this slide':'Make a copy',()=>edit(false),'switch'),
      button('Open project',()=>edit(true),'switch'))
    if(book.export.workshop)actions.append(button('Get offline editor',()=>{$('panel').close();save(true)},'jump'))
  }
  const sources=node('p')
  sources.append(link('Engine architecture','https://github.com/bayleafwalker/phasepaint/blob/main/ARCHITECTURE.md'),
    ' · ',link('Source and measurements','https://github.com/bayleafwalker/phasepaint/tree/main/present/stage/'),
    ' · ',link('The queue study','https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/'))
  if(book.changed)for(const a of sources.querySelectorAll('a')){
    a.target='_blank'
    a.rel='noopener'
  }
  modal('Inside the talk',
    node('p','Phasepaint Present directs the same scenes you can open in Phasepaint Player. A slide chooses where to look and which clocks to run. The drawing stays the same.'),
    ...(stage.active&&lastFrame?[inspectFrame(stage.active,lastFrame)]:[]),
    files,node('p','These are file sizes for the engine and compressed paintings. The slide text, controls and browser code add to the download.'),
    node('p',book.export?book.engine.data?'You can edit, print and publish from this file while disconnected. Save a project to keep your changes.':
      'Save offline keeps the talk and player in one HTML file. Make a copy to edit here, or take the editor with you.':
      book.engine.data?'The paintings and player travel inside this file.':'The paintings and player sit alongside this page.'),
    actions,sources)
}
$('inside').onclick=inside
connect(stage,fragment,e=>{
  const steps={ArrowLeft:target-1,PageUp:target-1,ArrowRight:target+1,PageDown:target+1,Home:0,End:book.slides.length-1}
  if(Object.hasOwn(steps,e.key)){
    e.preventDefault()
    navigate(steps[e.key])
  }
})
let swipe
canvas.addEventListener('pointerdown',e=>{if(e.isPrimary)swipe=[e.clientX,e.clientY]})
canvas.addEventListener('pointercancel',()=>{swipe=null})
canvas.addEventListener('pointerup',e=>{
  if(!swipe||!e.isPrimary)return
  const dx=e.clientX-swipe[0],dy=e.clientY-swipe[1]
  swipe=null
  if(Math.abs(dx)>50&&Math.abs(dx)>2*Math.abs(dy))navigate(target-Math.sign(dx))
})
window.addEventListener('hashchange',route)
route()
