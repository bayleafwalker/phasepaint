import {$,node,button,link,modal,notify} from './common.mjs'
import {decodeView} from './time.mjs'
import {readAsset} from './media.mjs'
import {download,saveFile} from './publish.mjs'
import {clipRecording,readProject,writeProject} from './project.mjs'

let templates
const group=()=>node('div',null,'group')
const label=(text,input)=>{
  const l=node('label',text)
  l.append(input)
  return l
}
function picker(text,max,open,message){
  const input=node('input')
  input.type='file'
  input.accept='.json'
  input.onchange=async()=>{
    const file=input.files[0]
    if(!file)return
    input.value=''
    try{
      if(file.size>max)throw Error('File too large')
      const bytes=new Uint8Array(await file.arrayBuffer())
      if($('panel').open&&input.isConnected)open(bytes)
    }catch{message.textContent='Could not open this file. Your slides are unchanged.'}
  }
  return label(text,input)
}

export function compose(book,{index,position,show},open=false){
  if(index<0)return
  // Rebuild edited views only from the host's built-in templates. A deleted
  // slide can still be used as the model for another one.
  templates??=structuredClone(book.templates??book.slides)
  const slide=book.slides[index],work=book.works.find(w=>w.id===slide.work)
  const snapshot=decodeView(work,position.replace(/^p/,''))
  if(position.startsWith('p'))snapshot.vector.forEach(t=>{t[1]=false})
  const title=node('input')
  title.value=slide.title
  title.maxLength=80
  const caption=node('textarea')
  caption.dir=title.dir='auto'
  caption.rows=4
  caption.maxLength=420
  caption.value=slide.body
  const select=node('select')
  const template=()=>templates.find(s=>s.id===select.value)
  const chosen=()=>book.works.find(w=>w.id===template().work)
  for(const s of templates){
    const w=book.works.find(w=>w.id===s.work),selected=s.id===(slide.view??slide.id)
    const name=templates.filter(t=>t.work===s.work).length===1?w.title:w.title+' · '+s.chapter
    select.add(new Option(name,s.id,selected,selected))
  }
  const pin=node('input')
  pin.type='checkbox'
  pin.checked=true
  const capture=label('Keep this view and the individual clock settings',pin)
  capture.className='capture'
  const source=node('details'),summary=node('summary')
  const status=node('p')
  status.setAttribute('role','status')
  const station=book.works.find(w=>w.id==='station')
  const rack=station?.tracks[0]
  let waiting=slide.waiting,generation=0
  function redraw(){
    capture.hidden=chosen()!==work
    source.hidden=chosen()!==station
    if(!source.hidden)summary.textContent='Queue recording · '+(waiting??rack.values)[100]+' at 10 s'
  }
  select.onchange=()=>{generation++;redraw()}
  const examples=book.export.examples??RECORDINGS
  if(rack&&examples.once){
    function use(bytes){
      generation++
      try{
        const values=bytes?clipRecording(bytes,rack):rack.values
        const n=values[100]
        waiting=bytes?values:undefined
        status.textContent=n+' waiting at ten seconds. Check your caption before saving.'
        if(caption.value===slide.body||caption.value===caption.defaultValue){
          caption.defaultValue='At ten seconds, '+n+' '+(n===1?'letter is':'letters are')+' waiting. Each occupied slot holds one letter. Move the slider to inspect earlier samples.'
          caption.value=caption.defaultValue
        }
        redraw()
      }catch(error){
        status.textContent=error.message.startsWith('The rack')||error.message.startsWith('This recording')?
          error.message:'Choose an exported .queue.json recording. The previous data is still in place.'
      }
    }
    const choices=group()
    choices.append(button('Try one attempt',async()=>{
      const next=++generation
      try{
        const bytes=await readAsset(examples.once,document.baseURI)
        if(next===generation&&source.isConnected)use(bytes)
      }catch{if(next===generation)status.textContent='Example unavailable. Try a local file.'}
    },'switch'),button('Restore retries',()=>use(null),'jump'))
    const samples=node('p','Example files · ')
    for(const [id,name] of [['retries','Retries'],['once','One attempt']]){
      const source=examples[id]
      const a=link(name,source.data?'data:application/json;base64,'+source.data:source.path)
      a.download=name.replace(' ','-')+'.queue.json'
      samples.append(a,id==='retries'?' / ':'')
    }
    source.append(summary,node('p','This slide uses the first 11 seconds of the waiting count. The other columns and the file name stay out of exports.'),
      choices,picker('Open a queue recording',2000000,use,status),status,samples)
  }
  redraw()

  function copy(){
    if(!title.value.trim()){title.focus();return}
    const base={...template(),id:slide.id,view:select.value,title:title.value.trim(),body:caption.value.trim()}
    if(chosen()===work&&pin.checked)Object.assign(base,snapshot)
    if(chosen()===station&&waiting)base.waiting=waiting
    return base
  }
  function preview(i){
    book.changed=true
    // A public URL cannot recreate a private edit in this tab.
    if($('share'))$('share').hidden=true
    if($('painting'))$('painting').hidden=true
    $('brand').href='#'+book.slides[0].id
    $('panel').close()
    history.replaceState(null,'','#'+book.slides[i].id)
    show(i)
  }
  function apply(duplicate){
    const draft=copy()
    if(!draft)return
    if(duplicate){
      let n=1
      while(book.slides.some(s=>s.id==='view-'+n))n++
      draft.id='view-'+n
      book.slides.splice(index+1,0,draft)
    }else book.slides[index]=draft
    preview(index+Number(duplicate))
  }
  const actions=group(),manage=group()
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
  const saveAs=(name,type)=>button(name,async()=>{
    const draft=copy()
    if(!draft)return
    // Apply the edit once, up front. A slow export must never overwrite
    // another edit, reorder or deletion made while its assets are loading.
    book.slides[index]=draft
    const snapshot=structuredClone(book)
    preview(index)
    try{
      if(type==='project'){
        saveFile(new Blob([writeProject(snapshot)],{type:'application/json'}),'Talk.phasepaint.json')
        return notify('Project saved. Use Open project to edit it again.')
      }
      await download(snapshot,null,null,type==='zip')
      notify(type==='zip'?'Extract the folder on a static web host.':'Downloaded a standalone talk.')
    }catch{notify('Download failed. Your edits are still in this tab.')}
  },type==='project'?'primary':'switch')
  const exports=group()
  exports.append(saveAs('Save project','project'),saveAs('Offline HTML','html'),saveAs('Website ZIP','zip'))
  const message=node('p')
  message.setAttribute('role','status')
  const reopen=picker('Open a saved project',256*1024,bytes=>{
    const slides=readProject(bytes,templates,book.works)
    const replace=button('Open '+slides.length+' slides',()=>{
      book.slides=slides
      preview(0)
    },'primary')
    message.replaceChildren('This will replace the slides in this tab. ',replace)
  },message)
  if(open)return modal('Open project',
    node('p','Choose a .phasepaint.json file. It brings your slide text, order, recordings and clock settings back to these paintings.'),
    reopen,message)
  modal('Edit slide '+(index+1)+' of '+book.slides.length,
    label('Painting and controls',select),label('Heading',title),label('Caption',caption),
    capture,source,actions,manage,
    node('p','Preview to set the clocks. Save a project to edit again, or share a reader as a single file or a website.'),exports)
}
