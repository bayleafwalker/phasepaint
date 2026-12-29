// A branch file is a checkpoint, not a scene. Open the common source first.
export function branchReview({book,read,freeze,paint,finish}){
  const el=id=>document.getElementById(id)
  const panel=el('branch-panel'),info=el('branch-info'),layer=el('branch-layer')
  let pending=0,review=null
  function close(){
    ++pending
    review=null
    panel.hidden=true
    info.textContent=''
    layer.replaceChildren()
    for(const id of ['branch-before','branch-after'])el(id).removeAttribute('src')
  }
  function refresh(){
    if(review&&(review.history!==book()||review.version!==book().revision))close()
  }
  function show(){
    el('branch-apply').disabled=true
    const row=review.rows[layer.selectedIndex],mode=el('branch-mode').value
    const combine=el('branch-mode').options[0]
    combine.disabled=!!row.conflicts.length
    if(mode==='combine'&&combine.disabled)el('branch-mode').value='replace'
    const next=row.preview(el('branch-mode').value)
    const source=review.history.scene,position=source.layers.findIndex(l=>l.id===row.id)
    const same=JSON.stringify(source.layers[position])===JSON.stringify(next.layers[position])
    const image=document.createElement('canvas')
    image.width=source.width;image.height=source.height
    const ctx=image.getContext('2d')
    const draw=(scene,id)=>{
      const bytes=paint(scene,review.phases)
      ctx.putImageData(new ImageData(bytes,image.width,image.height),0,0)
      el(id).src=image.toDataURL()
      return bytes
    }
    const a=draw(source,'branch-before'),b=draw(next,'branch-after')
    let count=0,x0=image.width,y0=image.height,x1=0,y1=0
    for(let i=0;i<a.length;i+=4){
      if(a[i]===b[i]&&a[i+1]===b[i+1]&&a[i+2]===b[i+2]&&a[i+3]===b[i+3])continue
      count++
      const x=i/4%image.width,y=Math.floor(i/4/image.width)
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1)
    }
    const issue=row.conflicts.length?'Conflicting '+row.conflicts.join(' and ')+'. ':
      row.own!==undefined?row.own+' local and '+row.added+' incoming mask pixels differ. ':''
    info.textContent=issue+(same?'No layer change.':count?count+' changed pixels at this pose · ('+
      x0+', '+y0+') to ('+x1+', '+y1+')':'Layer differs outside this visible pose.')
    el('branch-apply').disabled=same
  }
  function preview(){
    try{show()}catch(e){info.textContent=e.message}
  }
  async function inspect(get){
    close()
    const token=pending,history=book(),version=history.revision
    try{
      const data=await get()
      if(!data)throw Error('No checkpoint to compare.')
      const rows=await history.compare(data)
      if(token!==pending||history!==book()||version!==history.revision)return
      if(!rows.length)throw Error('The paintings match.')
      review={history,version,rows,phases:freeze()}
      layer.replaceChildren(...rows.map((r,i)=>new Option(r.id+(r.conflicts.length?' · conflict':''),i)))
      el('branch-mode').value='combine'
      panel.hidden=false
      preview()
    }catch(error){if(token===pending)info.textContent=error.message}
  }
  el('branch-save').onclick=async()=>{
    try{
      const active=book(),file=await active.checkpoint()
      const a=document.createElement('a')
      a.href=URL.createObjectURL(new Blob([file],{type:'application/octet-stream'}))
      a.download=active.scene.id+'.edits'
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    }catch(e){info.textContent=e.message}
  }
  el('branch-compare').onclick=()=>inspect(read)
  el('branch-file').onchange=e=>{
    const f=e.target.files[0];e.target.value=''
    if(f)inspect(()=>{
      if(f.size>1048576)throw Error('Checkpoint exceeds 1 MiB')
      return f.text()
    })
  }
  layer.onchange=()=>{el('branch-mode').value='combine';preview()}
  el('branch-mode').onchange=preview
  el('branch-close').onclick=close
  el('branch-apply').onclick=()=>{
    refresh()
    if(!review)return
    try{
      const row=review.rows[layer.selectedIndex]
      row.apply(el('branch-mode').value)
      close()
      finish(row.id)
      info.textContent='Applied '+row.id+'. Automatic saving is off. Undo to restore this layer.'
    }catch(e){info.textContent=e.message}
  }
  return refresh
}
