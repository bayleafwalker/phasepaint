// Run from the repository root with Node 24, Playwright Chromium and Python 3.
// The supplied origin, if any, must serve this exact edition over HTTPS.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {mkdir,readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,extname,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync,gunzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import sharp from 'sharp'
import {parseArgs} from 'node:util'
import {publish,hash} from './build.mjs'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {works} from './talk.mjs'

const {values}=parseArgs({options:{out:{type:'string'},url:{type:'string'},folder:{type:'string'}}})
const path=values.out?resolve(values.out):tmpdir()
await mkdir(path,{recursive:true})
const tmp=await mkdtemp(join(path,'stage-'))
const dir=values.folder?resolve(values.folder):join(tmp,'site')
const edition=values.folder?JSON.parse(await readFile(join(dir,'edition.json'))):await publish(dir)
const requests=[]
const csp="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.wasm':'application/wasm','.png':'image/png','.gz':'application/gzip','.json':'application/json','.txt':'text/plain'}
const server=createServer(async(req,res)=>{
  let file=new URL(req.url,'http://local').pathname.slice(1)
  if(!file||file.endsWith('/'))file+='index.html'
  if(!/^[A-Za-z0-9._/-]+$/.test(file)||file.includes('..')){res.writeHead(400);res.end();return}
  try{
    const zip=file.startsWith('zip/')
    const encoding=/\.(?:html|css|js|json|txt|wasm)$/.test(file)?'gzip':null
    const raw=await readFile(join(zip?tmp:dir,file))
    const bytes=encoding?gzipSync(raw,{level:9}):raw
    requests.push({file,bytes:bytes.length})
    res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream',
      'Cache-Control':file.startsWith('assets/')?'public, max-age=31536000, immutable':'no-store',
      'Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff',
      ...(encoding?{'Content-Encoding':encoding}:{})})
    res.end(bytes)
  }catch{res.writeHead(404);res.end()}
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const local='http://127.0.0.1:'+server.address().port+'/'
const root=values.url||local
assert.ok(root===local||root.startsWith('https://')&&root.endsWith('/'))
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
const report={browser:browser.version(),origin:values.url?'published':'loopback',entry:edition.files['index.html'].sha256}
const errors=[]
async function surface(context,viewport={width:1366,height:768}){
  const page=await context.newPage()
  await page.setViewportSize(viewport)
  page.setDefaultTimeout(12000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})
    const put=CanvasRenderingContext2D.prototype.putImageData
    window.writes=0
    CanvasRenderingContext2D.prototype.putImageData=function(...args){
      window.writes++
      return put.apply(this,args)
    }
  })
  return page
}
async function ready(page,id){
  await page.waitForSelector('canvas[data-work="'+id+'"]:visible')
  await page.waitForSelector('main[aria-busy=false]')
}
async function pixels(page){
  const data=await page.locator('canvas').evaluate(c=>{
    const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data
    let out=''
    for(let i=0;i<a.length;i+=4096)out+=String.fromCharCode(...a.subarray(i,i+4096))
    return btoa(out)
  })
  return Buffer.from(data,'base64')
}
async function transfer(page){
  const resources=await page.evaluate(()=>['navigation','resource'].flatMap(type=>
    performance.getEntriesByType(type).map(({name,transferSize,encodedBodySize,decodedBodySize})=>
      ({url:name,transferSize,encodedBodySize,decodedBodySize}))))
  const local=resources.filter(e=>e.url.startsWith(root))
  const extra=resources.filter(e=>!e.url.startsWith(root)&&!e.url.startsWith('data:'))
  const files=local.map(r=>({name:r.url.slice(root.length).split('#')[0]||'index.html',
    body:r.encodedBodySize,raw:r.decodedBodySize,cached:!r.transferSize}))
  return {requests:files.filter(f=>!f.cached).length,encoded:files.reduce((s,f)=>s+(f.cached?0:f.body),0),
    raw:files.reduce((s,f)=>s+(f.cached?0:f.raw),0),files,extra:extra.map(e=>new URL(e.url).hostname)}
}
async function download(page,button,name){
  const done=page.waitForEvent('download')
  await page.getByRole('button',{name:button,exact:true}).first().click()
  const file=join(tmp,name)
  await (await done).saveAs(file)
  return file
}
async function verify(){
  const baseline=await readFile(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
  const source=await Promise.all(works.map(w=>readFile(new URL(w.src,import.meta.url))))
  const expected=await Promise.all(source.map(bytes=>openProgram(baseline,gunzipSync(bytes))))
  const ctx=await browser.newContext({reducedMotion:'reduce'})
  const page=await surface(ctx)
  const bodies=[]
  page.on('response',resp=>{
    if(resp.url().startsWith(root)&&/\.(?:wasm|gz)$/.test(resp.url()))
      bodies.push(resp.body().then(b=>hash(b)))
  })
  await page.goto(root)
  await ready(page,'ferry')
  await page.waitForTimeout(150)
  assert.ok((await pixels(page)).equals(Buffer.from(expected[0].draw(0))),'first pixels')
  const writes=await page.evaluate(()=>window.writes)
  await page.waitForTimeout(340)
  assert.equal(await page.evaluate(()=>window.writes),writes,'motion despite reduced motion')
  report.open=await transfer(page)
  assert.equal(report.open.files.filter(f=>f.name.endsWith('.gz')).length,1)
  assert.equal(report.open.files.filter(f=>f.name.endsWith('.wasm')).length,1)
  if(!values.url)assert.deepEqual(report.open.extra,[])
  assert.ok(!report.open.files.some(f=>f.name.includes('portable')||f.name===edition.entry.compose))
  await page.goto(root+'#ferry/p0.288h.120.0h')
  await page.waitForFunction(()=>document.querySelector('input[type=range]').value==='288')
  const held=expected[0].drawPhases([[1,4],[1,2],[0,1]]).slice()
  assert.ok((await pixels(page)).equals(Buffer.from(held)),'cold ferry state')
  await page.keyboard.press('ArrowRight')
  await page.waitForSelector('.switch')
  const lit=await pixels(page)
  const crop=Buffer.concat(Array.from({length:46},(_,k)=>{
    const start=4*((k+22)*160+28)
    return Buffer.from(held.subarray(start,start+92*4))
  }))
  assert.ok(lit.equals(crop),'slide crop did not preserve the ferry')
  await page.locator('.switch').click()
  assert.notDeepEqual(hash(await pixels(page)),hash(lit))
  await page.locator('.switch').click()
  assert.ok((await pixels(page)).equals(lit),'ink did not recover')
  await page.goto(root+'#post')
  await ready(page,'station')
  const station=Buffer.from(expected[1].drawPhases([[57,61],[0,1],[0,1]]))
  assert.ok((await pixels(page)).equals(Buffer.from(station)),'wrong cold station')
  await page.locator('#share').click()
  const shared=await page.evaluate(()=>window.copied)
  assert.match(shared,/#post\/p0\.100h\.0\.0$/)
  const cold=await browser.newContext()
  const second=await surface(cold,{width:390,height:844})
  await second.goto(shared)
  await ready(second,'station')
  assert.ok((await pixels(second)).equals(Buffer.from(station)),'shared view changed')
  report.link=await transfer(second)
  assert.equal(report.link.files.filter(f=>f.name.endsWith('.gz')).length,1)
  assert.equal(report.link.files.find(f=>f.name.endsWith('.gz')).name,edition.works[1].program.path)
  assert.deepEqual(report.link.files.filter(f=>f.name.endsWith('.png')).map(f=>f.name),[edition.works[1].poster])
  await second.locator('#pause').click()
  await second.waitForFunction(()=>window.writes>5)
  const moving=await pixels(second)
  assert.ok(!moving.equals(Buffer.from(station)))
  for(let y=38;y<90;y++){
    const start=y*256*4
    assert.deepEqual(moving.subarray(start,start+110*4),station.subarray(start,start+110*4))
  }
  await second.locator('#next').click()
  await ready(second,'sorter')
  await second.locator('#prev').click()
  await ready(second,'station')
  assert.match(await second.locator('.reading').textContent(),/57 waiting/)
  await second.locator('.drive').click()
  await second.waitForFunction(()=>document.querySelector('.reading').textContent.includes('0 waiting'))
  await cold.close()
  await page.locator('input[type=range]').fill('101')
  assert.ok((await pixels(page)).equals(Buffer.from(expected[1].drawPhases([[49,61],[0,1],[0,1]]))))
  await page.locator('#next').click()
  await ready(page,'sorter')
  assert.ok((await pixels(page)).equals(Buffer.from(expected[2].drawPhases([[20,32],[20,32]]))))
  await page.locator('input[type=range]').fill('21')
  assert.ok((await pixels(page)).equals(Buffer.from(expected[2].drawPhases([[21,32],[21,32]]))))
  assert.deepEqual((await Promise.all(bodies)).sort(),[baseline,...source].map(hash).sort())
  report.complete=await transfer(page)
  await page.goto(root+'#tick')
  await page.waitForFunction(()=>document.querySelectorAll('input[type=range]').length===2)
  await page.locator('input[type=range]').first().fill('20')
  assert.ok((await pixels(page)).equals(Buffer.from(expected[2].drawPhases([[20,32],[31,32]]))))
  await page.goto(root+'#post')
  await ready(page,'station')
  await page.locator('.jump').first().click()
  const wall=await surface(ctx)
  await wall.goto(await page.locator('#painting').evaluate(a=>a.href))
  await ready(wall,'station')
  report.wall=await transfer(wall)
  if(!values.url)assert.equal(report.wall.files.filter(f=>/\.(wasm|gz)$/.test(f.name)&&!f.cached).length,0)
  await wall.close()
  await page.locator('#inside').click()
  const offline=await download(page,'Save offline','copy.html')
  report.offline=(await readFile(offline)).length
  const isolated=await browser.newContext({offline:true})
  const copy=await surface(isolated)
  const network=[]
  copy.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())})
  await copy.goto(pathToFileURL(offline).href)
  await ready(copy,'station')
  assert.ok((await pixels(copy)).equals(Buffer.from(station)))
  await copy.locator('#prev').click()
  await ready(copy,'ferry')
  await copy.goto(pathToFileURL(offline).href+'#split')
  await ready(copy,'sorter')
  assert.deepEqual(network,[])
  await isolated.close()
  await page.locator('#inside').click()
  await page.getByRole('button',{name:'Make a copy'}).click()
  const untrusted='Which lamp? </script><script>window.injected=true</script>'
  await page.getByLabel('Heading').fill(untrusted)
  const archive=await download(page,'Website ZIP','site.zip')
  report.siteZip=(await readFile(archive)).length
  execFileSync('python3',['-m','zipfile','-e',archive,join(tmp,'zip')])
  const edited=await surface(ctx)
  await edited.goto(local+'zip/#post')
  await ready(edited,'station')
  assert.equal(await edited.locator('h1').textContent(),untrusted)
  assert.equal(await edited.evaluate(()=>window.injected),undefined)
  assert.ok((await pixels(edited)).equals(Buffer.from(station)),'changed scene in hosted edit')
  await edited.locator('#inside').click()
  await edited.getByRole('button',{name:'Handout'}).click()
  await edited.waitForSelector('#handout article:nth-of-type(7)')
  assert.equal(await edited.locator('#handout canvas').count(),7)
  assert.equal(await edited.evaluate(()=>window.injected),undefined)
  await edited.getByRole('button',{name:'Back to talk'}).click()
  assert.ok((await pixels(edited)).equals(Buffer.from(station)),'printing changed the presentation')
  await page.goto(root+'#tick')
  await page.waitForSelector('canvas[data-work="sorter"]')
  const alone=await surface(ctx)
  await alone.goto(await page.locator('#painting').evaluate(a=>a.href))
  await ready(alone,'sorter')
  assert.ok((await pixels(alone)).equals(Buffer.from(expected[2].drawPhases([[31,32],[31,32]]))))
  assert.match(await alone.locator('#return').getAttribute('href'),/#tick\//)
  await alone.locator('#replay').click()
  await alone.waitForFunction(()=>window.writes>6)
  assert.ok(!(await pixels(alone)).equals(Buffer.from(expected[2].drawPhases([[31,32],[31,32]]))))
  await alone.close()
  if(values.out){
    const print=await surface(ctx)
    await print.goto(root+'#post')
    await ready(print,'station')
    await print.locator('#inside').click()
    await print.getByRole('button',{name:'Handout'}).click()
    await print.waitForSelector('#handout article:nth-of-type(7)')
    for(const format of ['A4','Letter']){
      const path=join(tmp,format+'.pdf')
      await print.pdf({path,format,landscape:true,printBackground:format==='A4'})
      const pages=execFileSync('pdftotext',['-layout',path,'-'],{encoding:'utf8'}).split('\f').filter(s=>s.trim())
      assert.equal(pages.length,7,format)
      const titles=await print.locator('#handout h2').allTextContents()
      titles.forEach((title,i)=>assert.ok(pages[i].replace(/\s+/g,' ').includes(title),format+' missing '+title))
      const prefix=join(tmp,format+'-art')
      execFileSync('pdfimages',['-png',path,prefix])
      const painted=await print.locator('#handout canvas').evaluateAll(canvases=>
        canvases.map(c=>c.toDataURL().split(',')[1]))
      for(const [i,picture] of painted.entries()){
        const art=await sharp(prefix+'-'+String(i).padStart(3,'0')+'.png').removeAlpha().raw().toBuffer()
        const original=await sharp(Buffer.from(picture,'base64')).removeAlpha().raw().toBuffer()
        assert.ok(art.equals(original),format+' changed printed pixels on slide '+(i+1))
      }
    }
    await print.close()
  }
  await ctx.close()
  const broken=await browser.newContext({reducedMotion:'reduce'})
  const retry=await surface(broken)
  await retry.route('**/*.wasm',r=>r.abort())
  await retry.goto(local)
  await retry.waitForSelector('#fail:visible')
  assert.equal(await retry.locator('canvas:visible').count(),0)
  await retry.unroute('**/*.wasm')
  await retry.locator('#retry').click()
  await ready(retry,'ferry')
  assert.ok((await pixels(retry)).equals(Buffer.from(expected[0].draw(0))))

  // An immediate scrub in a new embedded figure waits for the Wasm fetch.
  const views=await retry.evaluate(async({entry,book})=>{
    const worker=new Worker(entry,{type:'module'})
    const frames=[]
    try{
      return await new Promise((resolve,reject)=>{
        setTimeout(()=>reject(Error('Figure timed out')),10000)
        worker.onerror=()=>reject(Error('Figure worker failed'))
        worker.onmessage=({data})=>{
          if(data.error)reject(Error('Dropped initial controls'))
          else if(frames.push([data.sample,data.running,data.view])===2)resolve(frames)
        }
        worker.postMessage({book,at:0})
        worker.postMessage({position:71,play:false,at:2})
      })
    }finally{worker.terminate()}
  },{entry:edition.entry.figure,book:{engine:edition.engine,works:[edition.works[0]]}})
  assert.deepEqual(views,[[0,true,'0.0.0.0'],[71,false,'0.71h.0.0']])

  // A download can finish after a subsequent preview. Only the downloaded
  // snapshot should reflect the first edit.
  const release=Promise.withResolvers()
  await retry.route('**/portable-*.txt',async r=>{
    await release.promise
    await r.continue()
  })
  await retry.locator('#inside').click()
  await retry.getByRole('button',{name:'Make a copy'}).click()
  await retry.getByLabel('Heading').fill('First export')
  const exported=retry.waitForEvent('download')
  const heldScript=retry.waitForRequest('**/portable-*.txt')
  await retry.getByRole('button',{name:'Website ZIP'}).click()
  await heldScript
  await retry.locator('#inside').click()
  await retry.getByRole('button',{name:'Edit this slide'}).click()
  await retry.getByLabel('Heading').fill('More recent revision')
  await retry.getByRole('button',{name:'Preview'}).click()
  release.resolve()
  const zip=join(tmp,'first.zip')
  await (await exported).saveAs(zip)
  assert.equal(await retry.locator('h1').textContent(),'More recent revision')
  const first=execFileSync('python3',['-c',
    'import zipfile,sys; print(zipfile.ZipFile(sys.argv[1]).read("index.html").decode())',zip],{encoding:'utf8'})
  assert.ok(first.includes('First export')&&!first.includes('More recent revision'))
  await broken.close()
  assert.deepEqual(errors,[])
  report.networkRequestsOnLocalServer=requests.length
}
try{
  await verify()
  if(values.out)await writeFile(join(tmp,'transfer.json'),JSON.stringify(report,null,2)+'\n')
  for(const key of ['open','link','complete','wall']){
    const {requests,encoded,raw,extra}=report[key]
    console.log(key,{requests,encoded,raw,extra})
  }
  console.log({offline:report.offline,siteZip:report.siteZip,browser:report.browser})
  if(values.out)console.log('Evidence',tmp)
}finally{
  await browser.close()
  server.close()
  if(!values.out)await rm(tmp,{recursive:true,force:true})
}
