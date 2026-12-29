// Observe real elapsed playback. No virtual clock, seeking or injected frames.
import {chromium} from 'playwright'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
const [src,out]=process.argv.slice(2).map(p=>resolve(p))
const root=join(out,'site')
const hash=data=>createHash('sha256').update(data).digest('hex')
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'no-preference'})
  const origin='https://coal.test',requests=[],errors=[]
  page.on('pageerror',err=>errors.push(String(err)))
  page.on('crash',()=>errors.push('crash'))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),name=url.pathname.slice(1)||'index.html'
    requests.push(name)
    if(url.origin!==origin)return route.abort()
    return route.fulfill({path:join(root,name)})
  })
  await page.addInitScript(()=>{
    const stats=window.observed={draws:0,last:0,first:0,maxGap:0,hidden:0}
    const write=CanvasRenderingContext2D.prototype.putImageData
    CanvasRenderingContext2D.prototype.putImageData=function(...args){
      const ret=write.apply(this,args),now=performance.now()
      if(!stats.draws)stats.first=now
      else stats.maxGap=Math.max(stats.maxGap,now-stats.last)
      stats.last=now
      stats.draws++
      return ret
    }
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stats.hidden++})
  })
  await page.goto(origin)
  await page.waitForFunction(()=>document.querySelector('input').valueAsNumber>0)
  const count=requests.length
  await page.context().setOffline(true)
  console.log(JSON.stringify({start:new Date(),chromium:browser.version(),
    assets:Object.fromEntries(requests.map(name=>[name,hash(readFileSync(join(root,name)))]))}))
  const begin=performance.now()
  let previous=-1,frames=0
  for(let i=0;;i++){
    const target=begin+(i===180?10803000:i*60000)
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,target-performance.now())))
    const data=await page.evaluate(async()=>{
      const ctx=document.querySelector('canvas').getContext('2d')
      const n=document.querySelector('input').valueAsNumber
      const rgba=ctx.getImageData(0,0,3840,2160).data
      const stats={...window.observed,n,elapsed:performance.now()-window.observed.first,
        button:document.querySelector('#play').textContent,heap:performance.memory?.usedJSHeapSize}
      window.observed.maxGap=0
      stats.digest=new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)).toHex()
      return stats
    })
    const ref=execFileSync(join(out,'coal'),[src,join(out,'fuel.bin'),String(data.n)],{maxBuffer:34000000})
    const native=hash(ref)
    console.log(JSON.stringify({minute:i,utc:new Date(),...data,native}))
    assert.equal(data.digest,native)
    assert.equal(data.hidden,0)
    assert.equal(requests.length,count)
    assert.deepEqual(errors,[])
    assert(data.n>previous&&data.draws>frames)
    assert(Math.abs(data.n-Math.min(648000,data.elapsed*.06))<180)
    if(data.n===648000){
      assert.equal(data.button,'Replay')
      assert(data.elapsed>=10800000)
      console.log(JSON.stringify({complete:true,draws:data.draws,checks:i+1}))
      break
    }
    assert.equal(data.button,'Pause')
    assert(i<=180)
    previous=data.n
    frames=data.draws
  }
}finally{await browser.close()}
