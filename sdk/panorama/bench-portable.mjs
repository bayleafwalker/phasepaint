// Compare serial full-frame PN01 readers at identical samples and grids.
import {chromium} from 'playwright'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {painting} from './painting.mjs'

const bytes=painting()
const grids=[[1280,535],[3440,1440]]
const requests=grids.flatMap(([w,h])=>Array.from({length:45},(_,sample)=>({w,h,sample})))
const child=spawn(fileURLToPath(new URL('../native/out/bench-portable',import.meta.url)))
const exit=once(child,'close')
let timings=''
child.stderr.on('data',data=>{timings+=data})
child.stdin.end(bytes)
let frame=0,offset=0,hash=createHash('sha256')
for await(const chunk of child.stdout){
  for(let at=0;at<chunk.length;){
    const q=requests[frame],n=q.w*q.h*4
    const take=Math.min(n-offset,chunk.length-at)
    hash.update(chunk.subarray(at,at+take))
    offset+=take
    at+=take
    if(offset===n){
      q.digest=hash.digest('hex')
      hash=createHash('sha256')
      offset=0
      frame++
    }
  }
}
assert.equal((await exit)[0],0,timings)
assert.equal(frame,requests.length)
const rows=timings.trim().split('\n')
assert.equal(rows.length,frame)
for(const [i,q] of requests.entries()){
  const [w,h,sample,ms]=rows[i].split(' ').map(Number)
  assert.deepEqual([w,h,sample],[q.w,q.h,q.sample])
  assert.ok(Number.isFinite(ms)&&ms>0)
  q.native=ms
}

const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage()
  const module=readFileSync(new URL('./index.mjs',import.meta.url))
  await page.route('**/*',route=>{
    switch(route.request().url()){
      case 'https://reader.test/':return route.fulfill({contentType:'text/html',body:'<canvas></canvas>'})
      case 'https://reader.test/index.mjs':return route.fulfill({contentType:'text/javascript',body:module})
      case 'https://reader.test/world':return route.fulfill({body:Buffer.from(bytes)})
      default:return route.abort()
    }
  })
  await page.goto('https://reader.test/')
  for(const [w,h] of grids){
    const result=await page.evaluate(async({w,h,frames,bad,running})=>{
      const {openPanorama}=await import('./index.mjs')
      const scene=openPanorama(new Uint8Array(await (await fetch('/world')).arrayBuffer()))
      const phases=running?Object.fromEntries(scene.info.clocks.filter(c=>c!==running).map(c=>[c,[0,1]])):{}
      const retained=await scene.createRenderer()
      const direct=await scene.createRenderer(),borrow=await scene.createRenderer()
      const canvas=document.querySelector('canvas')
      canvas.width=w;canvas.height=h
      const ctx=canvas.getContext('2d',{alpha:false})
      const image=ctx.createImageData(w,h),copy=ctx.createImageData(w,h)
      const now=()=>performance.now()
      const out=[]
      for(const {sample,digest,native} of frames){
        const q={outputWidth:w,outputHeight:h,sample,phases}
        const times={native}
        for(const first of sample%2?[true,false]:[false,true]){
          const start=now()
          if(first){
            direct.draw(q,image.data)
            times.direct=now()-start
          }else{
            const pixels=borrow.draw(q)
            const drawn=now()
            copy.data.set(pixels)
            const end=now()
            times.draw=drawn-start
            times.copy=end-drawn
            times.combined=end-start
          }
        }
        const before=now()
        const {pixels,rowsDrawn}=retained.updatePanorama(q)
        times.retained=now()-before
        times.rows=rowsDrawn
        if(bad&&sample===1)pixels[0]^=1
        const start=now()
        ctx.putImageData(image,0,0)
        const submitted=now()
        const actual=ctx.getImageData(0,0,w,h)
        times.readback=now()-submitted
        times.submit=submitted-start
        for(const view of [image,copy,actual,{data:pixels}]){
          const d=await crypto.subtle.digest('SHA-256',view.data)
          const hex=Array.from(new Uint8Array(d),x=>x.toString(16).padStart(2,'0')).join('')
          if(hex!==digest)throw Error('Pixel mismatch '+w+'x'+h+' sample '+sample)
        }
        if(sample>=5)out.push(times)
      }
      retained.close();direct.close();borrow.close();scene.close()
      return out
    },{w,h,running:process.env.PP_CLOCK,frames:requests.filter(q=>q.w===w),bad:!!process.env.PP_BAD_PORTABLE})
    const stats={}
    for(const key of Object.keys(result[0])){
      const ms=result.map(row=>row[key]).sort((a,b)=>a-b)
      stats[key]=[(ms[19]+ms[20])/2,ms[37]].map(v=>+v.toFixed(3))
    }
    console.log(JSON.stringify({version:browser.version(),w,h,clock:process.env.PP_CLOCK??"all",rows:stats.rows,medianAndP95Ms:{...stats,rows:undefined}}))
  }
}finally{await browser.close()}
