// The reader map and the revision module are both digest-checked SDK
// code. Only binary data and numeric limits come from the editions.
async function backgroundRevision(data,signal){
  const media=JSON.parse(document.querySelector('script[type=importmap]').textContent).imports['pp/media/index']
  const source=`${reconstructEdition}
self.onmessage=async({data})=>{
  try{
    const result=await reconstructEdition(data)
    self.postMessage({result},[result.buffer])
  }catch(error){self.postMessage({error:error.message})}
}`
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
  let worker,abort
  try{
    try{worker=new Worker(url,{type:'module'})}
    catch{return reconstructEdition(data)}
    return await new Promise((resolve,reject)=>{
      abort=()=>reject(signal.reason)
      signal.addEventListener('abort',abort,{once:true})
      worker.onerror=e=>{e.preventDefault();reject(Error('Revision worker unavailable'))}
      worker.onmessageerror=()=>reject(Error('Revision worker transfer failed'))
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result)
      worker.postMessage({...data,media},[data.delta.buffer])
    })
  }finally{
    if(abort)signal.removeEventListener('abort',abort)
    worker?.terminate()
    URL.revokeObjectURL(url)
  }
}
