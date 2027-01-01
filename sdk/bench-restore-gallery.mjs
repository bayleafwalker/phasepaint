// Restore four parked paintings beside a continuously playing fifth view.
// Measure actual canvas writes through the first live write after restoration.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {packMedia} from './media/index.mjs'
import {pattern} from './layer-fixture.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-resume-')),file=name=>join(root,name)
const repeats=Number(process.env.PP_REPEATS??5)
assert.ok(Number.isInteger(repeats)&&repeats>0&&repeats<=21&&repeats%2)
async function run(kind){
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage({viewport:{width:1200,height:800}})
    page.setDefaultTimeout(10000)
    const requests=[],errors=[]
    page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
    await page.route('https://restore.test/**',route=>{
      const name=new URL(route.request().url()).pathname.slice(1)
      requests.push(name)
      return route.fulfill({path:file(name)})
    })
    await page.addInitScript(()=>{
      window.writes=new Map()
      const draw=CanvasRenderingContext2D.prototype.putImageData
      CanvasRenderingContext2D.prototype.putImageData=function(...args){
        if(!writes.has(this.canvas))writes.set(this.canvas,[])
        writes.get(this.canvas).push(performance.now())
        return draw.apply(this,args)
      }
    })
    await page.goto('https://restore.test/'+kind+'.html')
    await page.waitForFunction(()=>writes.size===5)
    await page.evaluate(async()=>{
      const [live,...cards]=document.querySelectorAll('phase-paint')
      window.cards=cards
      window.liveTimes=writes.get(live.querySelector('canvas'))
      window.saved=[]
      window.parked=window.active=window.peak=0
      window.ready=[]
      for(const [i,el] of cards.entries()){
        await el.seek(617+i)
        saved.push(Array.from(el.saveView()))
        el.addEventListener('residencychange',({detail:{state}})=>{
          if(state==='suspended')parked++
          if(state==='restoring')peak=Math.max(peak,++active)
          if(state==='resident'){active--;ready.push(performance.now())}
        })
      }
      for(const el of cards)el.style.transform='translateY(2000px)'
    })
    await page.waitForFunction(()=>parked===4&&liveTimes.length>8)
    if(process.env.PP_SCHEDULE)await page.evaluate(mode=>{
      const post=scheduler.postTask.bind(scheduler)
      const yieldTask=scheduler.yield.bind(scheduler)
      if(mode==='timer')scheduler.postTask=undefined
      else if(mode==='yield')scheduler.postTask=yieldTask
      else if(mode==='background')scheduler.postTask=(f,o)=>post(f,{...o,priority:'background'})
      else if(mode==='frame')scheduler.postTask=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
      else throw Error('Unknown schedule')
    },process.env.PP_SCHEDULE)
    if(process.env.PP_STAGES)await page.evaluate(()=>{
      // Only new modules belong to the four returning views.
      window.stages={}
      document.addEventListener("restoreerror",e=>{throw e.detail},true)
      const instantiate=WebAssembly.instantiate
      WebAssembly.instantiate=async(...args)=>{
        const {instance,module}=await instantiate(...args)
        const exports={...instance.exports}
        for(const [name,fn] of Object.entries(exports)){
          if(typeof fn!=='function')continue
          exports[name]=(...inputs)=>{
            const before=performance.now()
            const result=fn(...inputs)
            ;(window.stages[name]??=[]).push(performance.now()-before)
            return result
          }
        }
        return {module,instance:{exports}}
      }
    })
    const initial=requests.length
    await page.context().setOffline(true)
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
      window.start=performance.now()
      for(const el of cards)el.style.transform=''
      resolve()
    })))
    await page.waitForFunction(()=>ready.length===4&&cards.every(el=>
      writes.get(el.querySelector('canvas')).at(-1)>start&&liveTimes.at(-1)>writes.get(el.querySelector('canvas')).at(-1)))
    const result=await page.evaluate(async()=>{
      const last=Math.max(...cards.map(el=>writes.get(el.querySelector('canvas')).at(-1)))
      const first=liveTimes.findIndex(t=>t>=start)
      const end=liveTimes.findIndex(t=>t>=last)
      const gaps=liveTimes.slice(first,end+1).map((t,i)=>t-liveTimes[first+i-1])
      const rows=await Promise.all(cards.map(async(el,i)=>{
        const record=Array.from(el.saveView())
        if(String(record)!==String(saved[i]))throw Error('Restore changed PR01')
        const c=el.querySelector('canvas')
        const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
        return {record,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))}
      }))
      return {rows,peak,active,stages:window.stages,gap:Math.max(...gaps),first:ready[0]-start,last:last-start}
    })
    assert.deepEqual(errors,[])
    assert.equal(requests.length,initial)
    assert.equal(result.peak,2)
    assert.equal(result.active,0)
    assert.ok(Number.isFinite(result.gap)&&result.gap>0&&result.last>=result.first)
    for(const {record,hash} of result.rows){
      writeFileSync(file('view.pr'),Buffer.from(record))
      const pixels=execFileSync('sdk/native/out/mole',[file(kind+'.pp'),'--request',file('view.pr')],{maxBuffer:6*1024*1024})
      assert.deepEqual(hash,Array.from(createHash('sha256').update(pixels).digest()))
    }
    if(result.stages){
      const samples=pattern=>Object.entries(result.stages).filter(([k])=>pattern.test(k)).flatMap(([,v])=>v)
      for(const [key,re] of [['index',/_index$/],['draw',/_(draw|project|view|over)$/]]){
        const values=samples(re)
        assert.equal(values.length,4,JSON.stringify(Object.keys(result.stages)))
        result[key]=Math.max(...values)
      }
      result.unpack=samples(/_chunk$/).reduce((a,b)=>a+b,0)/4
    }
    return result
  }finally{await browser.close()}
}
try{
  await build(root)
  writeFileSync(file('live.pp'),await packMedia(pattern(1)))
  writeFileSync(file('layers.pp'),await packMedia(gzipSync(pattern(2))))
  const kinds=['layers','light'],rows={layers:[],light:[]}
  for(const kind of kinds)writeFileSync(file(kind+'.html'),`<!doctype html>
    <style>body{display:grid;grid-template-columns:repeat(3,350px)}phase-paint{height:220px}canvas{display:block;width:335px}</style>
    <script type=module src="./element.mjs"></script>
    <phase-paint portable autoplay src="live.pp"></phase-paint>`+
    `<phase-paint portable suspend-after="0" src="${kind}.pp"></phase-paint>`.repeat(4))
  for(let i=0;i<repeats;i++){
    for(const kind of kinds)rows[kind].push(await run(kind))
    kinds.reverse()
  }
  for(const [kind,data] of Object.entries(rows)){
    const median=k=>data.map(r=>r[k]).sort((a,b)=>a-b)[repeats>>1].toFixed(1)
    console.log(kind,{repeats,gapMs:median('gap'),firstResidentMs:median('first'),lastWriteMs:median('last'),
      ...data[0].stages&&{maxIndexMs:median('index'),maxDrawMs:median('draw'),meanChunkTotalMs:median('unpack')}})
  }
}finally{rmSync(root,{recursive:true,force:true})}
