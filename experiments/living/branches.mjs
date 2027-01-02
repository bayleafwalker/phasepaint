// A branch file is a checkpoint, not a scene. Open the common source first.
export function branchReview({book,read,freeze,paint,finish}){
  const el=id=>document.getElementById(id)
  const panel=el('branch-panel'),info=el('branch-info'),layer=el('branch-layer')
  let pending=0,review=null,owner=null
  function close(){
    ++pending
    review=null
    panel.hidden=true
    info.textContent=''
    layer.replaceChildren()
    for(const id of ['branch-before','branch-after'])el(id).removeAttribute('src')
  }
  function refresh(){
    if(owner!==book()){
      close()
      owner=book()
      resetBase()
    }
    const count=owner.unresolved.length
    el('branch-resume').hidden=el('branch-clear').hidden=!count
    el('branch-resume').textContent='Resume · '+count+' unresolved'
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
    let pixelAt
    const ctx=image.getContext('2d')
    const draw=(scene,id)=>{
      const {pixels:bytes,columns,rows,at}=paint(scene,review.phases)
      pixelAt=at;image.width=columns;image.height=rows
      ctx.putImageData(new ImageData(bytes,columns,rows),0,0)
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
      pixelAt(x0,y0).join(', ')+') to ('+pixelAt(x1,y1).join(', ')+')':'Layer differs outside this visible pose.')
    el('branch-hold').hidden=!row.canRemember
    el('branch-apply').disabled=same&&!review.resuming&&!(review.explicit&&review.rows.length>1)
  }
  function preview(){
    try{show()}catch(e){info.textContent=e.message}
  }
  function resetBase(){
    el('branch-base').value=''
    el('branch-origin').textContent='Original source'
  }
  el('branch-reset').onclick=()=>{close();resetBase()}
  el('branch-base').onchange=e=>{
    close()
    const f=e.target.files[0]
    el('branch-origin').textContent=f?'Ancestor · '+f.name:'Original source'
  }
  function load(f){
    if(f.size>1048576)throw Error('Checkpoint exceeds 1 MiB')
    return f.text()
  }
  async function inspect(get){
    close()
    const token=pending,history=book(),version=history.revision
    try{
      const base=el('branch-base').files[0]
      let rows
      if(get){
        if(history.unresolved.length)throw Error('Resume or dismiss the unresolved layers first.')
        const data=await get()
        if(!data)throw Error('No checkpoint to compare.')
        rows=await history.compare(data,base?await load(base):undefined)
      }else rows=history.resume()
      if(token!==pending||history!==book()||version!==history.revision)return
      if(!rows.length)throw Error(base?'No outstanding incoming edits.':'The paintings match.')
      review={history,version,rows,phases:freeze(),resuming:!get,explicit:!!base}
      el('branch-mode').options[2].hidden=!!get&&!base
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
  el('branch-restore').onchange=async e=>{
    const f=e.target.files[0]
    e.target.value=''
    if(!f)return
    close()
    const token=pending,history=book(),version=history.revision
    try{
      const data=await load(f)
      if(token!==pending||history!==book()||version!==history.revision)return
      if(!confirm('Replace the open painting, review and undo history with this branch?'))return
      await history.recover(data)
      if(history!==book())return
      resetBase()
      finish(el('layer').value,true)
      info.textContent='Restored branch. Automatic saving is off.'
    }catch(error){if(token===pending)info.textContent=error.message}
  }
  el('branch-compare').onclick=()=>inspect(read)
  el('branch-file').onchange=e=>{
    const f=e.target.files[0];e.target.value=''
    if(f)inspect(()=>load(f))
  }
  el('branch-resume').onclick=()=>inspect()
  el('branch-clear').onclick=()=>{
    try{
      book().clearReview()
      close()
      finish(el('layer').value)
      info.textContent='Dismissed remaining choices. Undo to bring them back.'
    }catch(e){info.textContent=e.message}
  }
  el('branch-hold').onclick=()=>{
    refresh()
    if(!review)return
    try{
      const row=review.rows[layer.selectedIndex]
      row.remember()
      close()
      finish(row.id)
      info.textContent='Choices marked. Checkpoint now to resume after reload.'
    }catch(e){info.textContent=e.message}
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
      info.textContent='Reviewed '+row.id+'. Automatic saving is off. Checkpoint to retain choices.'
    }catch(e){info.textContent=e.message}
  }
  return refresh
}
