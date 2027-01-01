// The static host retains verified source bytes for export after disconnect.
const delivery=($('payload')??$('archive')).delivery
if(delivery&&scene){
  const save=document.createElement('button')
  save.id='saveOffline'
  save.textContent='Save offline HTML'
  save.onclick=async()=>{
    save.disabled=true
    try{
      freeze()
      download(await delivery.exportView(scene.save(q)),'painting.html')
    }catch(error){report(error)}
    finally{save.disabled=false}
  }
  $('controls').append(save)
}
