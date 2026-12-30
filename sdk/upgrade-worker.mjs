import {reconstruct} from './host.mjs'
import {applyRevision} from './revision.mjs'

self.onmessage=async({data})=>{
  try{
    const wire=await reconstruct(applyRevision,data)
    self.postMessage({wire},[wire.buffer])
  }catch(error){self.postMessage({error:error.message})}
}
