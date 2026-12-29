// This module is inlined with shots.mjs by camera.py. It uses no storage.
function directShot({spec,read,show,stop,template}){
  let line=null,at=0,selected=0,handle=null,request=0
  const undo=[],redo=[]
  const menu=$('keys'),scrub=$('playhead'),seek=$('elapsed')
  const message=text=>{$('shotNote').textContent=text}
  function pause(){
    cancelAnimationFrame(handle)
    handle=null
    $('runShot').textContent='Play shot'
  }
  function guard(fn){
    return async ()=>{
      const ticket=++request
      pause();stop()
      message('')
      try{await fn(ticket)}catch(err){if(ticket===request)message(err.message)}
    }
  }
  function render(value){
    const state=shotAt(line,value,spec)
    at=state.at
    scrub.value=at
    if(document.activeElement!==seek)seek.value=at
    $('shotPosition').value='Key '+(state.i+1)+' · '+at+' / '+line.total+' ms'
    show(state)
    return state.i
  }
  function fields(){
    const k=line?.keys[selected]
    if(k){
      $('duration').value=k.ms
      $('curve').value=k.curve
      $('flow').value=k.time
      menu.value=selected
    }
    for(const id of ['keys','replaceKey','removeKey','goKey','saveShot','edition','runShot','playhead','elapsed','goTime'])
      $(id).disabled=!line
    $('addKey').disabled=line?.keys.length>=shotLimit
    $('undoShot').disabled=!undo.length
    $('redoShot').disabled=!redo.length
  }
  function visit(){
    menu.replaceChildren(...(line?.keys??[]).map((k,i)=>new Option(
      (i+1)+' · '+line.starts[i]+' ms · view '+spec.cameras[k.slot]+' · '+k.zoom+'×',i)))
    fields()
    if(line){
      scrub.max=line.total-1
      render(at)
    }else{
      scrub.value=seek.value=0
      $('shotPosition').value='No keys'
    }
  }
  const snapshot=()=>({line,at,selected})
  function install(next,stack){
    stack.push(snapshot())
    if(stack.length>40)stack.shift()
    ;({line,at,selected}=next)
    visit()
  }
  function edit(keys,index){
    const next=keys.length?timeline(keys,spec):null
    redo.length=0
    install({line:next,selected:index,at:next?.starts[index]??0},undo)
  }
  function take(){
    return {...read(),ms:$('duration').valueAsNumber,curve:$('curve').value,time:$('flow').value}
  }
  $('addKey').onclick=guard(()=>{
    const keys=line?[...line.keys]:[],i=line?selected+1:0
    keys.splice(i,0,take())
    edit(keys,i)
  })
  $('replaceKey').onclick=guard(()=>{
    const keys=[...line.keys]
    keys[selected]=take()
    edit(keys,selected)
  })
  $('removeKey').onclick=guard(()=>{
    const keys=[...line.keys]
    keys.splice(selected,1)
    edit(keys,Math.max(0,Math.min(selected,keys.length-1)))
  })
  $('undoShot').onclick=guard(()=>install(undo.pop(),redo))
  $('redoShot').onclick=guard(()=>install(redo.pop(),undo))
  menu.onchange=$('goKey').onclick=guard(()=>{
    selected=+menu.value;fields();render(line.starts[selected])
  })
  scrub.oninput=guard(()=>{selected=render(+scrub.value);fields()})
  $('seekShot').onsubmit=e=>{
    e.preventDefault()
    guard(()=>{selected=render(seek.value);fields();seek.value=at})()
  }
  $('runShot').onclick=()=>{
    if(handle!==null)return pause()
    ++request
    stop()
    const first=at,start=performance.now()
    const tick=now=>{
      const i=render(first+Math.floor(Math.max(0,now-start)))
      if(i!==selected){selected=i;fields()}
      handle=requestAnimationFrame(tick)
    }
    $('runShot').textContent='Pause shot'
    handle=requestAnimationFrame(tick)
  }
  $('tour').onclick=guard(()=>{
    const key={...read(),ms:5000,slot:spec.cameras.length>>1,zoom:1,curve:'ease',time:'run'}
    edit([key,{...key,slot:0,zoom:2,t:Math.floor(spec.frames/3),time:'toNext'},
      {...key,slot:spec.cameras.length-1,t:spec.frames-1,time:'reverse'}],0)
  })
  function download(name,text,type){
    const a=document.createElement('a')
    a.download=name
    a.href=URL.createObjectURL(new Blob([text],{type}))
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  for(const id of ['saveShot','edition'])$(id).onclick=guard(async ticket=>{
    const text=await serializeShot(line,at,spec)
    if(ticket!==request)return
    if(id==='saveShot')download('camera-shot.json',text,'application/json')
    else download('camera-shot.html',template.replace('SHOT_'+'SLOT',()=>text),'text/html')
    message('Saved '+line.keys.length+' keys and the shot playhead. Manual changes need Replace key first.')
  })
  async function load(text,ticket){
    const next=await readShot(text,spec)
    if(ticket!==request)return
    next.selected=shotAt(next.line,next.at,spec).i
    redo.length=0
    install(next,undo)
    message('Loaded '+next.line.keys.length+' keys')
  }
  $('openShot').onclick=()=>{$('shotFile').click()}
  $('shotFile').onchange=guard(async ticket=>{
    const file=$('shotFile').files[0]
    $('shotFile').value=''
    if(!file)return
    if(file.size>128*1024)throw Error('Shot exceeds 128 KiB')
    await load(await file.text(),ticket)
  })
  visit()
  const embedded=$('shotData').textContent
  if(embedded!=='SHOT_'+'SLOT'){
    $('director').open=true
    guard(ticket=>load(embedded,ticket))()
  }
  return ()=>{++request;pause()}
}
