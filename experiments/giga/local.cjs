// Fixed local fixtures for Playwright. No listening socket or external requests.
const path=require('node:path')
const root=path.resolve(__dirname,'../..')
module.exports=async (page,isolated=false)=>{
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    const file=url.pathname==='/experiments/giga/'?'experiments/giga/index.html':url.pathname.slice(1)
    if(url.origin!=='http://127.0.0.1:8080'||
       !['experiments/giga/index.html','experiments/giga/viewer.js','experiments/giga/plate.frag',
         'web/runtime.js','web/night.js','wasm.js','blood.wasm','rust.wasm'].includes(file))return route.abort()
    const headers=isolated&&file==='experiments/giga/index.html'?{
      'Cross-Origin-Opener-Policy':'same-origin',
      'Cross-Origin-Embedder-Policy':'require-corp'
    }:{}
    return route.fulfill({path:path.join(root,file),headers})
  })
}
