// Included only in a bundled reader. Each member is separately addressable.
async function openShelf(){
  const menu=$('collection'),status=$('collectionStatus')
  const {decodeSection}=await import('pp/media/index')
  const {covering,missingView}=await import('pp/panorama/coverage')
  const {rows,id,cuts}=JSON.parse(new TextDecoder().decode(unpack($('manifest').textContent)))
  async function digest(data){
    const hash=await crypto.subtle.digest('SHA-256',data)
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')
  }
  if(await digest(new TextEncoder().encode(JSON.stringify(['Phasepaint collection 1',rows])))!==id)
    throw Error('Collection directory is damaged')
  let current=null,positions=new Map()
  const warnings=new Set()
  for(const [i,[key]] of rows.entries())menu.add(new Option(key,String(i)))
  function note(message=''){
    status.textContent=[message,...warnings].filter(Boolean).join(' · ')
  }
  async function checked(name,hash,cut){
    let data=unpack($(name).textContent)
    if(cut){
      if(cut.bytes>3*1024*1024+8260)throw Error('Oversized cut')
      data=await decodeSection(data,cut.bytes)
      if(data.length!==cut.bytes)throw Error('Incorrect regional size')
    }
    if(await digest(data)!==hash)throw Error('Damaged member')
    return data
  }
  async function painting(index){
    try{return await checked('media'+index,rows[index][1],cuts?.[index])}
    catch{
      menu.options[index].disabled=true
      warnings.add(rows[index][0]+' is damaged and was skipped.')
      return null
    }
  }
  async function moveTo(indices,request){
    lock(true)
    try{
      for(const index of indices){
        const data=await painting(index)
        if(!data)continue
        await load(null,new Blob([data]),null,index,request)
        return
      }
      throw missingView()
    }catch(error){$('error').textContent=error.message}
    finally{lock(false);note()}
  }
  library={
    route(request){
      if(!cuts||current===null)return false
      const indices=covering(cuts,request.viewport,current)
      if(!indices.length)throw missingView()
      if(indices[0]===current)return false
      void moveTo(indices,request)
      return true
    },
    leave(){
      if(current!==null)positions.set(current,scene.save(q))
    },
    enter(index){
      current=index
      menu.selectedIndex=index??-1
      note()
    }
  }
  async function select(index){
    lock(true)
    const [key,,cameraHash]=rows[index]
    try{
      const data=await painting(index)
      if(!data)return false
      let camera=positions.get(index)
      if(!camera&&cameraHash){
        try{camera=await checked('camera'+index,cameraHash)}
        catch{warnings.add(key+' has a damaged camera. Opened the overview.')}
      }
      return await load(null,new Blob([data]),camera,index)
    }finally{
      menu.selectedIndex=current??-1
      note()
      lock(false)
    }
  }
  menu.onchange=()=>select(menu.selectedIndex).catch(report)
  $('positions').onclick=()=>{
    freeze()
    library.leave()
    const views=Array.from(positions,([i,bytes])=>[i,btoa(String.fromCharCode(...bytes))])
    download(JSON.stringify({version:1,id,current,views}),'positions.json')
  }
  $('resumeCollection').onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    lock(true)
    try{
      if(file.size>1048576)throw Error('Oversized position file')
      const record=JSON.parse(await file.text())
      if(record.version!==1||record.id!==id||!Array.isArray(record.views)||record.views.length>rows.length)
        throw Error('Positions do not match this collection')
      const next=new Map(),seen=new Set()
      for(const [i,encoded] of record.views){
        if(!Number.isInteger(i)||!rows[i]||seen.has(i)||typeof encoded!=='string'||encoded.length>4844)
          throw Error('Invalid collection position')
        const view=unpack(encoded)
        seen.add(i)
        const data=await painting(i)
        if(!data)continue
        const edition=await openEdition(data,runtime)
        try{edition.preflight(edition.restore(view))}
        finally{edition.close()}
        next.set(i,view)
      }
      if(record.current!==null&&!seen.has(record.current))throw Error('Invalid active position')
      const target=next.has(record.current)?record.current:next.keys().next().value
      if(!next.has(target))throw Error('No matching position')
      const previous=positions
      positions=next
      // The outgoing camera belongs to the old set, even if the target
      // is another view of the currently displayed painting.
      const outgoing=current
      current=null
      try{
        if(!await select(target))throw Error('Could not restore collection positions')
      }catch(error){
        positions=previous
        library.enter(outgoing)
        throw error
      }
    }catch(error){note(error.message)}
    finally{e.target.value='';lock(false)}
  }
  for(let i=0;i<rows.length;i++)if(await select(i))return
  note('No readable paintings remain. Choose a local painting.')
}
try{await openShelf()}catch(error){$('collectionStatus').textContent=error.message}
