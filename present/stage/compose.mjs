import {$,node,button,modal,notify} from './common.mjs'
import {decodeView} from './time.mjs'
import {download} from './publish.mjs'

let nextId=0
export function compose(book,{index,position,show}){
  if(index<0)return
  const slide=book.slides[index],work=book.works.find(w=>w.id===slide.work)
  const snapshot=decodeView(work,position.replace(/^p/,''))
  if(position.startsWith('p'))snapshot.vector.forEach(t=>{t[1]=false})
  const label=(title,input)=>{
    const l=node('label',title)
    l.append(input)
    return l
  }
  const title=node('input')
  title.value=slide.title
  title.maxLength=80
  const caption=node('textarea')
  caption.rows=4
  caption.maxLength=420
  caption.value=slide.body
  const select=node('select')
  for(const w of book.works)select.add(new Option(w.title,w.id,false,w===work))
  const pin=node('input')
  pin.type='checkbox'
  pin.checked=true
  const capture=label('Keep this view and the individual clock settings',pin)
  capture.className='capture'
  select.onchange=()=>{capture.hidden=select.value!==work.id}
  const actions=node('div',null,'group')
  const manage=node('div',null,'group')
  function copy(){
    if(!title.value.trim()){title.focus();return}
    const changed=select.value!==work.id
    const base=changed?{id:slide.id,chapter:book.works.find(w=>w.id===select.value).title,
      work:select.value,controls:[{tracks:[0]}]}:{...slide}
    base.title=title.value.trim()
    base.body=caption.value.trim()
    if(!changed){
      delete base.ink
      delete base.vector
      if(pin.checked)Object.assign(base,snapshot)
    }
    return base
  }
  function preview(i){
    book.changed=true
    // A public URL cannot recreate a private edit in this tab.
    $('share').hidden=true
    $('painting').hidden=true
    $('brand').href='#'+book.slides[0].id
    $('panel').close()
    history.replaceState(null,'','#'+book.slides[i].id)
    show(i)
  }
  function apply(duplicate){
    const draft=copy()
    if(!draft)return
    if(duplicate){
      draft.id='view-'+(++nextId)
      book.slides.splice(index+1,0,draft)
    }else book.slides[index]=draft
    preview(index+Number(duplicate))
  }
  actions.append(button('Preview',()=>apply(false),'primary'))
  const add=button('Add as next slide',()=>apply(true),'switch')
  add.disabled=book.slides.length>=64
  actions.append(add)
  for(const [text,delta] of [['Move earlier',-1],['Move later',1]]){
    const move=button(text,()=>{
      const draft=copy()
      if(!draft)return
      book.slides.splice(index,1)
      book.slides.splice(index+delta,0,draft)
      preview(index+delta)
    },'jump')
    move.disabled=!book.slides[index+delta]
    manage.append(move)
  }
  const drop=button('Remove slide',()=>{
    book.slides.splice(index,1)
    preview(Math.min(index,book.slides.length-1))
  },'jump')
  drop.disabled=book.slides.length===1
  manage.append(drop)
  const saveAs=folder=>button(folder?'Website ZIP':'Offline HTML',async()=>{
    const draft=copy()
    if(!draft)return
    // Apply the edit once, up front. A slow export must never overwrite
    // another edit, reorder or deletion made while its assets are loading.
    book.slides[index]=draft
    const snapshot=structuredClone(book)
    preview(index)
    try{
      await download(snapshot,null,null,folder)
      notify(folder?'Extract the folder on a static web host.':'Downloaded a standalone talk.')
    }catch{notify('Download failed. Your edits are still in this tab.')}
  },folder?'switch':'primary')
  const exports=node('div',null,'group')
  exports.append(saveAs(false),saveAs(true))
  modal('Edit slide '+(index+1)+' of '+book.slides.length,
    label('Painting',select),label('Heading',title),label('Caption',caption),
    capture,actions,manage,
    node('p','Edits stay in this tab. Preview to set the clocks, then return here to keep that view. Save a single file or unzip the website onto a static host.'),exports)
}
