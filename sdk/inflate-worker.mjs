import {streamGzip} from './media/index.mjs'

// A single transferable block circulates until the trailer is verified.
async function expand({data:{bytes,size}}){
  try{
    let buffer=new ArrayBuffer(256*1024)
    await streamGzip(bytes,size,async consume=>{
      for(let offset=0;offset<size;offset+=buffer.byteLength){
        const block=new Uint8Array(buffer,0,Math.min(buffer.byteLength,size-offset))
        await consume(block)
        buffer=await new Promise(resolve=>{
          self.onmessage=({data})=>resolve(data)
          self.postMessage({block},[buffer])
        })
      }
    })
    self.onmessage=expand
    self.postMessage({done:true})
  }catch(error){self.postMessage({error:'Invalid gzip: '+error.message})}
}
self.onmessage=expand
