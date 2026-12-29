// Fixed 60 Hz requests, measured with the board counter on the host.
// All renderers stay loaded throughout each painting's comparison.
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {readFileSync as file} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {windowEnergy} from '../../experiments/limits/energy.cjs'
import {orders,validate} from './power-report.mjs'

const [sites,videos]=process.argv.slice(2)
const benchmark=JSON.parse(file(new URL('./minute-results.json',import.meta.url)))
const now=()=>Number(process.hrtime.bigint())
const digest=path=>createHash('sha256').update(file(path)).digest('hex')
const emit=data=>console.log(JSON.stringify(data))
const browser=await chromium.launch({executablePath:process.env.CHROME,
  args:['--enable-gpu','--use-angle=vulkan','--enable-features=Vulkan','--disable-vulkan-surface','--ignore-gpu-blocklist']})
const meter=spawn('python3',['-B','experiments/limits/board.py','--activity'],{stdio:['ignore','pipe','inherit']})
const reads=[]
let info
const lines=createInterface({input:meter.stdout})
lines.on('line',line=>{
  const data=JSON.parse(line)
  if(Array.isArray(data))reads.push(data)
  else info=data
})
async function video(path,offset){
  const child=spawn('ffmpeg',['-nostdin','-v','error','-stats_period','0.1','-readrate','1',
    '-readrate_initial_burst','0','-ss',String(offset/60),'-hwaccel','cuda','-hwaccel_output_format','cuda',
    '-c:v','h264_cuvid','-i',path,'-frames:v','390','-pix_fmt','+cuda','-c:v','wrapped_avframe',
    '-progress','pipe:1','-f','null','-'],{stdio:['ignore','pipe','inherit'],timeout:25000})
  let start,end,n
  const exit=once(child,'close')
  for await(const line of createInterface({input:child.stdout})){
    if(!line.startsWith('frame='))continue
    n=Number(line.slice(6))
    if(n>=120)start??={time:now(),n}
    if(n>=360)end??={time:now(),n}
  }
  assert.equal((await exit)[0],0)
  assert.equal(n,390)
  return {left:start.time,right:end.time,draws:end.n-start.n,first:start.n,last:end.n}
}
async function prepare(page,site){
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),f=url.pathname.slice(1)
    if(url.origin!=='https://study.test')return route.abort()
    if(!f)return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
    if(f==='scatter.mjs')return route.fulfill({path:resolve('sdk/tiles/scatter.mjs')})
    if(!/^([0-8]\.pp|edition\.pt|ground\.png|life\.wasm|(?:media\/index|host|core|resident|edition|program)\.mjs)$/.test(f))
      return route.abort()
    return route.fulfill({path:resolve(site,f)})
  })
  await page.goto('https://study.test/')
  const meta=await page.evaluate(async()=>{
    const {openTiles}=await import('./edition.mjs')
    const {open}=await import('./core.mjs')
    const {get}=await import('./host.mjs')
    const {scatter}=await import('./scatter.mjs')
    const {resident}=await import('./resident.mjs')
    const surface=()=>new OffscreenCanvas(3840,2160)
    const cpu=surface(),packed=surface(),raw=surface(),compact=surface()
    const {tiles,w,h,ctx}=await openTiles(await get('edition.pt'),{canvas:cpu,get,open,patches:'batch'})
    const upload=scatter(packed,w,h)
    const original=resident(raw,tiles,{avoidSoftware:true})
    const indexed=resident(compact,tiles,{avoidSoftware:true,compact:true,indexedBase:true})
    const contexts={resident:raw.getContext('webgl2'),compact:compact.getContext('webgl2'),packed:packed.getContext('webgl2')}
    const gl=contexts.compact
    const device=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    const pixel=new Uint8Array(4)
    function draw(mode,sample){
      const req={sample}
      if(mode==='resident')return original.draw(req)
      if(mode==='compact')return indexed.draw(req)
      if(mode==='paused')return
      for(const [i,tile] of tiles.entries()){
        const x=i%3*w,y=Math.floor(i/3)*h
        if(mode==='packed')upload.upload(x,y,tile.renderer.patch(req))
        else{
          const data=tile.renderer.draw(req)
          tile.image??=new ImageData(data,w,h)
          ctx.putImageData(tile.image,x,y)
        }
      }
    }
    function sync(mode){
      if(mode==='canvas')ctx.getImageData(0,0,1,1)
      const g=contexts[mode]
      if(g){
        g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,pixel)
        if(g.getError()||g.isContextLost())throw Error('GPU failed')
      }
    }
    window.run=async([mode,offset,length])=>{
      const start=performance.now()
      let draws=0,last=-1,late=0
      while(true){
        const dt=performance.now()-start
        if(dt>=length/0.06)break
        const n=Math.floor(dt*.06)
        if(n>last){
          draw(mode,offset+n)
          if(n>last+1)late+=n-last-1
          last=n;draws++
        }
        const wait=start+(last+1)/.06-performance.now()
        if(wait>0)await new Promise(r=>setTimeout(r,wait))
      }
      sync(mode)
      return {draws:mode==='paused'?0:draws,last,first:0,late}
    }
    for(const mode of ['canvas','packed','resident','compact']){
      draw(mode,0);draw(mode,1);sync(mode)
    }
    return {device,original:original.bytes,compact:indexed.bytes}
  })
  await page.context().setOffline(true)
  return meta
}
try{
  for(const name of ['coalglow','rainlight']){
    const site=join(sites,name),path=join(videos,name,'h264-20.mp4')
    const ref=benchmark.prints[name]
    assert.equal(digest(path),ref.renditions['h264-20'].encode.media.sha256)
    assert.equal(digest(join(site,'edition.pt')),ref.edition)
    const page=await browser.newPage()
    const meta=await prepare(page,site)
    assert(info&&meta.device.includes('3090'))
    emit({name,info,meta,browser:browser.version(),edition:ref.edition,wasm:digest(join(site,'life.wasm'))})
    for(const [block,order] of orders.entries()){
      const offset=block*540
      for(const mode of order){
        reads.length=0
        let stats
        if(mode==='nvdec')stats=await video(path,offset)
        else{
          await page.evaluate(args=>window.run(args),[mode,offset,120])
          const left=now()
          const data=await page.evaluate(args=>window.run(args),[mode,offset+120,240])
          stats={...data,left,right:now()}
        }
        await delay(50)
        const {left,right,...work}=stats
        const samples=reads.filter(r=>r[0]>=left&&r[1]<=right)
        const mean=k=>samples.reduce((sum,r)=>sum+r[k],0)/samples.length
        const row={name,block,mode,offset,...work,seconds:(right-left)/1e9,
          ...windowEnergy(reads,left,right),gpu:mean(3),memory:mean(4),decoder:mean(5)}
        validate(row)
        emit(row)
      }
    }
    await page.close()
  }
}finally{
  lines.close()
  meter.kill()
  await browser.close()
}
