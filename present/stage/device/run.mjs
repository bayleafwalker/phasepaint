// A physical-display run is always explicit. Only the temporary browser's
// presentation feedback goes to the trace. No network or global system logs.
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {feedback,cpu as groupCounter,pressure} from '../../display-feedback.mjs'
import {openMeter} from '../../display-meter.mjs'
import {probe} from './probe.mjs'
import {browserMs,edition,hashes,order,recordWindow,endGaps} from './trial.mjs'

const [input,option]=process.argv.slice(2)
assert(input&&['--display','--smoke','--headless','--diagnose'].includes(option)&&process.env.CHROME,
  'Set CHROME and supply a built publication directory and --smoke, --display, --headless or --diagnose')
const smoke=option==='--smoke'
const diagnose=option==='--diagnose'
const {data,hashes:sha256}=edition(input)
const display=option==='--display'||smoke
const meter=display?openMeter():null
const work=mkdtempSync(join(tmpdir(),'phasepaint-stage-'))
const trace=join(work,'feedback'),wrapper=join(work,'launch')
const output={complete:false,display,smoke,sha256,device:meter?.device,meter:meter?.meta,setup:[],windows:[]}
if(diagnose)output.diagnosticTimerMs=100
const origin='https://phasepaint.invalid'
const blocked=[],errors=[],requested=new Set()
let browser
try{
  if(display)writeFileSync(wrapper,`#!/usr/bin/env bash
exec env WAYLAND_DEBUG=client "$CHROME" "$@" 2> >(grep --line-buffered wp_presentation > "$PP_LOG")
`,{mode:0o700})
  browser=await chromium.launch(display?{executablePath:wrapper,headless:false,env:{...process.env,PP_LOG:trace},
    args:['--ozone-platform=wayland','--use-gl=angle','--use-angle=gl','--disable-background-networking','--window-size=960,580','--app=about:blank']}
    :{executablePath:process.env.CHROME,headless:true,args:['--disable-gpu','--disable-background-networking']})
  output.browser=browser.version()
  const page=await browser.newPage({offline:true,serviceWorkers:'block',reducedMotion:'no-preference',
    viewport:{width:960,height:580},deviceScaleFactor:1})
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    const file=url.pathname==='/'?'/index.html':url.pathname
    if(url.origin!==origin||!data.has(file)){
      blocked.push(file)
      await route.abort()
      return
    }
    const ext=file.split('.').at(-1)
    const type={js:'text/javascript',mjs:'text/javascript',css:'text/css',html:'text/html; charset=utf-8',
      png:'image/png',wasm:'application/wasm'}[ext]||'application/octet-stream'
    requested.add(file)
    await route.fulfill({body:data.get(file),contentType:type})
  })
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(probe)
  const cdp=await browser.newBrowserCDPSession()
  const cpu=async()=>(await cdp.send('SystemInfo.getProcessInfo')).processInfo
  const metrics=await page.context().newCDPSession(page)
  const gl=display&&await page.evaluate(()=>{
    const gl=document.createElement('canvas').getContext('webgl')
    const info=gl.getExtension('WEBGL_debug_renderer_info')
    const name=gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    gl.getExtension('WEBGL_lose_context').loseContext()
    return name
  })
  if(display)await meter.verify(browser,gl)
  const check=()=>{assert.deepEqual(errors,[]);assert.deepEqual(blocked,[])}
  async function prepare(mode){
    await page.goto('about:blank')
    const setup={mode}
    output.setup.push(setup)
    const start=performance.now()
    await page.goto(origin+'/#'+hashes[mode])
    await page.locator('main canvas').waitFor({state:'visible',timeout:30000})
    setup.canvasMs=performance.now()-start
    await page.evaluate(async()=>{
      await document.fonts.ready
      document.body.inert=true
      document.title='Phasepaint display measurement · close window to stop'
      const note=document.createElement('small')
      note.textContent='Local Phasepaint display measurement · controls locked · close window to stop'
      note.style.cssText='position:fixed;left:0;right:0;bottom:0;color:white;background:#10152c;text-align:center;font:12px/16px sans-serif'
      document.body.append(note)
    })
    await wait(1000)
    check()
  }
  if(display&&!smoke){
    await prepare('sailing')
    // Wayland can discard an obscured Chromium surface even while the DOM
    // reports visibility. Require a live surface before timing the holds.
    const start=Number(process.hrtime.bigint())/1e6
    let end=start
    do{
      const a=end
      await wait(2200)
      end=Number(process.hrtime.bigint())/1e6
      const gap=endGaps(readFileSync(trace,'utf8'),a,end)
      if(gap<500)break
      if(end-start>=60000)throw Error('No visible presentation surface during warmup')
      console.error('Waiting for visible presentation feedback')
    }while(true)
  }
  for(const [mode,duration,count=1] of order(smoke)){
    await prepare(mode)
    for(let i=0;i<count;i++){
      const before=await cpu()
      const base=groupCounter()
      const a=meter?.read()
      const counts=await page.evaluate(input=>window.measureStage(input),{mode,duration,diagnose})
      const b=meter?.read()
      const group=pressure(base,groupCounter())
      const after=await cpu()
      const row={mode,duration,...counts,...browserMs(before,after,mode==='still'),group}
      const {nodes,jsEventListeners}=await metrics.send('Memory.getDOMCounters')
      const {usedSize}=await metrics.send('Runtime.getHeapUsage')
      row.memory={nodes,jsEventListeners,usedSize}
      if(display){
        await wait(150)
        const log=readFileSync(trace,'utf8')
        try{Object.assign(row,feedback(log,a,b,mode!=='still'))}
        catch(e){
          // A missing active surface can still leave useful raw counters.
          // Never bypass clock or meter checks to reconstruct those values.
          output.rejected={row,reason:e.message}
          try{Object.assign(row,feedback(log,a,b,false),{edgeMs:endGaps(log,a.ms,b.ms)})}catch{}
          console.error('Rejected observation',mode,row)
          console.error('Discarded callbacks since launch',log.match(/\.discarded\(\)/g)?.length??0)
          throw e
        }
        if(mode!=='still')row.edgeMs=endGaps(log,a.ms,b.ms)
      }
      check()
      recordWindow(output,row)
      console.error(mode,i+1,'writes',row.writes,'changed',row.updates,
        display?'presented '+row.presentations+' W '+(row.estimatedWatts??row.watts).toFixed(2):'headless')
    }
    if(mode==='post'){
      output.continuous=await page.evaluate(()=>window.finishStage())
      assert(output.continuous.elapsedMs>=duration*count-2&&output.continuous.maxGapMs<=2000,'Broken hold')
      assert(output.continuous.writes>=output.windows.filter(r=>r.mode==='post').reduce((n,r)=>n+r.writes,0))
      check()
    }
  }
  output.requested=[...requested].sort()
  output.complete=true
}finally{
  meter?.close()
  console.log(JSON.stringify(output,(_,n)=>Number.isFinite(n)?Number(n.toFixed(3)):n,2))
  await browser?.close()
  rmSync(work,{recursive:true,force:true})
}
