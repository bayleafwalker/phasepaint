// This block contains only the fixed SDK modules. Never resolve a module,
// script or import name from the archive or its saved request.
async function startReader(encoded){
  const packed=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
  const stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))
  const {sources,entry}=await new Response(stream).json()
  const imports={}
  for(const [name,source] of Object.entries(sources)){
    imports[name]='data:text/javascript;charset=utf-8,'+encodeURIComponent(source)
  }
  function install(type,text){
    const tag=document.createElement('script')
    tag.type=type
    tag.textContent=text
    document.head.append(tag)
  }
  install('importmap',JSON.stringify({imports}))
  install('module',entry)
}
startReader('@@runtime@@').catch(()=>{
  document.getElementById('error').textContent='Cannot unpack the offline reader. Open this file in a browser with gzip stream support.'
})
