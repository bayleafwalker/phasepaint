// Alternate full and incremental presentation in a visible static-site host.
// Canvas submissions are observable here. Physical scanout and energy are not.
import {chromium} from 'playwright'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {buildLayers} from './build.mjs'
import {pattern,strips} from './layer-fixture.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-layers-'))
const frames=Number(process.env.PP_FRAMES??180)
assert.ok(Number.isInteger(frames)&&frames>=30&&frames<=3600)
let browser
try{
  buildLayers(root)
  writeFileSync(join(root,'spot.lfb'),strips())
  writeFileSync(join(root,'scattered.lfb'),pattern(2))
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({reducedMotion:'no-preference'})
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
  await page.evaluate(async()=>{
    await import('./element.mjs')
    const put=CanvasRenderingContext2D.prototype.putImageData
    CanvasRenderingContext2D.prototype.putImageData=function(...args){
      window.calls++
      window.area+=args.length===3?args[0].width*args[0].height:args[5]*args[6]
      return put.apply(this,args)
    }
  })
  for(const name of ['spot','scattered']){
    for(const mode of ['full','auto','auto','full']){
      const row=await page.evaluate(async({name,mode,frames})=>{
        const el=document.createElement('phase-paint')
        const src=name+'.lfb'
        const {load}=await import('./host.mjs')
        const scene=await load(src),reference=await scene.createRenderer()
        for(const [key,value] of Object.entries({src,updates:mode,stats:'',autoplay:''}))el.setAttribute(key,value)
        const times=[]
        let n=0,start,first
        const result=await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(Error('Stalled playback')),frames*100+10000)
          el.addEventListener('error',e=>reject(e.detail))
          el.addEventListener('framesubmit',e=>{
            if(++n===12){
              window.calls=window.area=0
              start=performance.now()
              first=e.detail.sample
            }
            if(n<=12)return
            times.push(e.detail.submitMs)
            if(times.length<frames)return
            clearTimeout(timeout)
            const elapsed=performance.now()-start
            const canvas=el.querySelector('canvas'),{width,height}=canvas
            const rgba=canvas.getContext('2d').getImageData(0,0,width,height).data
            const expected=reference.draw({sample:e.detail.sample})
            if(!rgba.every((v,i)=>v===expected[i]))return reject(Error('Stale canvas'))
            times.sort((a,b)=>a-b)
            resolve({name,mode,frames,calls:window.calls,pixels:window.area,full:width*height*frames,
              advanced:Number(e.detail.sample-first),fps:+(1000*frames/elapsed).toFixed(2),
              medianMs:times[frames>>1],p95Ms:times[Math.floor(.95*frames)]})
          })
          document.body.replaceChildren(el)
        })
        el.remove()
        reference.close()
        scene.close()
        return result
      },{name,mode,frames})
      console.log(JSON.stringify(row))
      if(mode==='full')assert.equal(row.pixels,row.full)
      else if(name==='spot')assert.ok(row.pixels<row.full/10)
    }
  }
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
