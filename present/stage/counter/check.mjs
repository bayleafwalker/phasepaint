// Run the public website export, offline reader and editor without supplying
// the browser any implementation from outside the edition.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:http'
import {mkdir,mkdtemp,readFile,readdir,writeFile} from 'node:fs/promises'
import {extname,join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {gunzipSync,gzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {openProgram} from '../../../experiments/living/lifeblood/program.mjs'
import {hash} from '../build.mjs'
import {inspectWebsite} from '../verify-site.mjs'
import {makeEdition} from './edition.mjs'
import {poses,dock,stride} from './scene.mjs'
import * as score from './score.mjs'

const {values}=parseArgs({options:{out:{type:'string'},url:{type:'string'},kit:{type:'string'},'kotona-search':{type:'boolean'}}})
if(values['kotona-search']&&!values.url)throw Error('Use --kotona-search only with --url')
if(!values.out)throw Error('Use --out PATH and optionally --kit PATH or --url https://host/path/')
const out=resolve(values.out)
await mkdir(out,{recursive:true})
const tmp=await mkdtemp(join(out,'letters-'))
console.log(tmp)
const kit=values.kit?resolve(values.kit):join(tmp,'kit')
if(!values.kit)await makeEdition(kit)
const file=name=>pathToFileURL(join(kit,name)).href
const unzip=(zip,to)=>execFileSync('python3',['-m','zipfile','-e',zip,to])
const site=join(tmp,'site')
unzip(join(kit,'Website.zip'),site)
const files={}
for(const name of (await readdir(site)).sort())files[name]=await readFile(join(site,name))
const unpack=html=>JSON.parse(String(html).match(/id="book">(.+?)<\/script>/)[1])
const book=unpack(files['index.html'])
const {engine,works:[work]}=book
// The first hosted edition had a single general description. Only that
// exact historical export is exempt from the per-view check.
const legacy=hash(files['index.html'])==='54f9a2f0d1b8951be6c0ed6338318b67450068134b6ed0c1487db5925b5ed0fb'
assert.deepEqual(Object.keys(files),['index.html','stage.css',engine.path,work.program.path,'license.txt','play.js'].sort())
assert.deepEqual(book.slides,score.slides)
assert.ok(!book.export&&!book.templates&&!book.poster&&!book.initial)
assert.equal(work.id,'counter')
assert.equal(hash(files[engine.path]),engine.sha)
assert.equal(hash(files[work.program.path]),work.program.sha)
const reference=await openProgram(files[engine.path],gunzipSync(files[work.program.path]))
const expected=(a,b)=>Buffer.from(reference.drawPhases([[a,poses],[b,poses]]))
const last=dock+7*stride
const names=['watch','first','last','evidence']
const states=[[0,0],[dock,dock],[last,last],[last,dock]]
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.wasm':'application/wasm','.gz':'application/gzip','.txt':'text/plain'}
const server=createServer((req,res)=>{
  const name=req.url.slice(1)||'index.html'
  if(!Object.hasOwn(files,name)){res.writeHead(404);res.end();return}
  const gzip=!name.endsWith('.gz')
  res.writeHead(200,{'Content-Type':types[extname(name)],'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'",
    ...(gzip?{'Content-Encoding':'gzip'}:{})})
  res.end(gzip?gzipSync(files[name],{level:9}):files[name])
})
await new Promise(ready=>server.listen(0,'127.0.0.1',ready))
const local='http://127.0.0.1:'+server.address().port+'/'
const root=values.url||local
assert.ok(root===local||root.startsWith('https://')&&root.endsWith('/'))
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
const errors=[],network=[]
const evidence={browser:browser.version(),origin:values.url?'published':'loopback',
  bytes:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,v.length])),frames:{},layouts:[]}
