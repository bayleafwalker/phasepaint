// The bar shared by the Studio tools, and the habits they share: undo keys
// and a warning before unsaved work is lost. Import it and call studio(name).
const root=new URL('../../../',import.meta.url)
export const tools={
  editor:['Scene editor','experiments/living/'],
  joints:['Joints','experiments/living/rig/'],
  light:['Light desk','studio/light/'],
  remix:['Remix','studio/remix/'],
  ambient:['Ambient','studio/ambient/'],
  player:['Player','web/']
}
export const toolUrl=name=>new URL(tools[name][1],root)

export function studio(current,{undo,redo,unsaved}={}){
  const link=document.createElement('link')
  link.rel='stylesheet'
  link.href=new URL('shell.css',import.meta.url)
  const bar=document.createElement('nav'),brand=document.createElement('strong')
  bar.className='studio-bar'
  bar.setAttribute('aria-label','Studio tools')
  brand.textContent='Phasepaint Studio'
  bar.append(brand,...Object.entries(tools).map(([name,[title]])=>{
    const a=document.createElement('a')
    a.textContent=title
    a.href=toolUrl(name)
    if(name===current)a.setAttribute('aria-current','page')
    return a
  }))
  document.head.append(link)
  // Some tools centre a narrow body, so the bar sits outside it.
  document.documentElement.insertBefore(bar,document.body)
  if(undo)addEventListener('keydown',e=>{
    const key=e.key.toLowerCase()
    if(!(e.ctrlKey||e.metaKey)||e.altKey||(key!=='z'&&key!=='y'))return
    // Text fields keep their own undo.
    if(e.target.closest?.('textarea,dialog,input:not([type=range],[type=checkbox],[type=color])'))return
    e.preventDefault()
    ;(key==='y'||e.shiftKey?redo:undo)()
  })
  if(unsaved)addEventListener('beforeunload',e=>{
    if(!unsaved())return
    e.preventDefault()
    e.returnValue=true
  })
}
