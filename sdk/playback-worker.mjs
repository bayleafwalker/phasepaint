import {get} from './host.mjs'
import {session} from './playback-session.mjs'

import {sharedRuntime} from './playback-pool.mjs'
const runtime=sharedRuntime(get)

// A pooled view has its own port and abort signal. A dedicated reader
// uses the worker itself as its port and terminates on close.
function serve(port){
  const lifetime=new AbortController()
  let player,busy=false,closing=false
  function fail(error){
    player?.close()
    port.postMessage({fatal:error.message})
  }
  function finish(){
    player?.close()
    port.postMessage({released:true})
    port.close()
  }
  port.onmessage=async({data:{id,op,value,hidden,timed}})=>{
    if(port===self&&op==='connect'){serve(value);return}
    if(op==='close'){
      closing=true
      lifetime.abort()
      if(!busy)finish()
      return
    }
    if(closing)return
    const received=timed?performance.now():0
    busy=true
    try{
      let result
      if(op==='open'){
        player=await session(value,fail,lifetime.signal,port===self?undefined:runtime)
        result=player.info
      }else if(op==='attach')await player.attach(value,hidden)
      else result=player.command(op,value)
      if(timed)result.timing={received:performance.timeOrigin+received,serviceMs:performance.now()-received}
      if(!closing)port.postMessage({id,result},result?.pixels?[result.pixels.buffer]:[])
    }catch(error){
      if(!closing)port.postMessage({id,error:error.message,code:error.code})
    }finally{
      busy=false
      if(closing)finish()
    }
  }
  port.onmessageerror=()=>fail(Error('Invalid playback message'))
  port.postMessage({id:0})
}
serve(self)
