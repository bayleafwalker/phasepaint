export const $=id=>document.getElementById(id)
export function node(tag,text,className){
  const n=document.createElement(tag)
  if(text!=null)n.textContent=text
  if(className)n.className=className
  return n
}
export function button(text,click,className){
  const n=node('button',text,className)
  n.type='button'
  n.addEventListener('click',click)
  return n
}
export function link(text,href,className){
  const n=node('a',text,className)
  n.href=href
  return n
}
export function modal(title,...content){
  $('dialogTitle').textContent=title
  $('panelBody').replaceChildren(...content)
  if(!$('panel').open)$('panel').showModal()
  $('panel').scrollTop=0
}
let hide
export function notify(message){
  clearTimeout(hide)
  $('notice').textContent=message
  $('notice').hidden=false
  hide=setTimeout(()=>$('notice').hidden=true,2400)
}
export function cover(work,base=''){
  const image=$('poster')
  if(work.poster){
    image.alt=work.alt
    image.src=base+work.poster
    image.hidden=false
  }
  $('credit').textContent=work.title
}
export function showArt(canvas,work,paused,{state,alt}){
  if(canvas.getAttribute('aria-label')!==alt)canvas.setAttribute('aria-label',alt)
  if(canvas.hidden||canvas.dataset.work!==work.id){
    $('poster').hidden=true
    canvas.hidden=false
    canvas.dataset.work=work.id
    $('credit').textContent=work.title+'  ·  '+work.width+' × '+work.height
  }
  const idle=state.every(([,running])=>!running)
  const action=idle?'Play all':paused?'Resume':'Pause all'
  const toggle=$('pause')
  if(toggle.title!==action+' motion (space)'){
    toggle.querySelector('span').textContent=action
    toggle.setAttribute('aria-label',action+' motion')
    toggle.title=action+' motion (space)'
    toggle.classList.toggle('paused',paused||idle)
  }
}
export function connect(stage,fragment,arrows){
  const {documentElement:root}=document
  $('pause').onclick=()=>{
    const vector=stage.active&&stage.current().vector
    if(vector&&vector.every(([,running])=>!running))stage.set(vector.map((_,i)=>i),null,true)
    else stage.pause(!stage.paused)
  }
  $('full').hidden=!document.fullscreenEnabled
  $('full').onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen()
      else await root.requestFullscreen()
    }catch{notify('Fullscreen is unavailable in this window.')}
  }
  document.addEventListener('fullscreenchange',()=>{
    $('full').title=document.fullscreenElement?'Leave fullscreen':'Enter fullscreen'
    $('full').setAttribute('aria-label',$('full').title)
  })
  if($('share'))$('share').onclick=async()=>{
    if(!stage.active)return
    const url=new URL(location.href)
    url.hash=fragment()
    try{
      await navigator.clipboard.writeText(url.href)
      notify('Link copied with this view and its clock settings.')
    }catch{
      const field=node('input')
      field.value=url.href
      field.readOnly=true
      field.setAttribute('aria-label','View link')
      modal('Copy this link',field)
      field.select()
    }
  }
  document.addEventListener('keydown',e=>{
    if($('panel').open||$('handout')||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
       e.target.closest('input, textarea, select, [contenteditable]'))return
    if(e.key===' '&&!e.target.closest('button,a')){
      e.preventDefault()
      $('pause').click()
    }else if(e.key==='f')$('full').click()
    else if(arrows)arrows(e)
  })
}
export function parts(){
  const [id,saved]=location.hash.slice(1).split('/')
  return {id,saved}
}
export function status(busy,failed=false){
  document.querySelector('main').setAttribute('aria-busy',String(busy))
  $('fail').hidden=!failed
}
