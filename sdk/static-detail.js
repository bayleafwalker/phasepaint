async function reconstructEdition({base,code,delta,pin,expanded,media='pp/media/index'}){
  const {openMedia,packMedia,decodeSection}=await import(media)
  const source=new TextDecoder().decode(await decodeSection(code,65536))
  const {applyRevision}=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(source))
  const {bytes,title,clocks}=await openMedia(await base.arrayBuffer())
  const revised=await applyRevision(bytes,delta,pin,expanded)
  return packMedia(revised,{title,clocks})
}
// Included only on pages that declare a second layered edition.
function mountDetail(delivery,upgrade,fetchAsset,activate){
  const button=document.createElement('button')
  const status=document.createElement('output')
  const controls=document.getElementById('controls')
  button.id='detail'
  status.id='detailStatus'
  status.setAttribute('role','status')
  button.textContent='Load detail'
  const budget=document.createElement('label')
  const limit=document.createElement('input')
  limit.type='checkbox'
  limit.id='detailBudget'
  budget.append(limit,' Keep current draw and wake limits')
  controls.append(button,budget,status)
  let pending,retry=false,candidate
  async function prepare(signal){
    const read=spec=>fetchAsset(spec,signal,retry)
    const {full,patch,decoder}=upgrade
    if(patch){
      try{
        const [code,delta]=await Promise.all([read(decoder),read(patch)])
        signal.throwIfAborted()
        const data={base:delivery.file,code,delta,pin:patch.name.slice(0,64),expanded:upgrade.expanded}
        const result=await (upgrade.worker?backgroundRevision(data,signal):reconstructEdition(data))
        signal.throwIfAborted()
        if(result.length!==full.size||btoa(String.fromCharCode(...new Uint8Array(
          await crypto.subtle.digest('SHA-256',result))))!==full.digest)throw Error('Incorrect revision')
        // Keep verified bytes for retries and offline export without a Blob round trip.
        return result
      }catch(error){
        signal.throwIfAborted()
        status.textContent='Patch unavailable. Loading full edition…'
      }
    }
    return new Blob([await read(full)])
  }
  button.onclick=async()=>{
    if(pending){pending.abort();return}
    const controller=pending=new AbortController()
    button.textContent='Cancel upgrade'
    status.textContent='Loading detail…'
    try{
      const next=candidate??await prepare(controller.signal)
      controller.signal.throwIfAborted()
      candidate=next
      // An inspection or a release can start while the fetch is pending.
      if(controls.disabled){
        status.textContent='Detail ready. Apply when playback controls are available.'
        button.textContent='Apply detail'
        return
      }
      button.disabled=true
      const policy=document.getElementById('sameBudget')
      policy.checked=limit.checked
      if(!await activate(next))throw Error('Cannot apply detail to this view')
      delivery.file=next
      button.remove()
      budget.remove()
      status.textContent='Detail active'
    }catch(error){
      retry=true
      button.textContent='Retry detail'
      status.textContent=controller.signal.aborted?'Upgrade cancelled. Opening edition retained.':
        error.message+'. Opening edition retained.'
    }finally{
      pending=null
      button.disabled=false
    }
  }
}
