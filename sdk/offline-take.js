import {decodeSection} from 'pp/media/index'
import {openEdition} from 'pp/request'
import {saveTakeMark,restoreTakeMark} from 'pp/take'
import {bindSession} from 'pp/playback-core'

const $=id=>document.getElementById(id)
function bytes(id,limit){
  const text=$(id).textContent
  if(text.length>4*Math.ceil(limit/3))throw RangeError('Oversized '+id)
  const value=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(text):
    Uint8Array.from(atob(text),c=>c.charCodeAt(0))
  if(value.length>limit)throw RangeError('Oversized '+id)
  $(id).remove()
  return value
}
function download(data,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([data]))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
let player
function fail(error){
  player?.close()
  $('controls').disabled=$('exports').disabled=true
  $('status').textContent='Playback unavailable'
  $('error').textContent=error.message
}
function show(state){
  $('toggle').textContent=state.playing?'Pause':'Play'
  $('time').value=String(state.timeUs)
  $('status').textContent=state.playing?'Playing · Pause to inspect this moment':
    [state.timeUs+' µs',...state.events].join(' · ')
  $('error').textContent=''
  return state
}
function pause(){return show(player.command('pause'))}
function seek(text){
  if(!/^\d{1,20}$/.test(text)||BigInt(text)>0xffffffffffffffffn){
    $('error').textContent='Enter a time from 0 to 18446744073709551615 microseconds.'
    return
  }
  pause()
  show(player.command('seekTime',BigInt(text)))
}
try{
  const painting=bytes('painting',36*1024*1024),take=bytes('take',8*1024*1024)
  const options={privateRenderer:true}
  for(const key of ['life','indexed']){
    const data=bytes(key,1048576)
    if(data.length)options[key]=await decodeSection(data,1048576)
  }
  const scene=await openEdition(painting,options)
  const start=$('time').defaultValue
  player=bindSession(scene,{take,timeUs:BigInt(start)},fail)
  await player.attach(document.querySelector('canvas'),document.hidden)
  $('toggle').onclick=()=>show(player.command($('toggle').textContent==='Play'?'play':'pause'))
  $('seek').onsubmit=e=>{e.preventDefault();seek($('time').value)}
  $('mark').onclick=()=>{location.hash='us='+pause().timeUs}
  $('savePosition').onclick=async()=>{
    try{download(await saveTakeMark(take,pause().timeUs),'position.tm')}
    catch(error){$('error').textContent=error.message}
  }
  $('position').onchange=async e=>{
    const file=e.target.files[0]
    if(!file)return
    e.target.value=''
    $('controls').disabled=true
    try{
      if(file.size!==48)throw RangeError('Expected a 48-byte position')
      const us=await restoreTakeMark(take,new Uint8Array(await file.arrayBuffer()))
      seek(String(us))
    }catch(error){$('error').textContent=error.message}
    finally{$('controls').disabled=$('exports').disabled}
  }
  $('media').onclick=()=>download(painting,'painting.pp')
  $('wire').onclick=()=>download(take,'recording.tk')
  $('view').onclick=()=>download(pause().record,'view.pr')
  document.addEventListener('visibilitychange',()=>player.command('hidden',document.hidden))
  function restore(){seek(location.hash?location.hash.slice(1).replace(/^us=/,''):start)}
  window.addEventListener('hashchange',restore)
  show(player.command('snapshot'))
  if(location.hash)restore()
  $('controls').disabled=$('exports').disabled=false
}catch(error){fail(error)}
