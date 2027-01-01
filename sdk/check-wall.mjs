import {chromium} from 'playwright'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {buildWall} from './build-wall.mjs'
import {fixtures} from './portable-check.mjs'
import {openEdition} from './request.mjs'
import {compileTake} from './take.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-wall-'))
const path=name=>join(root,name)
const shared=process.argv.includes('--shared')
const keys=['lfb','lfd','pn','qfp1',shared?'echo':'qfp2']
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm'}
let bad=true,context,url,hits=0
const server=createServer((req,res)=>{
  hits++
  let name=req.url.slice(6)||'index.html'
  if(!req.url.startsWith('/wall/')||name.includes('..')||name.startsWith('/'))return res.writeHead(404).end()
  try{
    if(name==='index.html'&&req.url.endsWith('/index.html'))return res.writeHead(301,{Location:'/wall/'}).end()
    const b=readFileSync(path('app/'+name))
    if(bad&&name==='life.wasm')b[0]^=1
    res.writeHead(200,{'Content-Type':mime[extname(name)]??'text/plain','Cache-Control':'no-store'})
    res.end(b)
  }catch{res.writeHead(404).end()}
})
async function start(offline){
  context=await chromium.launchPersistentContext(path('profile'),{
    executablePath:process.env.CHROME,headless:true,offline,viewport:{width:390,height:844}
  })
  const page=context.pages()[0]
  page.on('pageerror',e=>console.error(e.message))
  await page.addInitScript(()=>{
    const send=Worker.prototype.postMessage
    const sources=new Set()
    window.delivery={views:0,unique:0,typedBytes:0}
    Worker.prototype.postMessage=function(message,...args){
      if(message.op==='open'){
        const source=message.value.source
        if(source instanceof Blob)sources.add(source)
        else window.delivery.typedBytes+=source.byteLength
        window.delivery.unique=sources.size
        window.delivery.views++
      }
      return send.call(this,message,...args)
    }
  })
  const response=await page.goto(url)
  assert.equal(response.fromServiceWorker(),offline)
  assert.equal(await page.evaluate(()=>navigator.onLine),!offline)
  return page
}
async function position(page){
  return Buffer.from(await page.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('phasepaint-recordings-v1')
      req.onsuccess=()=>resolve(req.result)
      req.onerror=()=>reject(req.error)
    })
    try{
      const data=await new Promise((resolve,reject)=>{
        const req=db.transaction('positions').objectStore('positions').getAll()
        req.onsuccess=()=>resolve(req.result)
        req.onerror=()=>reject(req.error)
      })
      const media=await new Promise((resolve,reject)=>{
        const req=db.transaction('media').objectStore('media').getAll()
        req.onsuccess=()=>resolve(req.result[0])
        req.onerror=()=>reject(req.error)
      })
      const sources=new Set(media.map(m=>m.source))
      const distinct=media.some(m=>m.key==='echo')?4:5
      if(sources.size!==distinct||media.some(m=>!(m.source instanceof Blob)))
        throw Error('Expected '+distinct+' stored paintings, got '+sources.size)
      if(window.delivery){
        const {views,unique,typedBytes}=window.delivery
        if(views!==media.length||unique!==distinct||typedBytes!==0)
          throw Error('Unexpected worker inputs '+JSON.stringify(window.delivery))
      }
      return [...data[0].current]
    }finally{db.close()}
  }))
}
async function check(page){
  await page.waitForSelector('#play:enabled')
  assert.equal(await page.innerText('#play'),'Play')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  const mark=await position(page)
  writeFileSync(path('wall.tg'),mark)
  const frames=await page.evaluate(async()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    return [...document.querySelectorAll('figure')].map(figure=>{
      const c=figure.querySelector('canvas'),copy=document.createElement('canvas')
      copy.width=c.width
      copy.height=c.height
      const ctx=copy.getContext('2d')
      ctx.drawImage(c,0,0)
      return [figure.querySelector('figcaption').textContent,[...ctx.getImageData(0,0,c.width,c.height).data]]
    })
  })
  assert.equal(frames.length,keys.length)
  for(const [key,pixels] of frames){
    const result=spawnSync(process.env.PLAYER??'sdk/native/out/mole',
      [path(key+'.pp'),'--resume-gallery',path(key+'.tk'),path('wall.tg'),key])
    assert.equal(result.status,0,result.stderr.toString())
    assert.ok(result.stdout.equals(Buffer.from(pixels)),key+' displayed pixels')
  }
  return mark
}
async function play(page){
  await page.click('#play')
  await page.waitForFunction(()=>document.querySelector('#play').textContent==='Pause')
  await page.waitForTimeout(170)
  await page.click('#play')
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Position saved'))
}
async function evict(page,stores){
  await page.evaluate(async stores=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('phasepaint-recordings-v1')
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>{
      const tx=req.result.transaction(stores,'readwrite')
      for(const name of stores)tx.objectStore(name).clear()
      tx.oncomplete=()=>{req.result.close();resolve()}
      tx.onabort=()=>reject(tx.error)
    }
  }),stores)
  await page.reload()
  await page.waitForSelector('#picker:not([hidden])')
}
async function chromiumWall(result){
  let page=await start(false)
  await page.click('#install')
  await page.waitForFunction(()=>document.querySelector('#network').textContent.includes('setup failed'))
  bad=false
  await page.click('#install')
  await page.waitForFunction(()=>document.querySelector('#network').textContent.includes('available offline'))
  await page.setInputFiles('#files',keys.flatMap(k=>[path(k+'.pp'),path(k+'.tk')]))
  await page.waitForFunction(()=>!document.querySelector('#files').disabled,null,{timeout:120000})
  assert.ok(await page.isEnabled('#play'),await page.innerText('#status'))
  await play(page)
  const saved=await check(page)
  const download=page.waitForEvent('download')
  await page.click('#backup')
  await (await download).saveAs(path('backup.zip'))
  if(shared){
    await page.check('#legacy')
    const legacy=page.waitForEvent('download')
    await page.click('#backup')
    await (await legacy).saveAs(path('legacy.zip'))
    assert.ok(readFileSync(path('legacy.zip')).length>readFileSync(path('backup.zip')).length)
  }
  const broken=readFileSync(path('backup.zip'))
  broken[0]^=1
  writeFileSync(path('broken.zip'),broken)
  const audit=spawnSync('python3',['-B','-c',`
import pathlib, sys, zipfile
base=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(base/'backup.zip') as archive:
    assert archive.testzip() is None
    assert len(archive.namelist()) == 11
    assert archive.read('position.tg') == (base/'wall.tg').read_bytes()
    for i, key in enumerate(sys.argv[2:]):
        for ext in ('.pp','.tk'):
            if key=='echo' and ext=='.pp':
                assert archive.read('004-echo.rf')==bytes([0])
                with zipfile.ZipFile(base/'legacy.zip') as legacy:
                    assert legacy.read('004-echo.pp')==(base/'lfb.pp').read_bytes()
            else:
                assert archive.read(f'{i:03}-{key}{ext}') == (base/(key+ext)).read_bytes()
`,root,...keys])
  assert.equal(audit.status,0,audit.stderr.toString())
  // Remove one module, then restore the release via the visible control.
  await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.ready
    const name=(await caches.keys()).find(n=>n.startsWith('phasepaint-wall:'))
    if(!await (await caches.open(name)).delete(new URL('LICENSE',reg.scope)))throw Error('No cached licence')
  })
  await page.reload()
  await page.click('#install')
  await page.waitForFunction(()=>document.querySelector('#network').textContent.includes('available offline'))
  assert.deepEqual(await check(page),saved)
  // A new release with a corrupt dependency must leave the previous
  // service worker active and able to cold-start on the next launch.
  const source=name=>readFileSync(path('app/'+name))
  const next=buildWall(path('app'),{'index.html':source('index.html').toString().replace('Offline gallery','Broken update'),
    'wall.css':source('wall.css'),'wall.mjs':source('wall.mjs')})
  assert.notEqual(result.version,next.version)
  bad=true
  await page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.ready
    const update=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Update never rejected')),30000)
      reg.addEventListener('updatefound',()=>{
        const worker=reg.installing
        worker.onstatechange=()=>{
          if(worker.state==='redundant'){clearTimeout(timer);resolve()}
          if(worker.state==='installed')reject(Error('Accepted corrupt release'))
        }
      },{once:true})
    })
    await reg.update()
    await update
  })
  await context.close()
  await new Promise(resolve=>server.close(resolve))
  console.log('Server stopped after',hits,'requests')
  page=await start(true)
  assert.ok((await page.title()).includes('Offline gallery'))
  assert.deepEqual(await check(page),saved)
  await play(page)
  const continued=await check(page)
  assert.notDeepEqual(continued,saved)
  await context.close()
  page=await start(true)
  assert.deepEqual(await check(page),continued)
  await evict(page,['media'])
  await page.setInputFiles('#files',path('backup.zip'))
  assert.deepEqual(await check(page),continued)
  await evict(page,['media','positions'])
  await page.setInputFiles('#files',path('broken.zip'))
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Invalid gallery backup'))
  assert.ok(await page.isDisabled('#play'))
  await page.setInputFiles('#files',path('backup.zip'))
  assert.deepEqual(await check(page),saved)
  console.log({...result,frames:7*keys.length,offlineRestarts:2})
  return saved
}
try{
  const result=buildWall(path('app'))
  assert.throws(()=>buildWall(path('app'),{'index.html':'','../bad':''}),/reserved/)
  fixtures(root)
  if(shared)writeFileSync(path('echo.pp'),readFileSync(path('lfb.pp')))
  for(const key of keys){
    const scene=await openEdition(readFileSync(path(key+'.pp')),{life:readFileSync(path('app/life.wasm')),indexed:readFileSync(path('app/pack.wasm'))})
    const request={outputWidth:96,outputHeight:48}
    writeFileSync(path(key+'.tk'),compileTake(scene,[{us:0,request},
      {us:100000,request:{...request,outputWidth:key==='echo'?81:73,sample:288n}}]))
    scene.close()
  }
  const relay=process.argv.includes('--relay')
  const cross=relay||process.argv.includes('--cross')
  async function serve(){
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    url='http://127.0.0.1:'+server.address().port+'/wall/'
  }
  await serve()
  if(cross||process.argv.includes('--firefox')){
    let expected
    if(cross){
      expected=await chromiumWall(result)
      await context.close()
      context=null
      if(relay){
        const {auditArchive}=await import('./check-gallery-archive.mjs')
        expected=await auditArchive(root,keys,123456789n,shared)
      }
      buildWall(path('app'))
      await serve()
    }
    bad=false
    const {firefoxWall}=await import('./check-wall-firefox.mjs')
    await firefoxWall({url,expected,files:cross?[path(relay?'advanced.zip':'backup.zip')]:keys.flatMap(k=>[path(k+'.pp'),path(k+'.tk')]),check,
      stop:()=>new Promise(resolve=>server.close(resolve))})
  }else await chromiumWall(result)
}finally{
  await context?.close().catch(()=>{})
  server.close()
  rmSync(root,{recursive:true,force:true})
}
