import {openPanorama} from './index.mjs'

let view
self.onmessage=async({data})=>{
  try{
    if(data.bytes){
      view=await openPanorama(data.bytes,data.limits).createRenderer()
      self.postMessage(null)
      return
    }
    const {request,start,count,pixels}=data
    view.drawRows(request,start,count,pixels)
    self.postMessage({pixels},[pixels.buffer])
  }catch(e){self.postMessage({error:e.message})}
}
