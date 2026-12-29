// Cold local HTTP at an emulated 5 Mbit/s. CDP records delivered response
// body chunks, including incomplete transfers at the five-second mark.
import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {join,extname} from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const dir=process.argv[2]
const mime={'.html':'text/html','.mjs':'text/javascript','.css':'text/css',
  '.png':'image/png','.webp':'image/webp','.wasm':'application/wasm'}
const assets=new Map()
for(const name of ['index.html','hearth.css','watch.mjs','poster.webp','host.mjs',
  'core.mjs','edition.mjs','media/index.mjs','program.mjs','edition.pt','base.mjs',
  'base.pb','life.wasm','ground.png',...Array.from({length:9},(_,i)=>i+'.pp')]){
  try{assets.set('/'+name,readFileSync(join(dir,name)))}
  catch(e){if(name!=='ground.png'||e.code!=='ENOENT')throw e}
}
assets.set('/direct.html',Buffer.from(assets.get('/index.html').toString().replace(' data-progressive','')))
const server=createServer((req,res)=>{
  const data=assets.get(req.url)
  if(!data)return res.writeHead(404).end()
  res.writeHead(200,{'Content-Type':mime[extname(req.url)]||'application/octet-stream',
    'Content-Length':data.length,'Cache-Control':'no-store'})
  res.end(data)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  for(const [width,entry] of [[390,'index'],[1200,'index'],[1200,'direct']]){
    const page=await browser.newPage({viewport:{width,height:844},reducedMotion:'no-preference'})
    const cdp=await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,
      downloadThroughput:625000,uploadThroughput:625000})
    let start,count=0,bytes=0,early=0
    cdp.on('Network.requestWillBeSent',e=>{
      if(!e.request.url.startsWith('http:'))return
      start??=e.timestamp
      count++
    })
    cdp.on('Network.dataReceived',e=>{
      bytes+=e.dataLength
      if(e.timestamp-start<=5)early+=e.dataLength
    })
    await page.addInitScript(()=>{
      window.times={}
      function observe(){
        const q=document.querySelector('canvas')?.dataset.quality
        if(q)window.times[q]??=performance.now()
        if(document.querySelector('input')?.valueAsNumber>0)window.times.motion??=performance.now()
        requestAnimationFrame(observe)
      }
      requestAnimationFrame(observe)
    })
    await page.goto('http://127.0.0.1:'+server.address().port+'/'+entry+'.html',{waitUntil:'commit'})
    await page.waitForFunction(w=>times.motion&&(w===390?times.base:times.uhd)&&performance.now()>5200,width,{timeout:90000})
    const times=await page.evaluate(()=>window.times)
    assert.equal(Boolean(times.base),entry==='index')
    assert.equal(Boolean(times.uhd),width===1200)
    if(times.base&&times.uhd)assert(times.motion<times.uhd)
    console.log(JSON.stringify({dir,width,entry,times,early,bytes,count}))
    await page.close()
  }
}finally{await browser.close();server.close()}
