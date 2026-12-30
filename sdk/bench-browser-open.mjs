// Linux Chromium only. Use a fresh browser for each sample so the renderer
// high-water mark cannot include another painting.
import {chromium} from 'playwright'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {crc32} from 'node:zlib'
import assert from 'node:assert/strict'
import {build} from './build.mjs'
import {openEdition} from './request.mjs'

const display=process.env.PP_DISPLAY==='1'
const origin='https://embed.test/'
const request={sample:617n,outputWidth:137,outputHeight:55}
const limits={maxPixels:137*55}
async function measure(dir,id,expected){
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:display?['--enable-unsafe-swiftshader','--use-angle=swiftshader']:[]})
  try{
    const cdp=await browser.newBrowserCDPSession()
    const page=await browser.newPage()
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin+'/'!==origin)return route.abort()
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'})
      if(!/^\/(media\/|panorama\/)?[a-z-]+\.(mjs|pp|wasm)$/.test(url.pathname))return route.abort()
      return route.fulfill({path:join(dir,url.pathname.slice(1))})
    })
    await page.goto(origin)
    if(display)await page.evaluate(async()=>{window.load=(await import('./host.mjs')).load})
    else await page.evaluate(async id=>{
      const get=async name=>new Uint8Array(await (await fetch(name)).arrayBuffer())
      window.openEdition=(await import('./request.mjs')).openEdition
      window.input=await get(id+'.pp')
      window.indexed=await get('pack.wasm')
      window.life=await get('life.wasm')
    },id)
    // A renderer can be a spare. Attribute a user timing event to
    // this page and require its process to survive the measurement.
    const marker='pp-memory-ready',active=new Set()
    cdp.on('Tracing.dataCollected',({value})=>{
      for(const row of value)if(row.name===marker)active.add(row.pid)
    })
    await cdp.send('Tracing.start',{categories:'blink.user_timing'})
    await page.evaluate(name=>{performance.mark(name)},marker)
    const done=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve))
    await cdp.send('Tracing.end')
    await done
    assert.equal(active.size,1,'Expected one renderer emitting the marker')
    const [pid]=active
    const processes=async()=> (await cdp.send('SystemInfo.getProcessInfo')).processInfo
      .filter(p=>p.type==='renderer')
    const peak=()=>Number(readFileSync('/proc/'+pid+'/status','utf8').match(/^VmHWM:\s+(\d+) kB/m)[1])
    const baselineKiB=peak()
    const info=await page.evaluate(async limits=>{
      const t=performance.now()
      if(window.load){
        window.scene=await load('light.pp',{limits})
        const canvas=document.createElement('canvas')
        canvas.width=137
        canvas.height=55
        const renderer=await scene.createRenderer({canvas})
        const gl=canvas.getContext('webgl2')
        if(!gl)throw Error('Missing indexed WebGL2')
        renderer.draw({sample:617n})
        const bottomUp=new Uint8Array(137*55*4)
        gl.readPixels(0,0,137,55,gl.RGBA,gl.UNSIGNED_BYTE,bottomUp)
        if(gl.getError()!==gl.NO_ERROR)throw Error('Indexed readback failed')
        window.rgba=new Uint8Array(bottomUp.length)
        for(let i=0;i<55;i++)
          rgba.set(bottomUp.subarray(137*4*i,137*4*(i+1)),137*4*(54-i))
      }else window.scene=await openEdition(input,{indexed,life,limits})
      return {ms:performance.now()-t,linear:scene.info.memory?.linearBytes,
        passes:scene.info.memory?.inflatePasses}
    },limits)
    const peakKiB=peak()
    const pixels=await page.evaluate(async request=>{
      if(window.rgba)return Array.from(rgba)
      const r=await scene.createRenderer()
      return Array.from(r.draw(scene.restore(scene.save(request))))
    },request)
    assert.ok((await processes()).some(p=>p.id===pid))
    if(process.env.INJECT_OPEN_PIXEL==='1')pixels[0]^=1
    assert.equal(crc32(Uint8Array.from(pixels)),expected,'Chromium pixels differ')
    return {baselineKiB,peakKiB,growthKiB:peakKiB-baselineKiB,...info}
  }finally{await browser.close()}
}

const root=mkdtempSync(join(tmpdir(),'pp-browser-'))
try{
  await build(root)
  const repeats=Number(process.env.PP_REPEATS??3)
  assert.ok(Number.isInteger(repeats)&&repeats>0&&repeats<=49&&repeats%2===1)
  for(const id of display?['light']:['light','fjord','north-mole']){
    const read=name=>readFileSync(join(root,name))
    const scene=await openEdition(read(id+'.pp'),{life:read('life.wasm'),indexed:read('pack.wasm'),limits})
    const r=await scene.createRenderer()
    const expected=crc32(r.draw(request))
    r.close()
    scene.close()
    const results=[]
    for(let i=0;i<repeats;i++)results.push(await measure(process.argv[2]??root,id,expected))
    const median=Object.fromEntries(Object.keys(results[0]).map(k=>
      [k,results.map(row=>row[k]).sort((a,b)=>a-b)[Math.floor(repeats/2)]]))
    console.log(JSON.stringify({id,display,repeats,...median}))
  }
}finally{rmSync(root,{recursive:true,force:true})}
