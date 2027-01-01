// One fresh Linux Chromium process per configuration. Native comparisons
// and per-sample pose replay run only after the measured window closes.
import {editRun,editRequests,checkEdits} from './edit-run.mjs'
import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'
import {openEdition} from './request.mjs'
import {scanPoses} from './verify-probe.mjs'
import {memory} from './browser-memory.mjs'
import {peakReader} from './peak-reader.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-mixed-')),file=name=>join(root,name)
const seconds=Number(process.env.PP_SECONDS??5)
const editing=!!process.env.PP_EDIT
const names=editing?['lfb','pn','lfd','qfp2','qfp1']:['pn','lfb','qfp2','lfd','qfp1','pn','lfb','qfp2','lfd','qfp1']
const balance=!!process.env.PP_BALANCE
if(balance&&!editing)[names[2],names[5]]=[names[5],names[2]]
const views=names.map((name,i)=>({name,request:{sample:287n+BigInt(i*97),
  outputWidth:256,outputHeight:140,...(name==='pn'&&i===0?
    {viewport:{x:23920,y:18360,width:10240,height:5600}}:{})}}))
const modes=process.argv.slice(2).map(Number)
if(!modes.length)modes.push(...(editing?[1,2,2,1]:[2,0,0,2]))
const origin='https://pool.test/'
async function run(workers){
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage({viewport:{width:1280,height:720}})
    const cdp=await browser.newBrowserCDPSession()
    const errors=[]
    let modules=0,requests=0
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin+'/'!==origin)return route.abort()
      if(url.pathname==='/')return route.fulfill({contentType:'text/html',
        body:'<!doctype html><style>body{display:grid;grid-template-columns:repeat(4,256px)}</style><body>'})
      if(url.pathname.endsWith('.wasm'))modules++
      requests++
      return route.fulfill({path:file(url.pathname)})
    })
    await page.goto(origin)
    const peak=await peakReader(page,cdp)
    const base=peak()
    const open=await page.evaluate(async({workers,views,seconds,editing})=>{
      const {playback,playbackPool}=await import('./playback.mjs')
      const pool=workers?playbackPool({workers,maxDecodedBytes:views.length*16*1048576}):null
      const start=performance.now(),ready=[]
      window.players=await Promise.all(views.map(async({name,request},i)=>{
        const canvas=document.body.appendChild(document.createElement('canvas'))
        const player=await (pool?.open??playback)(canvas,name+'.pp',{
          exclusive:editing&&workers===2&&i===0,thread:'worker',request,demand:views[i].demand,trace:seconds*144+64,
          limits:{maxPixels:request.outputWidth*request.outputHeight,maxBytes:1048576,maxDecodedBytes:16*1048576}
        })
        ready[i]=performance.now()-start
        return player
      }))
      return ready
    },{workers,views,seconds,editing})
    assert.equal(page.workers().length,workers||views.length)
    const opened=peak(),loaded=requests
    const resident=await memory(cdp.send.bind(cdp))
    const cpu=async()=>new Map((await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p=>[p.id,p.cpuTime]))
    const before=await cpu()
    const timing=editing?await page.evaluate(editRun,{seconds,requests:editRequests(seconds)}):await page.evaluate(async seconds=>{
      const start=performance.now()
      await Promise.all(players.map(v=>v.play()))
      const started=performance.now()
      await new Promise(resolve=>setTimeout(resolve,seconds*1000))
      const stopping=performance.now()
      const commands=[]
      const pauseMs=await Promise.all(players.map(async (v,i)=>{
        commands[i]=(await v.pause()).timing
        return performance.now()-stopping
      }))
      return {commands,pauseMs,playMs:started-start,elapsedMs:performance.now()-start}
    },seconds)
    const after=await cpu()
    const cpuMs=1000*[...before].reduce((n,[id,t])=>n+((after.get(id)??t)-t),0)
    const hwm=peak()
    assert.equal(requests,loaded)
    assert.deepEqual(errors,[])
    const shots=await page.evaluate(async()=>{
      const results=[]
      for(const player of players){
        const {record,pixels,events,draws,samples,drawUs,startup}=await player.snapshot({pixels:true})
        const digest=await crypto.subtle.digest('SHA-256',pixels)
        results.push({startup,lane:player.lane,drawUs,record:[...record],digest:[...new Uint8Array(digest)],events,draws,samples})
        await player.close()
      }
      return results
    })
    return {workers:workers||views.length,open,modules,requests,base,opened,hwm,
      pss:resident.pss,private:resident.private,cpuMs,...timing,shots}
  }finally{await browser.close()}
}
async function report({shots,open,pauseMs,commands,edits,...run}){
  const rows=[]
  for(const [i,{record,digest,events,draws,samples,drawUs,lane,startup}] of shots.entries()){
    const {name,request}=views[i]
    writeFileSync(file('view.pr'),Buffer.from(record))
    const native=spawnSync('sdk/native/out/mole',[file(name+'.pp'),'--request',file('view.pr')])
    assert.equal(native.status,0,native.stderr.toString())
    if(process.env.PP_BAD_PIXEL&&i===0)digest[0]^=1
    assert.deepEqual([...createHash('sha256').update(native.stdout).digest()],digest)
    assert.equal(native.stderr.toString(),events.map(e=>e+'\n').join(''))
    assert.equal(samples.length,draws,'submission trace truncated')
    const scene=await openEdition(readFileSync(file(name+'.pp')),{life:readFileSync(file('life.wasm')),
      indexed:readFileSync(file('pack.wasm'))})
    const renderer=await scene.createRenderer()
    if(editing&&i===0){
      assert.ok(shots.slice(1).every(s=>(s.lane!==lane)===(run.workers===2)))
      rows.push({name,lane,startup,command:commands[i],...checkEdits(seconds,edits,scene,renderer,shots[i])})
      renderer.close()
      scene.close()
      continue
    }
    const count=seconds*scene.info.hz
    const offsets=samples.map(t=>Number(t-request.sample)).filter(n=>n<count)
    assert.equal(offsets[0],0)
    assert.ok(offsets.every((n,i)=>i===0||n>offsets[i-1]))
    const poses=scanPoses(renderer,request,{samples:count,rows:offsets.map(offset=>({offset,next:offset+1}))})
    assert.equal(drawUs.length,draws)
    assert.ok(drawUs.every(t=>Number.isFinite(t)&&t>=0))
    // Exclude the cold draw unless no later pose was submitted.
    const costs=drawUs.slice(offsets.length>1?1:0,offsets.length)
    const meanUs=Math.max(1,Math.round(costs.reduce((x,y)=>x+y,0)/costs.length))
    for(const key of ['dispatchMs','serviceMs','replyMs','roundTripMs'])
      assert.ok(Number.isFinite(commands[i][key])&&commands[i][key]>=0)
    rows.push({name,lane,startup,command:commands[i],meanUs,pauseMs:pauseMs[i],demand:views[i].demand,readyMs:Math.round(open[i]),draws:offsets.length,...poses})
    renderer.close()
    scene.close()
  }
  console.log(JSON.stringify({...run,seconds,openMs:Math.round(Math.max(...open)),rows}))
  return rows
}
try{
  assert.ok(Number.isInteger(seconds)&&seconds>=1&&seconds<=300)
  assert.ok(modes.every(n=>Number.isInteger(n)&&n>=0&&n<=views.length))
  if(editing)assert.ok(!balance&&modes.every(n=>n===1||n===2))
  await build(root)
  fixtures(root)
  let calibration
  for(const workers of modes){
    if(balance&&calibration)for(const [i,row] of calibration.entries())
      views[i].demand={drawUs:row.meanUs,drawHz:row.runs/seconds}
    const rows=await report(await run(workers))
    calibration??=rows
  }
}finally{rmSync(root,{recursive:true,force:true})}
