// Alternate full and incremental presentation in a visible static-site host.
// Canvas submissions are observable here. Physical scanout and energy are not.
import {chromium} from 'playwright'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {openEdition} from './request.mjs'
import {buildLayers} from './build.mjs'
import {pattern,strips} from './layer-fixture.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-layers-'))
const frames=Number(process.env.PP_FRAMES??180)
assert.ok(Number.isInteger(frames)&&frames>=30&&frames<=3600)
const zoom=process.argv.includes('--zoom')
const mixed=process.argv.includes('--mixed')
if(mixed)assert.ok(zoom&&frames>=128,'Use --mixed with --zoom and at least 128 frames')
const display=process.argv.includes('--display')
if(display)assert.ok(zoom&&!mixed&&process.env.WAYLAND_DISPLAY==='phase-display'&&process.env.HEADED==='1','Use virtual-display.sh --layers')
const held=process.argv.includes('--held')
if(held)assert.ok(zoom&&!mixed&&!display,'Use --held with --zoom alone')
const samples=held?['scattered']:mixed?['mixed']:['spot','scattered']
let browser
try{
  buildLayers(root)
  if(process.env.PP_ELEMENT)writeFileSync(join(root,'element.mjs'),readFileSync(process.env.PP_ELEMENT))
  writeFileSync(join(root,'spot.lfb'),strips(zoom?{width:1720,height:720,spacing:1720}:{}))
  writeFileSync(join(root,'scattered.lfb'),pattern(2))
  if(mixed)writeFileSync(join(root,'mixed.lfb'),strips({spots:i=>i<16?300:1}))
  if(zoom)for(const name of samples){
    const scene=await openEdition(readFileSync(join(root,name+'.lfb')),{life:readFileSync(join(root,'life.wasm'))})
    writeFileSync(join(root,name+'.pr'),scene.save({outputWidth:3440,outputHeight:1440,...(held?{phases:{[scene.info.clocks[1]]:[1,3]}}:{})}))
    scene.close()
  }
  browser=await chromium.launch({executablePath:process.env.CHROME,headless:!display,
    args:display?['--enable-gpu','--use-angle=gl','--ozone-platform=wayland']:[]})
  const page=await browser.newPage({reducedMotion:'no-preference',viewport:display?null:zoom?{width:3440,height:1536}:undefined})
  const origin='https://painting.test/'
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin+'/'!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',
      body:'<!doctype html><style>phase-paint,canvas{display:block}</style><body></body>'})
    return route.fulfill({path:join(root,url.pathname)})
  })
  await page.goto(origin)
  if(display){
    const {measure}=await import('./layer-display.mjs')
    await measure(browser,page,samples)
  }else{
    await benchmark(page)
  }
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}

