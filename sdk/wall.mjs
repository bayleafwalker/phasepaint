import {galleryBackup,readGalleryBackup} from './gallery-backup.mjs'
import {installGallery,readGallery,readGalleryPosition,removeGallery,galleryWriter} from './gallery-store.mjs'
import {recordingGallery} from './recording-gallery.mjs'

const $=id=>document.getElementById(id)
const scope=new URL('./',import.meta.url).href
if(!globalThis.crypto?.subtle){
  $('network').textContent='Open this gallery using HTTPS or localhost.'
  $('status').textContent='Web Crypto is required to verify saved recordings.'
  throw Error('Secure context required')
}
const slot='wall-'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(scope))),
  byte=>byte.toString(16).padStart(2,'0')).join('')
let gallery,writer,playing=false,revision,repair
function status(message){$('status').textContent=message}
function controls(busy){
  $('play').disabled=$('save').disabled=$('backup').disabled=busy||!gallery
  $('compat').hidden=!gallery
  $('legacy').disabled=busy
  $('forget').disabled=busy||!revision
  $('files').disabled=busy
  $('picker').hidden=!!revision&&!repair
}
async function run(action){
  controls(true)
  try{await action()}catch(error){status(error.message)}
  finally{controls(false)}
}
async function load(){
  let data
  try{data=await readGallery(slot,{blobs:true})}
  catch(error){
    repair=await readGalleryPosition(slot)
    if(!repair)throw error
    revision=repair.revision
    status('Media unavailable. Select the original files or a matching backup to recover the saved position.')
    return
  }
  repair=null
  if(!data){status('No paintings saved here yet.');return}
  revision=data.revision
  const figures=[]
  const entries=data.entries.map(entry=>{
    const canvas=document.createElement('canvas'),figure=document.createElement('figure')
    const caption=document.createElement('figcaption')
    caption.textContent=entry.key
    canvas.setAttribute('aria-label',entry.key)
    figure.append(canvas,caption)
    figures.push(figure)
    return {...entry,canvas}
  })
  gallery=await recordingGallery(entries,{blobs:true,position:data.position,onError(error){
    status('Playback stopped. '+error.message)
    gallery=null
    controls(false)
  }})
  writer=galleryWriter(slot,revision)
  $('paintings').replaceChildren(...figures)
  status(data.recovered?'Recovered the previous saved position.':'Ready at the saved position.')
}
async function save(){
  revision=await writer.save(gallery)
  status('Position saved on this device.')
}
$('backup').onclick=()=>run(async()=>{
  const position=gallery.checkpoint()
  const data=await readGallery(slot,{blobs:true})
  if(!data||data.revision!==revision)throw Error('Gallery changed. Reload before downloading.')
  const archive=await galleryBackup(data.entries,position,{shared:!$('legacy').checked})
  const link=document.createElement('a')
  link.download='phasepaint-gallery.zip'
  link.href=URL.createObjectURL(archive)
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  status('Backup prepared. Keep the ZIP with your original artwork.')
})
async function install(entries,position){
  status('Checking recordings…')
  revision=(await installGallery(slot,entries,{revision:repair?.revision,position:repair?.position??position})).revision
  await load()
}
$('files').onchange=()=>run(async()=>{
  const files=[...$('files').files]
  $('files').value=''
  if(!files.length)return
  if(files.length===1&&files[0].name.endsWith('.zip')){
    const {entries,position}=await readGalleryBackup(files[0],{maxMembers:5,blobs:true})
    return install(entries,position)
  }
  if(files.length>10||files.reduce((n,f)=>n+f.size,0)>64*1024*1024)
    throw Error('Choose up to five pairs totalling at most 64 MiB.')
  const pairs=new Map()
  for(const file of files){
    const match=/^([A-Za-z0-9._-]{1,64})\.(pp|tk)$/.exec(file.name)
    if(!match)throw Error('Use letters, numbers, dots, underscores or hyphens and a .pp or .tk extension.')
    const [,key,ext]=match
    if(!pairs.has(key))pairs.set(key,{key})
    const pair=pairs.get(key)
    if(pair[ext])throw Error('Duplicate file for '+key)
    pair[ext]=file
  }
  const entries=[]
  for(const {key,pp,tk} of pairs.values()){
    if(!pp||!tk)throw Error('Missing matching file for '+key)
    entries.push({key,source:new Blob([await pp.arrayBuffer()]),take:new Uint8Array(await tk.arrayBuffer())})
  }
  await install(entries)
})
$('play').onclick=()=>run(async()=>{
  if(playing)await gallery.pause()
  else await gallery.play()
  playing=!playing
  $('play').textContent=playing?'Pause':'Play'
  if(playing)status('Playing. Pause or save to keep this position.')
  else await save()
})
$('save').onclick=()=>run(save)
$('forget').onclick=()=>run(async()=>{
  if(!confirm('Remove the saved paintings, recordings and positions from this browser?'))return
  await removeGallery(slot,revision)
  await gallery?.close()
  gallery=writer=revision=repair=null
  playing=false
  $('paintings').replaceChildren()
  $('play').textContent='Play'
  status('Gallery removed. The shared player is still available.')
})
function ready(){
  $('network').textContent='Player available offline. Reopen this address in the same browser.'
  $('install').hidden=true
}
function cached(worker,action){
  return new Promise(resolve=>{
    const {port1,port2}=new MessageChannel()
    function done(ok){clearTimeout(timer);port1.close();resolve(ok)}
    const timer=setTimeout(()=>done(false),30000)
    port1.onmessage=e=>done(e.data===true)
    worker.postMessage(action,[port2])
  })
}
async function setup(){
  if(!navigator.serviceWorker){
    $('network').textContent='Use HTTPS or localhost to keep the player offline.'
    return
  }
  const existing=await navigator.serviceWorker.getRegistration(scope)
  const installed=existing?.scope===scope&&existing.active
  if(installed&&installed.scriptURL!==scope+'wall-worker.js'){
    $('network').textContent='A different offline application owns this directory.'
    return
  }
  if(installed&&await cached(installed,'wall-check'))return ready()
  $('network').textContent='Keep the player here to reopen saved paintings without a connection.'
  $('install').disabled=false
  $('install').onclick=async()=>{
    $('install').disabled=true
    $('network').textContent='Checking player files…'
    try{
      if(installed){
        if(!await cached(installed,'wall-repair'))throw Error('Could not restore player files')
        return ready()
      }
      const reg=await navigator.serviceWorker.register('./wall-worker.js',{scope,updateViaCache:'none'})
      const worker=reg.installing??reg.waiting??reg.active
      if(!worker)throw Error('No player worker')
      await new Promise((resolve,reject)=>{
        function check(){
          if(worker.state==='activated')resolve()
          if(worker.state==='redundant')reject(Error('Player files failed verification'))
        }
        worker.addEventListener('statechange',check)
        check()
      })
      ready()
    }catch(error){
      $('network').textContent='Offline setup failed. '+error.message
      $('install').disabled=false
    }
  }
}
setup().catch(error=>{$('network').textContent=error.message})
await run(load)
