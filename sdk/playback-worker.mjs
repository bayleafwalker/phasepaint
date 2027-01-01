import {session} from './playback-session.mjs'
let player
function fail(error){
  player?.close()
  self.postMessage({fatal:error.message})
}
self.onmessage=async({data:{id,op,value,hidden}})=>{
  try{
    let result
    if(op==='open'){
      player=await session(value,fail)
      result=player.info
    }else if(op==='attach')await player.attach(value,hidden)
    else result=player.command(op,value)
    self.postMessage({id,result},result?.pixels?[result.pixels.buffer]:[])
  }catch(error){self.postMessage({id,error:error.message,code:error.code})}
}
self.postMessage({id:0})
