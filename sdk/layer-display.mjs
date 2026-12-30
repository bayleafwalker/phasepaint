// Local virtual display only. Separate tracing from board and CPU measurements.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {windowEnergy} from '../experiments/limits/energy.cjs'

const now=()=>Number(process.hrtime.bigint())
const round=x=>Math.round(x*100)/100
export function feedback(events){
  const mark=name=>{
    const hits=events.filter(e=>e.name===name)
    assert.equal(hits.length,1,name)
    return hits[0].ts
  }
  const first=mark('layers-start'),last=mark('layers-stop')
  assert.ok(last-first>=3000000&&last-first<=5000000,'Invalid trace duration')
  const rows=events.filter(e=>e.name==='Display::FrameDisplayed'&&e.ph==='I'&&e.ts>=first&&e.ts<last)
  assert.ok(rows.length>1,'Missing compositor feedback')
  assert.equal(new Set(rows.map(e=>e.pid+':'+e.tid)).size,1,'Multiple compositor threads')
  const times=rows.map(e=>e.ts).sort((a,b)=>a-b)
  const gaps=times.slice(1).map((t,i)=>(t-times[i])/1000).sort((a,b)=>a-b)
  return {eventsPerSecond:round(1e6*rows.length/(last-first)),p95GapMs:round(gaps[Math.floor(.95*gaps.length)]),physical:null}
}

export function cpu(before,after){
  assert.deepEqual(new Set(before.keys()),new Set(after.keys()),'Browser process churn')
  let total=0
  for(const [id,p] of after){
    const delta=p.cpuTime-before.get(id).cpuTime
    assert.ok(delta>=0,'CPU counter reset')
    total+=delta
  }
  return total
}

export async function measure(browser,page,samples){
  const tracing=process.argv.includes('--trace')
  const cdp=await browser.newBrowserCDPSession()
  const snapshot=async()=>new Map((await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p=>[p.id,p]))
  const events=[],reads=[]
  cdp.on('Tracing.dataCollected',({value})=>{
    for(const e of value)if(['layers-start','layers-stop','Display::FrameDisplayed'].includes(e.name))events.push(e)
  })
  const info=await cdp.send('SystemInfo.getInfo')
  const renderer=info.gpu.auxAttributes.glRenderer
  assert.match(renderer,/NVIDIA/)
  console.log(JSON.stringify({renderer,browser:browser.version(),tracing,canvas:info.gpu.featureStatus.canvas}))
  let device,meter
  if(!tracing){
    meter=spawn('python3',[fileURLToPath(new URL('../experiments/limits/board.py',import.meta.url)),'--activity'],{stdio:['ignore','pipe','inherit']})
    createInterface({input:meter.stdout}).on('line',line=>{
      if(!device)device=JSON.parse(line).device
      else reads.push(JSON.parse(line))
    })
  }
  try{
    await page.evaluate(async()=>{
      document.body.style.margin='0'
      document.body.style.overflow='hidden'
      await import('./element.mjs')
    })
    for(const name of samples){
      const orders=tracing?[['full','auto']]:[['paused','full','auto'],['auto','full','paused']]
      for(const order of orders)for(const mode of order){
        await page.evaluate(({name,mode})=>new Promise((resolve,reject)=>{
          const el=document.createElement('phase-paint')
          window.state={count:0,sample:0,patches:0}
          el.addEventListener('error',e=>reject(e.detail))
          el.addEventListener('framesubmit',({detail})=>{
            state.count++
            state.sample=Number(detail.sample)
            if(detail.updateMode==='patch')state.patches++
            resolve()
          })
          el.setAttribute('stats','')
          if(mode!=='paused')el.setAttribute('autoplay','')
          el.setAttribute('updates',mode==='auto'?'auto':'full')
          el.setAttribute('src',name+'.lfb')
          el.setAttribute('view-src',name+'.pr')
          document.body.replaceChildren(el)
          setTimeout(()=>reject(Error('No first frame')),10000)
        }),{name,mode})
        await page.waitForTimeout(1500)
        if(tracing){
          events.length=0
          await cdp.send('Tracing.start',{categories:'viz,blink.user_timing',transferMode:'ReportEvents'})
        }
        const read=mark=>page.evaluate(mark=>{
          const c=document.querySelector('canvas'),box=c.getBoundingClientRect()
          if(document.hidden||c.width!==3440||c.height!==1440||box.left<0||box.top<0||
             box.right>innerWidth||box.bottom>innerHeight)throw Error('Invisible or clipped canvas '+[innerWidth,innerHeight])
          performance.mark(mark)
          return {...state}
        },mark)
        const before=await snapshot(),a=await read('layers-start'),left=now()
        await page.waitForTimeout(3500)
        const right=now(),b=await read('layers-stop'),after=await snapshot()
        const seconds=(right-left)/1e9,count=b.count-a.count
        assert.ok(seconds>=3.49&&seconds<4)
        assert.ok(mode==='paused'?count===0&&b.sample===0:count>1&&b.sample-a.sample>=count)
        const result={name,mode,seconds:round(seconds),fps:round(count/seconds),patches:b.patches-a.patches,
          skipped:b.sample-a.sample-count,browserCores:round(cpu(before,after)/seconds)}
        if(tracing){
          const done=once(cdp,'Tracing.tracingComplete',{signal:AbortSignal.timeout(10000)})
          await cdp.send('Tracing.end')
          assert.ok(!(await done)[0].dataLossOccurred)
          result.compositor=feedback(events)
        }else{
          assert.ok(device&&renderer.includes(device),'Meter and display differ')
          result.boardWatts=windowEnergy(reads,left,right).watts
          result.maxDecoderPercent=Math.max(...reads.filter(([t])=>t>=left&&t<=right).map(r=>r[5]))
          reads.length=0
        }
        console.log(JSON.stringify(result))
      }
    }
  }finally{meter?.kill()}
}
