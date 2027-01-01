// The selected painting and opening request are inert document data.
// Preserve original bytes even for gzip and compact transport editions.
async function openSingle(){
  const {decodeSection}=await import('pp/media/index')
  const key=$('decoder').dataset.profile==='layers'?'life':'indexed'
  delete runtime[key==='life'?'indexed':'life']
  runtime[key]=await decodeSection(unpack($('decoder').textContent),1024*1024)
  const {textContent:payload,delivery}=$('payload')
  if(payload.length>48*1024*1024)throw RangeError('Oversized painting')
  let file=delivery?.file??new Blob([unpack(payload)])
  $('recover').onclick=()=>download(file,'painting.pp')
  if(delivery){
    delivery.configure?.(runtime,0)
    if(await load(null,file,delivery.view))delivery.mount?.(async next=>{
      delivery.configure(runtime,1)
      if(!await load($('transfer'),next))return false
      file=next
      return true
    })
    return
  }
  const start=$('opening').textContent
  if(start&&start.length<=4844){
    try{if(await load(null,file,unpack(start)))return}catch{}
  }
  if(await load(null,file)&&start)$('error').textContent='Saved opening view unavailable. Showing the overview.'
}
try{await openSingle()}catch(error){report(error)}