async function benchmark(page){
  await page.evaluate(async()=>{
    await import('./element.mjs')
    const raf=window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame=fn=>raf(stamp=>{
      const trace=window.trace
      if(trace)trace.push([stamp,performance.now()])
      return fn(stamp)
    })
    const put=CanvasRenderingContext2D.prototype.putImageData
    CanvasRenderingContext2D.prototype.putImageData=function(...args){
      window.calls++
      window.area+=args.length===3?args[0].width*args[0].height:args[5]*args[6]
      return put.apply(this,args)
    }
  })
  for(const name of samples){
    for(const mode of mixed?['auto']:['full','auto','auto','full']){
      const row=await page.evaluate(async({name,mode,frames,zoom,held})=>{
        const el=document.createElement('phase-paint')
        const src=name+'.lfb'
        const {load}=await import('./host.mjs')
        const scene=await load(src),reference=await scene.createRenderer()
        for(const [key,value] of Object.entries({src,updates:mode,stats:'',autoplay:''}))el.setAttribute(key,value)
        if(zoom)el.setAttribute('view-src',name+'.pr')
        const times=[]
        let quiet=0,missedQuiet=0,previous,n=0,start,first,patches=0,streak=0,longest=0
        const result=await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(Error('Stalled playback')),frames*100+10000)
          el.addEventListener('error',e=>reject(e.detail))
          window.trace=[]
          el.addEventListener('framesubmit',e=>{try{record(e)}catch(error){reject(error)}})
          function record(e){
            const trace=window.trace
            trace.at(-1).push(Number(e.detail.sample))
            const pose=Number(e.detail.sample%64n),prior=previous
            previous=pose
            if(++n===12){
              trace.splice(0,trace.length-1)
              window.calls=window.area=0
              start=performance.now()
              first=e.detail.sample
            }
            if(n<=12)return
            if(e.detail.updateMode==='patch'){patches++;streak++}
            else streak=0
            longest=Math.max(longest,streak)
            times.push(e.detail.submitMs)
            if(name==='mixed'){
              // Both endpoints are highlights even after skipped samples.
              if(prior>=16&&pose>=16){
                quiet++
                if(e.detail.updateMode!=='patch')missedQuiet++
              }
              const c=el.querySelector('canvas')
              const got=c.getContext('2d').getImageData(0,0,c.width,c.height).data
              const want=reference.draw({sample:e.detail.sample,outputWidth:c.width,outputHeight:c.height})
              const actual=new Uint32Array(got.buffer),expected=new Uint32Array(want.buffer)
              for(let i=0;i<actual.length;i++)if(actual[i]!==expected[i]){
                clearTimeout(timeout)
                return reject(Error('Incorrect mixed presentation at '+[e.detail.sample,i]))
              }
            }
            if(times.length<frames)return
            clearTimeout(timeout)
            const elapsed=performance.now()-start
            const canvas=el.querySelector('canvas'),{width,height}=canvas
            const rgba=canvas.getContext('2d').getImageData(0,0,width,height).data
            const expected=reference.draw({sample:e.detail.sample,outputWidth:width,outputHeight:height,
              ...(held?{phases:{[scene.info.clocks[1]]:[1,3]}}:{})})
            if(!rgba.every((v,i)=>v===expected[i]))return reject(Error('Stale canvas'))
            times.sort((a,b)=>a-b)
            window.trace=null
            const lag=trace.map(([ts,now])=>now-ts).sort((a,b)=>a-b)
            let gaps=0,early=0,skips=0,prev=trace[0][2]
            for(let i=1;i<trace.length;i++){
              const [ts,,sample]=trace[i]
              gaps+=Math.max(0,Math.round((ts-trace[i-1][0])*60/1000)-1)
              if(sample===undefined){early++;continue}
              skips+=sample-prev-1
              prev=sample
            }
            resolve({name,mode,frames,...(name==='mixed'?{quiet,missedQuiet}:{}),width,height,patches,longest,early,gaps,skips,
              lagMs:[.5,.95].map(f=>+lag[Math.floor(f*lag.length)].toFixed(2)),calls:window.calls,pixels:window.area,full:width*height*frames,
              advanced:Number(e.detail.sample-first),fps:+(1000*frames/elapsed).toFixed(2),
              medianMs:times[frames>>1],p95Ms:times[Math.floor(.95*frames)]})
          }
          document.body.replaceChildren(el)
        })
        el.remove()
        reference.close()
        scene.close()
        return result
      },{name,mode,frames,zoom,held})
      console.log(JSON.stringify(row))
      assert.equal(row.advanced,frames+row.skips)
      if(zoom)assert.deepEqual([row.width,row.height],[3440,1440])
      if(mode==='full')assert.equal(row.pixels,row.full)
      else if(name==='spot'){
        assert.equal(row.patches,frames)
        assert.ok(row.pixels<row.full/10)
      }else if(mixed){
        assert.ok(row.patches<frames&&row.longest>3&&row.pixels<row.full&&row.quiet>0)
        assert.equal(row.missedQuiet,0,'Direct draw continued after damage narrowed')
      }else if(zoom){
        const period=held?27:123
        assert.ok(row.patches>=3*Math.floor(frames/period)&&row.patches<=3*Math.ceil(frames/period))
      }
    }
  }
}
