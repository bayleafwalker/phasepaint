// Exercise the published SDK, including real module workers, on loopback.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {withFirefox} from '../assurance/firefox.mjs'
import {buildLayers} from './build.mjs'
import {pattern} from './layer-fixture.mjs'
import {packMedia} from './media/index.mjs'

async function exercise(){
  const {load}=await import('./host.mjs')
  const [wire,compressed]=await Promise.all(['detail.pp','data.gz'].map(async name=>
    new Uint8Array(await (await fetch(name)).arrayBuffer())))
  const check=(ok,label)=>{if(!ok)throw Error(label)}
  const Real=Worker
  let started=0,stopped=0,blocks=0,fallback=0,mode='normal',controller
  window.Worker=class extends Real{
    constructor(...args){
      if(mode==='blocked')throw Error('Blocked for test')
      super(...args)
      started++
      this.addEventListener('message',({data})=>{
        if(!data.block)return
        blocks++
        if(mode==='abort')controller.abort()
      })
    }
    postMessage(data,transfer){
      if(mode==='missing')return queueMicrotask(()=>this.onerror(new ErrorEvent('error')))
      if(mode==='short')return queueMicrotask(()=>this.onmessage({data:{done:true}}))
      if(mode==='crash'&&data instanceof ArrayBuffer)
        return queueMicrotask(()=>this.onerror(new ErrorEvent('error')))
      super.postMessage(data,transfer)
    }
    terminate(){stopped++;super.terminate()}
  }
  const opts={portable:true,detailWorker:true,privateRenderer:true,runtimes:new Map(),onFallback:()=>fallback++}
  const hash=async pixels=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels)))
  async function render(privateRenderer,input=wire){
    const scene=await load(input,{...opts,privateRenderer})
    const view=await scene.createRenderer()
    const q={sample:987654321n}
    const record=Array.from(scene.save(q))
    const pixels=await hash(view.draw(q))
    if(privateRenderer){
      check(scene.info.retainedSourceBytes===input.length,'Wrong retained byte count')
      const count=started
      view.suspend()
      await view.resume()
      check(started===count,'Unexpected worker on restore')
      check(String(await hash(view.draw(q)))===String(pixels),'Changed restored frame')
    }
    view.close()
    scene.close()
    return {record,pixels}
  }
  async function rejected(input,options,match){
    try{(await load(input,{...opts,...options})).close()}
    catch(e){check(match.test(e.name+' '+e.message),String(e));return}
    throw Error('Accepted invalid input')
  }
  const first=await render(true)
  check(started===1&&stopped===1&&blocks===17&&!fallback,'Worker did not process 17 blocks')
  const exact=async privateRenderer=>check(JSON.stringify(await render(privateRenderer))===JSON.stringify(first),'Changed identity or frame')
  await exact(false)
  const before=started
  await rejected(wire,{limits:{maxDecodedBytes:new DataView(compressed.buffer).getUint32(compressed.length-4,true)-1}},/decoded size/)
  check(started===before,'Late size rejection')
  const bad=compressed.slice()
  bad[bad.length-8]^=1
  await rejected(bad,{},/Invalid gzip/)
  check(fallback===0&&stopped===started,'Damaged input retried or leaked')
  mode='abort'
  controller=new AbortController()
  const prior=blocks
  await rejected(wire,{signal:controller.signal},/AbortError/)
  check(blocks===prior+1&&started===stopped&&!fallback,'Cancellation did not stop the worker')
  mode='short'
  await rejected(wire,{},/Invalid gzip block/)
  mode='crash'
  await rejected(wire,{},/Gzip worker unavailable/)
  check(!fallback&&started===stopped,'Partial decode retried or leaked')
  mode='blocked'
  await exact(true)
  check(fallback===1,'Missing blocked-worker fallback')
  mode='missing'
  await exact(true)
  check(fallback===2,'Missing script fallback')
  mode='normal'
  await exact(true)
  check(started===stopped&&fallback===2,'Worker leaked or retried')
  const other=new Uint8Array(await (await fetch('other.pp')).arrayBuffer())
  const second=await render(true,other)
  check(String(second.pixels)!==String(first.pixels),'Test paintings must differ')
  const baseline=started
  opts.reuseWorker=true
  await exact(true)
  check(JSON.stringify(await render(true,other))===JSON.stringify(second),'Worker reused the wrong painting')
  await exact(true)
  check(started===baseline+1&&stopped===baseline,'Expected one reusable worker')
  await rejected(bad,{},/Invalid gzip/)
  check(started===stopped&&started===baseline+1,'Bad stream kept its worker')
  await exact(false)
  mode='abort'
  controller=new AbortController()
  await rejected(wire,{signal:controller.signal},/AbortError/)
  check(started===stopped&&started===baseline+2,'Aborted worker leaked')
  mode='normal'
  for(let i=0;i<4;i++)await exact(true)
  check(started===stopped&&started===baseline+3,'Fourth success should retire the worker')
  await exact(true)
  const deadline=performance.now()+2000
  while(started!==stopped&&performance.now()<deadline)await new Promise(r=>setTimeout(r,25))
  check(started===stopped&&started===baseline+4,'Idle worker did not retire')
  await exact(true)
  check(started===stopped+1,'Missing parked worker before pagehide')
  window.dispatchEvent(new Event('pagehide'))
  check(started===stopped,'Pagehide did not release worker')
  return first
}

const root=mkdtempSync(join(tmpdir(),'pp-inflate-')),file=name=>join(root,name)
const server=createServer((req,res)=>{
  if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Worker test</title>');return}
  if(!/^\/(media\/)?[a-z-]+\.(mjs|wasm|pp|gz)$/.test(req.url)){res.writeHead(404).end();return}
  res.setHeader('Content-Type',req.url.endsWith('.mjs')?'text/javascript':'application/octet-stream')
  res.end(readFileSync(file(req.url.slice(1))))
})
function verify(name,{record,pixels}){
  writeFileSync(file('view.pr'),Buffer.from(record))
  const rgba=execFileSync('sdk/native/out/mole',[file('detail.pp'),'--request',file('view.pr')])
  assert.deepEqual(pixels,Array.from(createHash('sha256').update(rgba).digest()))
  console.log(name,'gzip worker, reuse, retirement, limits, cancellation, restore, fallback and native view passed')
}
try{
  buildLayers(root)
  const data=gzipSync(pattern(2))
  writeFileSync(file('detail.pp'),await packMedia(data))
  writeFileSync(file('data.gz'),data)
  writeFileSync(file('other.pp'),await packMedia(gzipSync(pattern(1))))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/'
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage()
    await page.goto(url)
    verify('Chromium',await page.evaluate(exercise))
  }finally{await browser.close()}
  if(process.env.FIREFOX)await withFirefox(async({send,context,capabilities})=>{
    await send('browsingContext.navigate',{url,context,wait:'complete'})
    const result=await send('script.evaluate',{target:{context},awaitPromise:true,
      expression:'('+exercise+')().then(JSON.stringify)'})
    assert.equal(result.type,'success',result.exceptionDetails?.text)
    verify('Firefox '+capabilities.browserVersion,JSON.parse(result.result.value))
  })
}finally{
  server.closeAllConnections()
  server.close()
  rmSync(root,{recursive:true,force:true})
}