const button=(page,name)=>page.getByRole('button',{name,exact:true}).first()
const ready=page=>page.waitForSelector('main[aria-busy=false] canvas[data-work=counter]:visible')
const grab=async (page,selector='main canvas')=>Buffer.from(await page.locator(selector).evaluate(c=>{
  const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
  let binary=''
  for(let i=0;i<data.length;i+=4096)binary+=String.fromCharCode(...data.subarray(i,i+4096))
  return btoa(binary)
}),'base64')
function checkWords(alt,[a,b]){
  assert.ok(alt.startsWith(work.alt))
  const upper=a%stride<dock?null:1+Math.floor(a/stride)
  const lower=b%stride<dock?null:Math.floor(b/stride)||8
  for(const [name,n] of [['upper',upper],['lower',lower]]){
    const word=alt.match(new RegExp(name+' window holds (orange )?B([1-8])\\.'))
    assert.equal(word&&+word[2],n,alt)
    assert.equal(Boolean(word?.[1]),n===8)
  }
}
const match=async(page,pair,selector='main canvas')=>{
  const actual=await grab(page,selector)
  assert.ok(actual.equals(expected(...pair)),'Wrong pixels at '+pair.join(', '))
  if(!legacy)checkWords(await page.locator(selector).getAttribute('aria-label'),pair)
  return hash(actual)
}
async function tab(offline=false,motion='reduce'){
  const context=await browser.newContext({offline,reducedMotion:motion,viewport:{width:1366,height:768}})
  if(offline)context.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url())})
  const page=await context.newPage()
  page.on('pageerror',err=>errors.push(err.message))
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}}))
  return page
}
async function save(page,label,name){
  const done=page.waitForEvent('download')
  await button(page,label).click()
  const path=join(tmp,name)
  await (await done).saveAs(path)
  return path
}
async function reading(where,url,width,blocked=false,slides=score.slides){
  const offline=url.startsWith('file:')
  const page=await browser.newPage({offline,javaScriptEnabled:blocked,viewport:{width,height:700}})
  const calls=[]
  page.on('request',req=>{if(/^https?:/.test(req.url()))calls.push(req.url())})
  if(blocked)await page.route('**/play.js',route=>route.abort())
  try{
    await page.goto(url)
    const titles=page.locator('main :is(h1,h2)')
    const bodies=page.locator('#body,.transcript h2+p')
    assert.deepEqual(await titles.allTextContents(),slides.map(s=>s.title))
    assert.deepEqual(await bodies.allTextContents(),slides.map(s=>s.body))
    for(const text of [...await titles.all(),...await bodies.all()])assert(await text.isVisible())
    assert.equal(await page.locator('main canvas:visible,button:visible,nav:visible').count(),0)
    const still=page.locator('main img:visible')
    assert.equal(await still.count(),1)
    if(!legacy)checkWords(await still.getAttribute('alt'),[dock,dock])
    const frame=await still.evaluate(async img=>{
      await img.decode()
      const c=document.createElement('canvas'),g=c.getContext('2d')
      c.width=img.naturalWidth
      c.height=img.naturalHeight
      g.drawImage(img,0,0)
      const data=g.getImageData(0,0,c.width,c.height).data
      let bytes=''
      for(let i=0;i<data.length;i+=4096)bytes+=String.fromCharCode(...data.subarray(i,i+4096))
      return btoa(bytes)
    })
    assert.ok(Buffer.from(frame,'base64').equals(expected(dock,dock)),'Cover differs from the first pickup')
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
    if(offline)assert.deepEqual(calls,[])
    assert.ok(!calls.some(path=>/\.(?:wasm|qfp\.gz)$/.test(path)))
    if(!blocked)assert.ok(!calls.some(path=>path.endsWith('.js')))
    await page.screenshot({path:join(tmp,where+'.png'),fullPage:true})
    return {width,captions:slides.length,blocked,poster:hash(Buffer.from(frame,'base64'))}
  }finally{await page.close()}
}
async function inspect(page,where){
  assert.equal(await page.locator('.transcript').isVisible(),false)
  for(const [i,pair] of states.entries()){
    if(i)await page.locator('#next').click()
    await page.locator('#count').filter({hasText:(i+1)+' / 4'}).waitFor()
    assert.equal(await page.title(),score.slides[i].title+' · Phasepaint Present')
    evidence.frames[where+'-'+names[i]]=await match(page,pair)
    if(!legacy){
      const words=await page.locator('main canvas').getAttribute('aria-label')
      const sliders=await page.locator('#actions input').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-valuetext')))
      assert.equal(sliders.length,score.slides[i].controls.length)
      const active=words.slice(work.alt.length).trim()
      assert.deepEqual(sliders.join(' ').match(/(?:upper|lower) window holds (?:orange )?B\d/g),
        active.match(/(?:upper|lower) window holds (?:orange )?B\d/g))
      ;(evidence.descriptions??={})[where+'-'+names[i]]=words
    }
    if(i===1){
      assert.deepEqual(await page.locator('.reading').allTextContents(),['B1 first','B8 first'])
      await page.locator('#inside').click()
      await page.locator('details summary').click()
      assert.match(await page.locator('.snapshot').textContent(),/ordinary-b1, priority-b8/)
      await page.keyboard.press('Escape')
    }
  }
  await page.locator('#inside').click()
  await button(page,'Handout').click()
  await page.waitForSelector('#handout article:nth-of-type(4)')
  for(const [i,pair] of states.entries()){
    const selector='#handout article:nth-of-type('+(i+1)+') canvas'
    await match(page,pair,selector)
    if(!legacy)assert.equal(await page.locator(selector).getAttribute('aria-label'),evidence.descriptions[where+'-'+names[i]])
  }
  await button(page,'Back to talk').click()
  await match(page,states[3])
}
try{
  if(values.url)evidence.delivery=await inspectWebsite(files,root,values['kotona-search'])
  const page=await tab()
  await page.goto(root)
  await ready(page)
  const resources=await page.evaluate(()=>['navigation','resource'].flatMap(type=>
    performance.getEntriesByType(type).map(({name,transferSize,encodedBodySize,decodedBodySize})=>
      ({name,body:encodedBodySize,raw:decodedBodySize,transferSize}))))
  evidence.files=resources.map(({name,...entry})=>({file:name.startsWith(root)?name.slice(root.length)||'index.html':name,...entry}))
  for(const name of Object.keys(files).filter(name=>name!=='license.txt')){
    const resource=evidence.files.find(r=>r.file===name)
    assert.ok(resource&&resource.body>0,'Missing resource '+name)
    if(name!=='index.html')assert.equal(resource.raw,files[name].length)
  }
  evidence.body=evidence.files.reduce((sum,r)=>sum+r.body,0)
  console.log(evidence.body,'encoded body bytes')
  await inspect(page,'site')
  await page.getByLabel('Upper belt position').fill('7')
  await match(page,[7,dock])
  await page.locator('#share').click()
  const copied=await page.evaluate(()=>window.copied)
  assert.equal(copied,root+'#evidence/p0.7h.'+dock+'h')
  const copy=await tab(false,'no-preference')
  await copy.goto(copied)
  await ready(copy)
  await match(copy,[7,dock])
  await button(copy,'Play upper belt').click()
  await copy.waitForFunction(()=>+document.querySelector('input').value>7)
  await button(copy,'Hold upper belt').click()
  const [a,b]=await copy.locator('input').evaluateAll(inputs=>inputs.map(input=>+input.value))
  assert.ok(a>7&&b===dock)
  await match(copy,[a,b])
  await copy.context().close()
  await page.reload()
  await ready(page)
  await page.goto(root+'#watch')
  for(const [width,height] of [[320,568],[360,640],[390,844],[1366,768]]){
    await page.setViewportSize({width,height})
    for(const [i,id] of names.entries()){
      await page.goto(root+'#'+id)
      await page.locator('#count').filter({hasText:(i+1)+' / 4'}).waitFor()
      await match(page,states[i])
      const layout=await page.evaluate(()=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect()
        return {overflow:document.documentElement.scrollWidth>innerWidth,
          artWidth:rect('main canvas').width,nav:rect('nav').bottom,
          controls:rect('#actions').bottom,below:document.documentElement.scrollHeight-innerHeight}
      })
      assert.ok(!layout.overflow&&layout.artWidth>250&&layout.below<=1,JSON.stringify(layout))
      evidence.layouts.push({width,height,id,...layout})
      if(!values.url&&(i===1||i===0))await page.screenshot({path:join(tmp,id+'-'+width+'.png'),fullPage:true})
    }
  }
  await page.context().close()
  const reader=await tab(true)
  await reader.goto(file('Which-letter.html'))
  await ready(reader)
  await inspect(reader,'offline')
  await reader.context().close()
  const editor=await tab(true)
  await editor.goto(file('Editor.html')+'#first')
  await ready(editor)
  await match(editor,states[1])
  await editor.getByLabel('Lower belt position').fill('7')
  const compose=async label=>{await editor.locator('#inside').click();await button(editor,label).click()}
  await compose('Make a copy')
  const revised='B8 is still in the air.'
  await editor.getByLabel('Heading').fill(revised)
  await button(editor,'Add as next slide').click()
  await editor.locator('#count').filter({hasText:'3 / 5'}).waitFor()
  await match(editor,[dock,7])
  await compose('Edit this slide')
  const project=await save(editor,'Save project','Revised.phasepaint.json')
  await editor.reload()
  await ready(editor)
  await compose('Open project')
  await editor.getByLabel('Open a saved project').setInputFiles(project)
  await button(editor,'Open 5 slides').click()
  await editor.locator('#count').filter({hasText:'1 / 5'}).waitFor()
  await editor.locator('#route button').nth(2).click()
  await editor.locator('h1').filter({hasText:revised}).waitFor()
  await match(editor,[dock,7])
  await compose('Edit this slide')
  const hosted=await save(editor,'Website ZIP','Revised.zip')
  unzip(hosted,join(tmp,'revised'))
  for(const [name,data] of Object.entries(files))if(name!=='index.html')
    assert.ok((await readFile(join(tmp,'revised',name))).equals(data),'Publishing changed '+name)
  assert.equal(unpack(await readFile(join(tmp,'revised','index.html'))).slides[2].title,revised)
  await compose('Edit this slide')
  const revisedTalk=await save(editor,'Offline HTML','Revised.html')
  await editor.context().close()
  const reopen=await tab(true)
  await reopen.goto(pathToFileURL(revisedTalk).href+'#view-1')
  await ready(reopen)
  await match(reopen,[dock,7])
  assert.equal(await reopen.locator('h1').textContent(),revised)
  await reopen.context().close()
  evidence.reading={
    phone:await reading('reading-320',root,320),
    scriptUnavailable:await reading('reading-blocked',root,1366,true),
    reader:await reading('reading-file',file('Which-letter.html'),390),
    editor:await reading('reading-editor',file('Editor.html'),768),
    revision:await reading('reading-revision',pathToFileURL(revisedTalk).href,360,false,
      unpack(await readFile(revisedTalk)).slides)
  }
  assert.deepEqual(errors,[])
  assert.deepEqual(network,[])
  evidence.revision={slides:5,changedWebFiles:['index.html'],offlineNetworkRequests:network.length}
  await writeFile(join(tmp,'checks.json'),JSON.stringify(evidence,null,2)+'\n')
  console.log(evidence.layouts.length,'views, 8 handout pictures, saved link and offline revision verified')
}finally{
  await browser.close()
  server.close()
}
