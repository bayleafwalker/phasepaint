// Run in a fresh Chromium process under taskset. Count all process CPU,
// including the renderer's worker threads. No physical display inference.
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {build} from './build.mjs'

const cpus=readFileSync('/proc/self/status','utf8').match(/^Cpus_allowed_list:\s+(.+)$/m)[1]
const quality=process.argv.includes('--quality')
const changing=process.argv.includes('--changing')
const firstCPU=cpus.match(/^\d+/)[0]
if(changing)assert.notEqual(firstCPU,cpus,'Launch with multiple CPUs for --changing')

// Only change renderer threads belonging to this freshly launched browser.
function constrain(processes,mask){
  const renderers=[...processes.values()].filter(p=>p.type==='renderer')
  assert.ok(renderers.length)
  for(const {id} of renderers){
    let pid=id
    while(pid>1&&pid!==process.pid){
      pid=Number(readFileSync('/proc/'+pid+'/status','utf8').match(/^PPid:\s+(\d+)/m)[1])
    }
    assert.equal(pid,process.pid,'Expected a child of this benchmark')
    execFileSync('taskset',['-apc',mask,String(id)])
    const status=execFileSync('taskset',['-apc',String(id)],{encoding:'utf8'})
    assert.ok(status.trim().split('\n').every(row=>row.endsWith(': '+mask)))
  }
}
const root=mkdtempSync(join(tmpdir(),'pp-cadence-'))
let browser
try{
  await build(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const cdp=await browser.newBrowserCDPSession()
  async function snapshot(){
    const {processInfo}=await cdp.send('SystemInfo.getProcessInfo')
    return new Map(processInfo.map(p=>[p.id,p]))
  }
  const page=await browser.newPage({viewport:{width:3440,height:1550},reducedMotion:'no-preference'})
  const concurrency=await page.evaluate(()=>navigator.hardwareConcurrency)
  const origin='https://cadence.test/'
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin+'/'!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',
      body:'<!doctype html><style>body{margin:0}phase-paint,canvas{display:block;width:100%}</style>'})
    return route.fulfill({path:join(root,url.pathname)})
  })
  await page.goto(origin)
  for(const workers of changing?['auto']:[0,2,4,'auto','auto',4,2,0]){
    await page.evaluate(async ({workers,quality})=>{
      await import('./element.mjs')
      const el=document.createElement('phase-paint')
      el.setAttribute('src','fjord.pp')
      el.setAttribute('workers',workers)
      el.setAttribute('render-width','3440')
      if(quality)el.setAttribute('quality','auto')
      el.setAttribute('stats','')
      el.setAttribute('autoplay','')
      window.events=[]
      window.failure=''
      for(const type of ['workerfallback','error'])el.addEventListener(type,e=>window.failure=e.detail.message)
      el.addEventListener('framesubmit',e=>{
        const {sample,...rest}=e.detail
        window.events.push({sample:Number(sample),...rest})
      })
      document.body.replaceChildren(el)
    },{workers,quality})
    await page.waitForFunction(()=>window.failure||window.events.length>=8)
    assert.equal(await page.evaluate(()=>window.failure),'')
    for(const mask of changing?[cpus,firstCPU,cpus]:[cpus]){
      if(changing)constrain(await snapshot(),mask)
      const before=await snapshot()
      const start=performance.now()
      const rows=await page.evaluate(intervals=>new Promise((resolve,reject)=>{
        const el=document.querySelector('phase-paint')
        const timer=setTimeout(()=>reject(Error('No playback progress')),15000)
        window.events=[]
        function submitted(){
          const events=window.events
          if(events.at(-1).sample-events[0].sample>=intervals){
            clearTimeout(timer)
            el.removeEventListener('framesubmit',submitted)
            if(intervals===48)el.querySelector('button').click()
            resolve(events.slice())
          }
        }
        el.addEventListener('framesubmit',submitted)
      }),changing?192:48)
      const after=await snapshot(),elapsedMs=performance.now()-start
      let cpuMs=0,rendererMs=0
      for(const [id,p] of after){
        const initial=before.get(id)
        if(!initial)continue
        const delta=1000*(p.cpuTime-initial.cpuTime)
        cpuMs+=delta
        if(p.type==='renderer')rendererMs+=delta
      }
      const exited=[...before.keys()].filter(id=>!after.has(id))
      const entered=[...after.keys()].filter(id=>!before.has(id))
      assert.deepEqual(entered,[],'Browser process entered during measurement')
      assert.deepEqual(exited,[],'Browser process exited during measurement')
      assert.ok(cpuMs>0&&rendererMs>0&&cpuMs>=rendererMs)
      const slots=rows.at(-1).sample-rows[0].sample+1
      assert.ok(rows.every((r,i)=>(quality?[3440,2580,1720]:[3440]).includes(r.width)&&r.height*3440===1440*r.width&&r.hz===24&&
        (!i||r.sample>rows[i-1].sample)&&Math.floor(r.selectedMs*r.hz/1000)===r.sample))
      const late=rows.filter(r=>r.selectedMs+r.callbackLagMs+r.submitMs>=(r.sample+1)*1000/r.hz).length
      const submitted=rows.length,onTime=submitted-late
      const sorted=rows.map(r=>r.submitMs).sort((a,b)=>a-b)
      const round=n=>Math.round(n*100)/100
      const runs=[]
      if(changing)for(const r of rows){
        if(runs.at(-1)?.workers!==r.workers||runs.at(-1)?.width!==r.width)runs.push({workers:r.workers,width:r.width,frames:0})
        runs.at(-1).frames++
      }
      console.log(JSON.stringify({cpus,rendererMask:mask,runs:changing?runs:undefined,concurrency,workers,parallelFrames:workers==='auto'?rows.filter(r=>r.workers===2).length:undefined,slots,submitted,skipped:slots-submitted,late,onTime,
        p95:round(sorted[Math.ceil(sorted.length*.95)-1]),elapsedMs:round(elapsedMs),
        cpuMs:round(cpuMs),rendererMs:round(rendererMs),cpuPerSubmit:round(cpuMs/submitted),entered,exited}))
      assert.deepEqual(errors,[])
      assert.equal(await page.evaluate(()=>window.failure),'')
    }
  }
}finally{await browser?.close();rmSync(root,{recursive:true,force:true})}
