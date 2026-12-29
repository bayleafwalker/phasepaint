// Measure one local Night Mail surface. Chromium display events are compositor
// feedback, including emulated feedback on headless surfaces.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {once}=require('node:events')
const local=require('../giga/local.cjs')

const round=n=>Math.round(n*1000)/1000
function summary(values){
  assert.ok(values.every(x=>Number.isFinite(x)&&x>=0),'Invalid timing')
  const s=values.slice().sort((a,b)=>a-b)
  return s.length?{count:s.length,p50:round(s[s.length>>1]),p95:round(s[Math.floor(.95*s.length)]),max:round(s.at(-1))}:null
}
function report(trace,samples){
  const mark=name=>{
    const stamps=trace.filter(e=>e.name===name)
    assert.equal(stamps.length,1,'Missing or ambiguous '+name)
    return stamps[0].ts
  }
  const start=mark('night-start'),stop=mark('night-stop'),ms=(stop-start)/1000
  assert.ok(ms>=490&&ms<6000,'Invalid window')
  const frames=trace.filter(e=>e.name==='Display::FrameDisplayed'&&e.ph==='I'&&e.ts>=start&&e.ts<stop)
  assert.ok(frames.length>1,'No usable compositor feedback')
  assert.equal(new Set(frames.map(e=>e.pid+':'+e.tid)).size,1,'Multiple compositor threads')
  const times=frames.map(e=>e.ts).sort((a,b)=>a-b)
  const gaps=times.slice(1).map((t,i)=>(t-times[i])/1000)
  assert.ok(samples.cpu.length>1&&samples.intervals.length>=samples.cpu.length,'No usable draws')
  for(const key of ['palette','upload'])assert.equal(samples.cpu.length,samples[key].length)
  assert.ok(!samples.timer||samples.gpu.length,'GPU timer gave no valid result')
  return {
    ms:round(ms),submittedPerSecond:round(1000*samples.cpu.length/ms),
    compositorEventsPerSecond:round(1000*times.length/ms),compositorIntervalsMs:summary(gaps),
    callbacksMs:summary(samples.intervals),submitMs:summary(samples.cpu),
    bloodPaletteMs:summary(samples.palette),textureUploadCallMs:summary(samples.upload),
    asyncGpuMs:summary(samples.gpu),physicalPresentation:null
  }
}

async function measure(){
  const uncapped=process.argv.includes('--uncapped')
  const headless=process.env.HEADED!=='1'
  const browser=await chromium.launch({executablePath:process.env.CHROME,headless,
    args:['--enable-gpu','--use-angle=gl','--ozone-platform=wayland',
      ...(uncapped?['--disable-frame-rate-limit','--disable-gpu-vsync']:[])]})
  try{
    const page=await browser.newPage({viewport:{width:3440,height:1440}})
    await local(page,true)
    await page.goto('http://127.0.0.1:8080/experiments/giga/?still')
    await page.waitForFunction(()=>window.probe?.submitted>0,null,{timeout:15000})
    const meta=await page.evaluate(()=>{
      const {gl,engine}=probe
      return {engine,isolated:crossOriginIsolated,renderer:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        size:[gl.drawingBufferWidth,gl.drawingBufferHeight]}
    })
    assert.equal(meta.engine,'blood')
    assert.equal(meta.isolated,true)
    assert.deepEqual(meta.size,[3440,1440])
    assert.match(meta.renderer,/NVIDIA|Intel|AMD|Apple/)
    assert.doesNotMatch(meta.renderer,/SwiftShader|llvmpipe|software/i)
    const cdp=await browser.newBrowserCDPSession()
    const result={...meta,browser:browser.version(),headless,uncapped}
    const trace=[]
    cdp.on('Tracing.dataCollected',({value})=>{
      for(const e of value)if(['night-start','night-stop','Display::FrameDisplayed'].includes(e.name))trace.push(e)
    })
    await page.keyboard.press('Space')
    for(const [name,key] of [['overview','Escape'],['room','r']]){
      await page.keyboard.press(key)
      await page.waitForTimeout(500)
      assert.equal(await page.evaluate(()=>probe.view[2]),name==='room'?.25:20)
      trace.length=0
      await cdp.send('Tracing.start',{categories:'viz,blink.user_timing',transferMode:'ReportEvents'})
      const samples=await page.evaluate(()=>probe.sample(1500))
      const ended=once(cdp,'Tracing.tracingComplete',{signal:AbortSignal.timeout(10000)})
      await cdp.send('Tracing.end')
      const [end]=await ended
      assert.ok(!end.dataLossOccurred,'Trace loss')
      if(process.argv.includes('--inject'))trace.length=0
      result[name]=report(trace,samples)
    }
    console.log(JSON.stringify(result,null,2))
  }finally{await browser.close()}
}
if(require.main===module)measure().catch(e=>{console.error(e);process.exitCode=1})
module.exports={report}
