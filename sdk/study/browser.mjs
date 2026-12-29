// Cold local HTTP playback. Body bytes counted as Chromium receives chunks,
// including buffering and duplicate ranges. No simulated link shaping.
import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {createReadStream,statSync,existsSync} from 'node:fs'
import {join,extname} from 'node:path'
import {publish} from './build.mjs'
import assert from 'node:assert/strict'
const dir=process.argv[2],seconds=Number(process.argv[3]||120)
const root=join(dir,'painting')
await publish(root)
const types={'.html':'text/html','.css':'text/css','.mjs':'text/javascript','.wasm':'application/wasm','.ts':'video/mp2t','.m3u8':'application/vnd.apple.mpegurl','.mp4':'video/mp4'}
const server=createServer((req,res)=>{
  const key=req.url.slice(1)
  if(['high','av1','hls'].includes(key)){
    res.setHeader('content-type','text/html')
    res.end(`<!doctype html><link rel="icon" href="data:,"><body style="margin:0"><video width="3440" height="1440" playsinline muted autoplay></video>
    ${key==='hls'?'<script src="hls.mjs"></script>':''}
    <script>
    const v=document.querySelector('video')
    v.onerror=()=>window.fail=v.error.message
    v.requestVideoFrameCallback(()=>{performance.mark('first-draw');v.requestVideoFrameCallback(()=>performance.mark('motion'))})
    ${key==='hls'?`const h=new Hls();h.loadSource('master.m3u8');h.attachMedia(v);h.on(Hls.Events.ERROR,(_,x)=>{if(x.fatal)window.fail=x.details})`:`v.src='${key}.mp4'`}
    </script>`)
    return
  }
  if(!/^(?:media\/)?[\w.-]*$/.test(key)||key.includes('..'))return res.writeHead(404).end()
  const file=key==='hls.mjs'?process.env.HLS_PLAYER:
    /^(?:high\.mp4|av1\.mp4|master\.m3u8|v[01](?:\.m3u8|-\d+\.ts))$/.test(key)?join(dir,key):join(root,key||'index.html')
  if(!file||!existsSync(file)||!statSync(file).isFile())return res.writeHead(404).end()
  const n=statSync(file).size
  const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
  const start=range?+range[1]:0,end=range&&range[2]?Math.min(+range[2],n-1):n-1
  if(start>end)return res.writeHead(416).end()
  res.setHeader('content-type',types[extname(file)]||'application/octet-stream')
  res.setHeader('Content-Length',end-start+1)
  res.setHeader('Accept-Ranges','bytes')
  if(range)res.setHeader('Content-Range',`bytes ${start}-${end}/${n}`)
  res.writeHead(range?206:200)
  const stream=createReadStream(file,{start,end})
  res.on('close',()=>stream.destroy())
  stream.pipe(res)
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--autoplay-policy=no-user-gesture-required']})
async function run(key){
  const page=await browser.newPage({viewport:{width:3440,height:1660}})
  const cdp=await page.context().newCDPSession(page)
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  let bytes=0,requests=0,codec=null
  await cdp.send('Network.enable')
  await cdp.send('Media.enable')
  cdp.on('Media.playerPropertiesChanged',({properties})=>{
    for(const {name,value} of properties)if(name==='kVideoDecoderName')codec=value
  })
  cdp.on('Network.requestWillBeSent',()=>requests++)
  cdp.on('Network.dataReceived',e=>bytes+=e.dataLength)
  const start=performance.now()
  await page.goto('http://127.0.0.1:'+server.address().port+'/'+key,{waitUntil:'domcontentloaded'})
  for(const s of [...new Set([5,15,30,seconds].filter(t=>t<=seconds))]){
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+s*1000-performance.now())))
    const trace=await page.evaluate(()=>{
      const v=document.querySelector('video')
      return {first:performance.getEntriesByName('first-draw')[0]?.startTime,motion:performance.getEntriesByName('motion')[0]?.startTime,
        error:window.fail,position:v?.currentTime??Number(document.querySelector('input').value)/12,
        dropped:v?.getVideoPlaybackQuality().droppedVideoFrames,size:[v?.videoWidth,v?.videoHeight]}
    })
    console.log(JSON.stringify({key:key||'phase',s,bytes,requests,codec,errors,...trace}))
    assert(!trace.error&&trace.motion&&errors.length===0)
  }
  await page.close()
}
try{
  const results=await Promise.allSettled(['','high','av1','hls'].map(run))
  for(const r of results)if(r.status==='rejected')throw r.reason
}finally{await browser.close();server.close()}
