// Linux only. One fresh, non-headless Chromium process per print. No
// remote debugging port or existing browser profile is used.
import {spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {memoryPlan} from './edition.mjs'

const worker=process.argv.includes('--worker')
let interrupt
const dir=resolve(process.argv[2],'site')
const cost=memoryPlan(readFileSync(join(dir,'edition.pt')),worker?'gallery':'web')
const assets=new Set(['edition.pt','gallery.mjs','gallery-worker.mjs','edition.mjs','core.mjs','program.mjs','host.mjs',
  'life.wasm','ground.png','media/index.mjs',...Array.from({length:9},(_,i)=>i+'.pp')])
const server=createServer((req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+server.address().port||
      !['none','same-origin'].includes(req.headers['sec-fetch-site']??'none'))return res.writeHead(403).end()
  const path=req.url.slice(1)
  if(!path)return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><main></main>')
  if(!assets.has(path)||path==='ground.png'&&!cost.ground)return res.writeHead(404).end()
  if(interrupt&&path==='4.pp'){
    interrupt()
    return
  }
  res.writeHead(200,{'Content-Type':path.endsWith('.mjs')?'text/javascript':'application/octet-stream',
    'Cache-Control':'no-store'})
  res.end(readFileSync(join(dir,path)))
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const origin='http://127.0.0.1:'+server.address().port+'/'
const profile=mkdtempSync(join(tmpdir(),'pt01-memory-'))
const proc=spawn(process.env.CHROME||'chromium',['--remote-debugging-pipe','--no-default-browser-check',
  '--disable-background-networking','--no-first-run','--disable-sync','--user-data-dir='+profile,origin],
  {stdio:['ignore','ignore','ignore','pipe','pipe']})
let pending='',id=0
const calls=new Map()
proc.stdio[4].setEncoding('utf8').on('data',chunk=>{
  const parts=(pending+chunk).split('\0')
  pending=parts.pop()
  for(const part of parts){
    const {id,result,error}=JSON.parse(part)
    const call=calls.get(id)
    if(!call)continue
    calls.delete(id)
    clearTimeout(call.timer)
    if(error)call.reject(Error(error.message))
    else call.resolve(result)
  }
})
function send(method,params={},sessionId){
  const n=++id
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error(method+' timeout')),30000)
    calls.set(n,{resolve,reject,timer})
    proc.stdio[3].write(JSON.stringify({id:n,method,params,sessionId})+'\0')
  })
}
async function memory(){
  const {processInfo}=await send('SystemInfo.getProcessInfo')
  const result={pss:0,rss:0,renderers:0,private:0}
  for(const {id,type} of processInfo){
    let text
    try{text=readFileSync('/proc/'+id+'/smaps_rollup','utf8')}
    catch(e){if(e.code==='ENOENT'||e.code==='ESRCH')continue;throw e}
    const pss=Number(text.match(/^Pss:\s+(\d+)/m)[1])*1024
    result.pss+=pss
    for(const key of ['Private_Clean','Private_Dirty']){
      const row=text.split('\n').find(line=>line.startsWith(key+':'))
      result.private+=Number(row.trim().split(/\s+/)[1])*1024
    }
    result.rss+=Number(text.match(/^Rss:\s+(\d+)/m)[1])*1024
    if(type==='renderer')result.renderers+=pss
  }
  assert(result.renderers>0)
  return result
}
async function run(){
  let target
  for(let i=0;i<100&&!target;i++){
    target=(await send('Target.getTargets')).targetInfos.find(t=>t.url===origin)
    if(!target)await delay(50)
  }
  assert(target,'Chromium did not open the print')
  const {targetId}=target
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
  const js=async expression=>{
    const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId)
    if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text)
    return result.value
  }
  for(let i=0;i<100&&await js('location.href')!==origin;i++)await delay(50)
  assert.equal(await js('location.href'),origin)
  const cover=(await send('Target.createTarget',{url:origin,background:true})).targetId
  async function switchTab(hidden){
    await send('Target.activateTarget',{targetId:hidden?cover:targetId})
    for(let i=0;i<50;i++){
      if(await js('document.hidden')===hidden)return
      await delay(50)
    }
    throw Error('Tab visibility did not change')
  }
  await switchTab(false)
  await js(`(async()=>{
    const {get}=await import(location.origin+'/host.mjs'),{open}=await import(location.origin+'/core.mjs')
    const {openTiles,sharedMemory}=await import(location.origin+'/edition.mjs')
    const wire=await get('edition.pt')
    const worker=${worker}
    const {openGallery}=await import(location.origin+'/gallery.mjs')
    let view,canvas
    window.charge=()=>sharedMemory.stats.used
    window.retire=()=>{
      view?.close()
      view=null
      if(canvas){canvas.width=canvas.height=0;canvas.remove();canvas=null}
      return sharedMemory.stats.used
    }
    window.show=async cancel=>{
      canvas=document.createElement('canvas')
      canvas.width=3840;canvas.height=2160
      canvas.style.width='90vw'
      if(${!!cost.ground})canvas.setAttribute('data-ground','')
      document.body.append(canvas)
      const stop=window.stopOpen=new AbortController()
      try{
        view=worker?await openGallery(wire,{canvas,signal:stop.signal,retireHidden:true})
          :await openTiles(wire,{canvas,get,open,signal:stop.signal})
      }
      catch(e){
        if(!cancel||e.name!=='AbortError')throw e
        return retire()
      }
      if(worker)await view.draw(617)
      else for(const [i,tile] of view.tiles.entries()){
        const pixels=tile.renderer.draw({sample:617})
        view.ctx.putImageData(new ImageData(pixels,1280,720),i%3*1280,Math.floor(i/3)*720)
      }
      return sharedMemory.stats.used
    }
  })()`)
  await delay(1500)
  const base=await memory()
  const records=[]
  async function sample(name,action,expected){
    let count=0,peak=0,privatePeak=0,done=false
    const handle=action().finally(()=>{done=true})
    handle.catch(()=>{})
    do{
      const data=await memory()
      peak=Math.max(peak,data.pss)
      privatePeak=Math.max(privatePeak,data.private)
      count++
      if(!done)await delay(60)
    }while(!done)
    const charge=await handle
    assert.equal(charge,expected)
    await delay(250)
    const end=await memory()
    records.push({name,count,charge,peak:Math.max(peak,end.pss)-base.pss,
      private:end.private-base.private,privatePeak:Math.max(privatePeak,end.private)-base.private,
      pss:end.pss-base.pss,rss:end.rss-base.rss,renderers:end.renderers-base.renderers})
  }
  for(let i=1;i<=3;i++){
    await sample('open'+i,()=>js('show(false)'),cost.resident)
    if(i===1){
      await sample('background',async()=>{await switchTab(true);await delay(1000);return js('charge()')},worker?0:cost.resident)
      await switchTab(false)
    }
    await sample('close'+i,()=>js('retire()'),0)
  }
  for(let i=1;i<=3;i++)await sample('abort'+i,async()=>{
    const reached=Promise.withResolvers()
    interrupt=reached.resolve
    const load=js('show(true)')
    try{
      await Promise.race([reached.promise,load.then(()=>{throw Error('Missing cancellation barrier')})])
      await js('stopOpen.abort()')
      return await load
    }finally{interrupt=null}
  },0)
  await sample('forcedGC',async()=>{await send('HeapProfiler.collectGarbage',{},sessionId);return 0},0)
  return {worker,version:(await send('Browser.getVersion')).product,cost,base,records}
}
try{
  console.log(JSON.stringify(await run(),null,2))
}finally{
  server.close()
  server.closeAllConnections()
  for(const {timer} of calls.values())clearTimeout(timer)
  if(proc.exitCode===null){
    const ended=once(proc,'exit')
    proc.kill()
    await ended
  }
  rmSync(profile,{recursive:true,force:true})
}
