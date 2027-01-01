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
import {taggedFigures} from './cross/field-views.mjs'
import {makeKit} from './kit.mjs'

const {values}=parseArgs({options:{out:{type:'string'},url:{type:'string'},folder:{type:'string'},kit:{type:'string'}}})
assert.ok(!values.kit||!values.url,'Build kits from the local publication')
const path=values.out?resolve(values.out):tmpdir()
await mkdir(path,{recursive:true})
const tmp=await mkdtemp(join(path,'stage-'))
const dir=values.folder?resolve(values.folder):join(tmp,'site')
const edition=values.folder?JSON.parse(await readFile(join(dir,'edition.json'))):await publish(dir)
const guide=await readFile(new URL('../../EMBED.md',import.meta.url),'utf8')
const snippets=[...guide.matchAll(/^```(js|html)\n([\s\S]*?)^```$/gm)]
assert.deepEqual(snippets.map(s=>s[1]),['html','js','js'],'website and application examples')
const examples=new Map([['office.html',snippets[0][2]],['office.js',snippets[1][2]]])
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
    const raw=examples.has(file)?Buffer.from(examples.get(file)):await readFile(join(zip?tmp:dir,file))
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
async function pixels(page,selector='canvas'){
  const data=await page.locator(selector).evaluate(c=>{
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
  const outside=extra.map(e=>{
    const url=new URL(e.url)
    return {origin:url.origin,path:url.origin===new URL(root).origin?url.pathname:undefined,
      body:e.encodedBodySize,raw:e.decodedBodySize,cached:!e.transferSize}
  })
  return {requests:files.filter(f=>!f.cached).length,encoded:files.reduce((s,f)=>s+(f.cached?0:f.body),0),
    raw:files.reduce((s,f)=>s+(f.cached?0:f.raw),0),files,extra:outside}
}
async function download(page,button,name){
  const done=page.waitForEvent('download')
  await page.getByRole('button',{name:button,exact:true}).first().click()
  const file=join(tmp,name)
  await (await done).saveAs(file)
  return file
}
async function articleToWall(rack){
  const ctx=await browser.newContext({reducedMotion:'reduce'})
  try{
    const page=await surface(ctx,{width:360,height:780})
    const article=new URL('/notes/what-keeps-moving-when-the-slide-changes/#sorting-office',root)
    await page.goto(article.href,{waitUntil:'domcontentloaded'})
    const figure=page.locator('#sorting-office')
    await figure.scrollIntoViewIfNeeded()
    await figure.locator('canvas:visible').waitFor()
    const same=async (n,where,selector)=>{
      const expected=Buffer.from(rack.drawPhases([[n,61],[0,1],[0,1]]))
      const actual=await pixels(page,selector)
      assert.ok(actual.equals(expected),'unexpected pixels in '+where)
      return hash(actual)
    }
    const initial=await same(57,'article','#sorting-office canvas')
    await figure.locator('input').fill('101')
    await figure.locator('.reading').filter({hasText:'49 waiting'}).waitFor()
    const selected=await same(49,'revised article','#sorting-office canvas')
    assert.notEqual(initial,selected)
    await figure.locator('.visit').click()
    await ready(page,'station')
    const view=new URL(page.url()).hash
    assert.equal(view,'#post/p0.101h.0.0')
    assert.equal(await same(49,'slide'),selected)
    const slide=await transfer(page)
    await page.goto(await page.locator('#painting').evaluate(a=>a.href))
    await ready(page,'station')
    assert.equal(await same(49,'wall'),selected)
    const painting=await transfer(page)
    await page.locator('#return').click()
    await ready(page,'station')
    assert.equal(new URL(page.url()).hash,view)
    assert.equal(await same(49,'return to slide'),selected)
    return {view,initial,selected,slide,painting}
  }finally{await ctx.close()}
}
async function guideExamples(rack){
  const cwd=new URL('../../',import.meta.url)
  const line=execFileSync(process.execPath,['--input-type=module'],{
    cwd,input:snippets[2][2],encoding:'utf8'}).trim()
  assert.equal(line,"[ 'ack' ] 160 80 51200")
  const client=await browser.newContext({reducedMotion:'reduce'})
  try{
    const page=await surface(client,{width:360,height:720})
    const paths=[]
    page.on('request',req=>paths.push(req.url().slice(local.length)))
    await page.goto(local+'office.html')
    await page.waitForSelector('canvas:visible')
    const snapshot=n=>Buffer.from(rack.drawPhases([[n,61],[0,1],[0,1]]))
    assert.ok((await pixels(page)).equals(snapshot(57)))
    assert.equal(await page.locator('#count').textContent(),'10.0 s · 57 waiting')
    assert.match(await page.locator('canvas').getAttribute('aria-label'),/57 waiting\.$/)
    assert.equal(paths.filter(path=>path.endsWith('.wasm')).length,1)
    assert.equal(paths.filter(path=>path.endsWith('.gz')).length,1)
    assert.ok(!paths.includes(edition.entry.stage))
    await page.locator('#step').click()
    await page.waitForSelector('#count:has-text("49 waiting")')
    assert.match(await page.locator('canvas').getAttribute('aria-label'),/49 waiting\.$/)
    const selected=await pixels(page)
    assert.ok(selected.equals(snapshot(49)))
    assert.ok(!selected.equals(snapshot(57)))
    await page.locator('#visit').click()
    await ready(page,'station')
    assert.ok((await pixels(page)).equals(selected))
    await page.route('**/*.wasm',r=>r.abort())
    await page.goto(local+'office.html')
    await page.waitForSelector('#count:has-text("Use the link")')
    assert.equal(await page.locator('#visit').getAttribute('href'),'./#post')
    assert.equal(await page.locator('canvas:visible').count(),0)
  }finally{await client.close()}
}
async function edit(page,changed=false,open=false){
  if(await page.locator('#inside').isVisible())await page.locator('#inside').click()
  else{
    await page.locator('#chapters').click()
    await page.getByRole('button',{name:'Inside the talk'}).click()
  }
  await page.getByRole('button',{name:open?'Open project':changed?'Edit this slide':'Make a copy'}).click()
  await page.getByLabel(open?'Open a saved project':'Heading').waitFor()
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
      // On early failure the browser closes with responses still in flight.
      // Keep that diagnostic without masking the original failure.
      bodies.push(resp.body().then(hash,e=>{errors.push(e.message);return null}))
  })
  await page.goto(root)
  await ready(page,'ferry')
  await page.waitForTimeout(150)
  assert.ok((await pixels(page)).equals(Buffer.from(expected[0].draw(0))),'first pixels')
  const writes=await page.evaluate(()=>window.writes)
  await page.waitForTimeout(340)
  assert.equal(await page.evaluate(()=>window.writes),writes,'motion despite reduced motion')
  // Hold back the next animation callback while the clock advances two
  // seconds in the same task. A copied link must still name the last paint.
  const delayed=await page.evaluate(()=>{
    const time=performance.now()
    let extra=0
    Object.defineProperty(performance,'now',{configurable:true,value:()=>time+extra})
    try{
      document.querySelector('#pause').click()
      const before=window.writes
      extra=2000
      document.querySelector('#share').click()
      return [window.copied,window.writes-before]
    }finally{
      extra=0
      document.querySelector('#pause').click()
      delete performance.now
    }
  })
  assert.deepEqual(delayed,[root+'#ferry/0.0.0.0',0])
  report.open=await transfer(page)
  assert.equal(report.open.files.filter(f=>f.name.endsWith('.gz')).length,1)
  assert.equal(report.open.files.filter(f=>f.name.endsWith('.wasm')).length,1)
  assert.ok(!report.open.files.some(f=>f.name.endsWith('.queue.json')))
  if(!values.url)assert.deepEqual(report.open.extra,[])
  assert.ok(!report.open.files.some(f=>f.name.includes('portable')||f.name.includes('workshop')||f.name===edition.entry.compose))
  await page.goto(root+'#ferry/p0.288h.120.0h')
  await page.waitForFunction(()=>document.querySelector('input[type=range]').value==='288')
  const held=expected[0].drawPhases([[1,4],[1,2],[0,1]]).slice()
  assert.ok((await pixels(page)).equals(Buffer.from(held)),'cold ferry state')
  async function inspectFrame(phases,events,ink){
    await page.locator('#inside').click()
    assert.doesNotMatch(await page.locator('#panelBody').innerText(),/\b(Blood|Phaseblood|Lifeblood)\b/i)
    await page.locator('.snapshot summary').click()
    const rows=await page.locator('.snapshot dd').allTextContents()
    assert.deepEqual(rows,[...phases.map(pair=>pair.join(' / ')),events.join(', ')||'None',...(ink?[ink]:[])])
    const snapshot=await page.locator('.snapshot').innerText()
    assert.match(snapshot,/Phaseblood · WebAssembly/)
    assert.match(snapshot,/Lifeblood/)
    const poses=await page.locator('.snapshot small').allTextContents()
    assert.deepEqual(poses,ink?['Pose 8 of 32','Pose 3 of 6 · 4 of 8','Pose 0 of 14 · 0 of 4']:
      ['Pose 49 of 61','Pose 0 of 32','Pose 0 of 10 · 0 of 12'])
    await page.keyboard.press('Escape')
  }
  const turns=expected[0].phasesAt([288,120,0])
  const active=expected[0].eventsAtPhases(turns)
  const picture=page=>page.locator('main canvas').getAttribute('aria-label')
  assert.match(await picture(page),/traveller.*lights are on.*eastern turn/)
  await inspectFrame(turns,active,'On')
  await page.keyboard.press('ArrowRight')
  await page.waitForSelector('#actions .switch')
  const lit=await pixels(page)
  const crop=Buffer.concat(Array.from({length:46},(_,k)=>{
    const start=4*((k+22)*160+28)
    return Buffer.from(held.subarray(start,start+92*4))
  }))
  assert.ok(lit.equals(crop),'slide crop did not preserve the ferry')
  assert.match(await picture(page),/windows.*lights are on.*eastern turn/)
  assert.doesNotMatch(await picture(page),/traveller/)
  await page.locator('#actions .switch').click()
  assert.match(await picture(page),/lights are off/)
  assert.notDeepEqual(hash(await pixels(page)),hash(lit))
  await inspectFrame(turns,active,'Off')
  await page.locator('#actions .switch').click()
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
  assert.match(await picture(second),/57 waiting\.$/)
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
  assert.match(await picture(page),/49 waiting\.$/)
  assert.ok((await pixels(page)).equals(Buffer.from(expected[1].drawPhases([[49,61],[0,1],[0,1]]))))
  const queue=expected[1].phasesAt([101,0,0])
  queue[0]=[49,61]
  await inspectFrame(queue,expected[1].eventsAtPhases(queue))
  await page.locator('#next').click()
  await ready(page,'sorter')
  assert.ok((await pixels(page)).equals(Buffer.from(expected[2].drawPhases([[20,32],[20,32]]))))
  await page.locator('input[type=range]').fill('21')
  assert.match(await picture(page),/upper run.*lower run/)
  assert.ok((await pixels(page)).equals(Buffer.from(expected[2].drawPhases([[21,32],[21,32]]))))
  assert.deepEqual((await Promise.all(bodies)).sort(),[baseline,...source].map(hash).sort())
  report.complete=await transfer(page)
  await page.goto(root+'#tick')
  await page.waitForFunction(()=>document.querySelectorAll('input[type=range]').length===2)
  await page.locator('input[type=range]').first().fill('20')
  assert.match(await picture(page),/lower run/)
  assert.doesNotMatch(await picture(page),/upper run/)
  assert.ok((await pixels(page)).equals(Buffer.from(expected[2].drawPhases([[20,32],[31,32]]))))
  await page.goto(root+'#post')
  await ready(page,'station')
  assert.match(await page.locator('#painting').getAttribute('href'),/#station\/p0\.101h\.0\.0\/post$/)
  await page.locator('.jump').first().click()
  assert.match(await page.locator('#painting').getAttribute('href'),/#station\/p0\.100h\.0\.0\/post$/)
  const wall=await surface(ctx)
  await wall.goto(await page.locator('#painting').evaluate(a=>a.href))
  await ready(wall,'station')
  assert.ok((await pixels(wall)).equals(station))
  assert.equal(await picture(wall),await picture(page))
  report.wall=await transfer(wall)
  if(!values.url)assert.equal(report.wall.files.filter(f=>/\.(wasm|gz)$/.test(f.name)&&!f.cached).length,0)
  const back=await wall.locator('#return').evaluate(a=>a.href)
  assert.equal(back,root+'#post/p0.100h.0.0')
  await wall.goto(back)
  await ready(wall,'station')
  assert.ok((await pixels(wall)).equals(station))
  assert.equal(await picture(wall),await picture(page))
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
      await print.pdf({path,format,landscape:true,tagged:true,printBackground:format==='A4'})
      const tags=taggedFigures(execFileSync('pdfinfo',['-struct-text',path],{encoding:'utf8'}))
      assert.equal(tags.length,7)
      assert.deepEqual(tags,await print.locator('#handout canvas').evaluateAll(nodes=>nodes.map(c=>c.getAttribute('aria-label'))))
      assert.match(tags[1],/windows.*lights are on/)
      assert.match(tags[3],/57 waiting\.$/)
      assert.doesNotMatch(tags[4],/upper run|lower run/)
      assert.match(tags[5],/upper run.*lower run/)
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
          else if(frames.push([data.sample,data.running,data.view,data.alt,data.detail])===2)resolve(frames)
        }
        worker.postMessage({book,at:0})
        worker.postMessage({position:288,play:false,at:2})
      })
    }finally{worker.terminate()}
  },{entry:edition.entry.figure,book:{engine:edition.engine,works:[edition.works[0]]}})
  assert.deepEqual(views.map(view=>view.slice(0,3)),[[0,true,'0.0.0.0'],[288,false,'0.288h.0.0']])
  assert.doesNotMatch(views[0][3],/eastern turn/)
  assert.match(views[1][3],/lights are on.*eastern turn/)
  assert.equal(views[0][4],'')
  assert.equal(views[1][4],'The ferry is at its eastern turn.')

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

  // Make a second version of one drawing, close the editing tab, reopen
  // the project and publish it. The two slides must still disagree.
  const author=await browser.newContext({reducedMotion:'reduce'})
  const office=await surface(author)
  await office.goto(root+'#post')
  await ready(office,'station')
  await edit(office)
  await office.locator('summary').click()
  await office.getByRole('button',{name:'Try one attempt'}).click()
  await office.waitForSelector('summary:has-text("0 at 10 s")')
  await office.getByLabel('Heading').fill('One attempt')
  await office.getByRole('button',{name:'Add as next slide'}).click()
  await office.waitForSelector('#count:has-text("5 / 8")')
  const empty=Buffer.from(expected[1].drawPhases([[0,61],[0,1],[0,1]]))
  assert.ok((await pixels(office)).equals(empty),'wrong one-attempt rack')
  await edit(office,true)
  const project=await download(office,'Save project','Talk.phasepaint.json')
  report.project=(await readFile(project)).length
  await office.locator('#inside').click()
  const editor=await download(office,'Get offline editor','offline-editor.html')
  report.editor=(await readFile(editor)).length
  await author.close()
  const fresh=await browser.newContext({reducedMotion:'reduce'})
  const reopened=await surface(fresh,{width:360,height:740})
  await reopened.goto(root)
  await ready(reopened,'ferry')
  await edit(reopened,false,true)
  const input=reopened.getByLabel('Open a saved project')
  await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')})
  await reopened.waitForSelector('#panel p:has-text("unchanged")')
  await input.setInputFiles(project)
  await reopened.getByRole('button',{name:'Open 8 slides'}).click()
  await reopened.waitForSelector('#count:has-text("1 / 8")')
  await reopened.goto(root+'#post')
  await ready(reopened,'station')
  assert.ok((await pixels(reopened)).equals(Buffer.from(station)))
  await reopened.locator('#next').click()
  await reopened.waitForSelector('#count:has-text("5 / 8")')
  assert.ok((await pixels(reopened)).equals(empty),'binding lost after project reopen')
  await edit(reopened,true)
  await reopened.locator('summary').click()
  const recordings=reopened.getByLabel('Open a queue recording')
  const retries=Object.keys(edition.files).find(file=>file.endsWith('.queue.json')&&file.includes('retries-'))
  await recordings.setInputFiles(join(dir,retries))
  await reopened.waitForSelector('summary:has-text("57 at 10 s")')
  await recordings.setInputFiles(project)
  await reopened.waitForSelector('details p:has-text("previous data")')
  await reopened.getByRole('button',{name:'Preview'}).click()
  await reopened.waitForSelector('.reading:has-text("57 waiting")')
  assert.ok((await pixels(reopened)).equals(Buffer.from(station)),'wrong re-bound painting')
  await fresh.close()
  const desk=await browser.newContext({offline:true,reducedMotion:'reduce'})
  const localEdit=await surface(desk)
  localEdit.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())})
  const workshop=pathToFileURL(editor).href
  await localEdit.goto(workshop)
  await ready(localEdit,'station')
  assert.ok((await pixels(localEdit)).equals(empty),'wrong opening in offline editor')
  await edit(localEdit,true,true)
  await localEdit.getByLabel('Open a saved project').setInputFiles(project)
  await localEdit.getByRole('button',{name:'Open 8 slides'}).click()
  await ready(localEdit,'ferry')
  await localEdit.goto(workshop+'#post')
  await ready(localEdit,'station')
  await edit(localEdit,true)
  await localEdit.locator('summary').click()
  await localEdit.getByRole('button',{name:'Try one attempt'}).click()
  await localEdit.waitForSelector('summary:has-text("0 at 10 s")')
  await localEdit.getByLabel('Heading').fill('Edited offline')
  const offlineArchive=await download(localEdit,'Website ZIP','edited.zip')
  const folder=join(tmp,'zip','revised')
  execFileSync('python3',['-m','zipfile','-e',offlineArchive,folder])
  const revised=await readFile(join(folder,'index.html'),'utf8')
  const zipBook=JSON.parse(revised.match(/id="book">(.+?)<\/script>/)[1])
  assert.ok(!zipBook.export&&!zipBook.templates&&!revised.includes('phasepaint.queue/1'))
  for(const file of [zipBook.engine,...zipBook.works.map(w=>w.program)]){
    assert.ok(!file.data,'website duplicated embedded files')
    assert.equal(hash(await readFile(join(folder,file.path))),file.sha)
  }
  await edit(localEdit,true)
  const fromDesk=await download(localEdit,'Offline HTML','edited.html')
  await localEdit.goto(pathToFileURL(fromDesk).href+'#post')
  await ready(localEdit,'station')
  assert.ok((await pixels(localEdit)).equals(empty),'wrong rack in local reader')
  assert.equal(await localEdit.locator('h1').textContent(),'Edited offline')
  await localEdit.goto(workshop+'#post')
  await ready(localEdit,'station')
  await edit(localEdit,true,true)
  const short=JSON.parse(await readFile(project))
  short.art={station:short.art.station}
  short.slides=short.slides.slice(3,5)
  await localEdit.getByLabel('Open a saved project').setInputFiles({
    name:'short.phasepaint.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(short))})
  await localEdit.getByRole('button',{name:'Open 2 slides'}).click()
  await localEdit.waitForSelector('#count:has-text("1 / 2")')
  await edit(localEdit,true)
  const compact=await download(localEdit,'Website ZIP','rack.zip')
  const names=execFileSync('python3',['-c',
    'import zipfile,sys; print("\\n".join(zipfile.ZipFile(sys.argv[1]).namelist()))',compact],{encoding:'utf8'}).trim().split('\n')
  assert.deepEqual(names.sort(),['index.html','stage.css','play.js','license.txt',edition.engine.path.split('/').pop(),
    edition.works[1].program.path.split('/').pop()].sort())
  report.rackZip=(await readFile(compact)).length
  assert.deepEqual(network,[])
  await desk.close()
  const republished=await browser.newPage({reducedMotion:'reduce'})
  await republished.goto(local+'zip/revised/#post')
  await ready(republished,'station')
  assert.ok((await pixels(republished)).equals(empty),'wrong rack in published revision')
  assert.equal(await republished.locator('h1').textContent(),'Edited offline')
  await republished.close()
  await guideExamples(expected[1])
  if(root==='https://kotona.app/phasepaint/'){
    report.fromArticle=await articleToWall(expected[1])
    for(const view of [report.open,report.link,report.complete,report.wall,
      report.fromArticle.slide,report.fromArticle.painting]){
      for(const row of view.extra)assert.equal(row.origin+row.path,'https://kotona.app/cdn-cgi/speculation')
    }
    for(const view of [report.wall,report.fromArticle.slide,report.fromArticle.painting]){
      const media=view.files.filter(f=>/\.(wasm|gz)$/.test(f.name))
      assert.equal(media.length,2)
      assert.ok(media.every(f=>f.cached),'expected warm software and painting')
    }
  }
  assert.deepEqual(errors,[])
  report.networkRequestsOnLocalServer=requests.length
  return {station,empty}
}
// Exercise the exact archive before writing anything to the release path.
async function unpackAndCheck(kit,{station,empty}){
  const zip=join(tmp,'candidate.zip'),field=join(tmp,'field')
  await writeFile(zip,kit)
  execFileSync('python3',['-m','zipfile','-e',zip,field])
  execFileSync('python3',['-m','zipfile','-e',join(field,'Website.zip'),join(tmp,'zip','kit')])
  const network=[]
  const offline=await browser.newContext({offline:true,reducedMotion:'reduce'})
  offline.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url())})
  const hosted=await browser.newContext({reducedMotion:'reduce'})
  try{
    const desk=await surface(offline)
    const editor=pathToFileURL(join(field,'Editor.html')).href
    await desk.goto(editor)
    await ready(desk,'ferry')
    async function open(name,count){
      await edit(desk,false,true)
      await desk.getByLabel('Open a saved project').setInputFiles(join(field,name+'.phasepaint.json'))
      await desk.getByRole('button',{name:'Open '+count+' slides'}).click()
      await desk.waitForSelector('#count:has-text("1 / '+count+'")')
      await ready(desk,'ferry')
    }
    await open('Compare-attempts',8)
    await desk.goto(editor+'#post')
    await ready(desk,'station')
    assert.ok((await pixels(desk)).equals(station),'wrong opening rack in the exercise')
    await desk.locator('#next').click()
    await desk.waitForSelector('#count:has-text("5 / 8")')
    assert.ok((await pixels(desk)).equals(empty),'wrong comparison rack in the exercise')
    await open('Harbour',4)
    assert.equal(await desk.locator('#heading').textContent(),'Viimeinen lautta')
    assert.equal(await desk.locator('#body').evaluate(p=>getComputedStyle(p).whiteSpace),'pre-line')
    await desk.goto(editor+'#rasail')
    await ready(desk,'station')
    assert.equal(await desk.locator('#body').evaluate(p=>getComputedStyle(p).direction),'rtl')
    await edit(desk,true)
    for(const label of ['Heading','Caption'])
      assert.equal(await desk.getByLabel(label,{exact:true}).evaluate(el=>getComputedStyle(el).direction),'rtl')
    await desk.keyboard.press('Escape')
    await open('Original',7)
    const urls=[pathToFileURL(join(field,'The-last-crossing.html')).href,local+'zip/kit/']
    for(const [i,context] of [offline,hosted].entries()){
      const reader=await surface(context,{width:360,height:740})
      await reader.goto(urls[i]+'#post')
      await ready(reader,'station')
      assert.equal(await reader.locator('#count').textContent(),'4 / 7')
      assert.ok((await pixels(reader)).equals(station),'wrong station in extracted reader')
      await reader.locator('#next').click()
      await ready(reader,'sorter')
      await reader.goto(urls[i]+'#ferry')
      await ready(reader,'ferry')
    }
    assert.deepEqual(network,[])
  }finally{await offline.close();await hosted.close()}
}
async function pack(frames){
  const ctx=await browser.newContext({reducedMotion:'reduce'})
  try{
    const page=await surface(ctx)
    await page.goto(local)
    await ready(page,'ferry')
    const source=await page.locator('#book').evaluate(el=>JSON.parse(el.textContent))
    await page.locator('#inside').click()
    const editor=await readFile(await download(page,'Get offline editor','Original-editor.html'))
    await assert.rejects(makeKit(await readFile(join(tmp,'offline-editor.html')),source,edition.files),/fresh editor/)
    await assert.rejects(makeKit(editor,source,{}),/Missing or mismatched/)
    const kit=await makeKit(editor,source,edition.files)
    await unpackAndCheck(kit,frames)
    assert.deepEqual(errors,[])
    await writeFile(values.kit,kit,{flag:'wx'})
    console.log('Offline kit',kit.length,'bytes',hash(kit))
  }finally{await ctx.close()}
}
try{
  const frames=await verify()
  if(values.kit)await pack(frames)
  if(values.out)await writeFile(join(tmp,'transfer.json'),JSON.stringify(report,null,2)+'\n')
  for(const key of ['open','link','complete','wall']){
    const {requests,encoded,raw,extra}=report[key]
    console.log(key,{requests,encoded,raw,extra})
  }
  console.log({offline:report.offline,siteZip:report.siteZip,project:report.project,editor:report.editor,browser:report.browser})
  if(values.out)console.log('Evidence',tmp)
}finally{
  await browser.close()
  server.close()
  if(!values.out)await rm(tmp,{recursive:true,force:true})
}
