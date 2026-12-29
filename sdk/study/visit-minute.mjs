// Serve only the selected static player and one local rendition. No external
// requests, no compressed transport, no cache, no audio.
import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {createReadStream,statSync,readFileSync,writeFileSync} from 'node:fs'
import {once} from 'node:events'
import {extname,join,resolve,basename} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const [directory,mode,output]=process.argv.slice(2)
const root=resolve(directory)
const media=mode==='print'?null:resolve(mode)
const mime={'.html':'text/html','.mjs':'text/javascript','.wasm':'application/wasm',
  '.webp':'image/webp','.png':'image/png','.css':'text/css','.mp4':'video/mp4','.webm':'video/webm'}
const identity=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const videoPage=Buffer.from(`<!doctype html><meta charset=utf-8><title>Minute</title>
<link rel=icon href=data:,><style>body{background:#111;margin:0}video{width:min(94vw,142vh);display:block;margin:2vh auto}</style>
<video muted playsinline autoplay poster="/poster.webp" src="/movie"></video>`)
const server=createServer((req,res)=>{
  const path=req.url==='/'?'/index.html':req.url
  if(!/^\/(media\/)?[a-z0-9][a-z0-9.-]*$/.test(path))return res.writeHead(404).end()
  if(media&&path==='/index.html')return res.writeHead(200,{'Content-Type':'text/html',
    'Cache-Control':'no-store','Content-Length':videoPage.length}).end(videoPage)
  const file=path==='/movie'&&media?media:join(root,path.slice(1))
  const n=statSync(file,{throwIfNoEntry:false})?.size
  if(!n)return res.writeHead(404).end()
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
  const start=range?+range[1]:0,end=range?.[2]?Math.min(+range[2],n-1):n-1
  if(start>end||(req.headers.range&&!range))return res.writeHead(416,{'Content-Range':'bytes */'+n}).end()
  const headers={'Accept-Ranges':'bytes','Content-Type':mime[extname(file)]||'application/octet-stream',
    'Cache-Control':'no-store','Content-Length':end-start+1}
  if(range)headers['Content-Range']='bytes '+start+'-'+end+'/'+n
  res.writeHead(range?206:200,headers)
  const stream=createReadStream(file,{start,end})
  res.on('close',()=>stream.destroy())
  stream.on('error',()=>res.destroy())
  stream.pipe(res)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage({viewport:{width:1200,height:844},reducedMotion:'no-preference'})
  const cdp=await page.context().newCDPSession(page)
  const errors=[],properties={},events=[]
  page.on('pageerror',e=>errors.push(String(e)))
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled',{cacheDisabled:true})
  await cdp.send('Media.enable')
  cdp.on('Media.playerPropertiesChanged',e=>{
    for(const {name,value} of e.properties)
      if(/DecoderName|PlatformVideoDecoder/.test(name))properties[name]=value
  })
  let start
  cdp.on('Network.requestWillBeSent',e=>{
    if(!e.request.url.startsWith('http:'))return
    start??=e.timestamp
    events.push({t:e.timestamp-start,n:0,request:true})
  })
  cdp.on('Network.dataReceived',e=>events.push({t:e.timestamp-start,n:e.dataLength}))
  await page.addInitScript(()=>{
    const trace=window.trace={callbacks:0}
    addEventListener('DOMContentLoaded',()=>{
      const v=document.querySelector('video')
      if(v){
        function frame(now,m){
          trace.first??=now
          if(m.mediaTime>0)trace.motion??=now
          trace.callbacks++
          v.requestVideoFrameCallback(frame)
        }
        v.requestVideoFrameCallback(frame)
      }else{
        const slider=document.querySelector('input'),canvas=document.querySelector('canvas')
        let last
        function observe(t){
          if(canvas.dataset.quality)trace.first??=t
          if(slider.valueAsNumber>0)trace.motion??=t
          if(trace.first&&last!==slider.valueAsNumber)trace.callbacks++
          last=slider.valueAsNumber
          requestAnimationFrame(observe)
        }
        requestAnimationFrame(observe)
      }
    })
  })
  const record={browser:browser.version(),file:media?basename(media):'print',sha256:identity(media||join(root,'edition.pt')),
    poster:identity(join(root,'poster.webp')),samples:[]}
  const began=performance.now()
  await page.goto('http://127.0.0.1:'+server.address().port+'/',{waitUntil:'commit'})
  for(const s of [5,15,30,60]){
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,began+s*1000-performance.now())))
    const current=await page.evaluate(()=>{
      const video=document.querySelector('video'),quality=video?.getVideoPlaybackQuality()
      return {...window.trace,now:performance.now(),seconds:video?.currentTime??document.querySelector('input').valueAsNumber/60,
        width:video?.videoWidth??document.querySelector('canvas').width,dropped:quality?.droppedVideoFrames,
        decoded:quality?.totalVideoFrames,error:video?.error?.message}
    })
    const elapsed=events.filter(e=>e.t<=s)
    const row={s,bytes:elapsed.reduce((n,e)=>n+e.n,0),requests:elapsed.filter(e=>e.request).length,
      ...properties,...current}
    console.log(JSON.stringify(row))
    assert.deepEqual(errors,[])
    assert(!row.error&&row.motion&&row.callbacks>1&&row.width===3840)
    record.samples.push(row)
  }
  writeFileSync(output,JSON.stringify(record,null,2)+'\n')
}finally{await browser.close();server.close()}
