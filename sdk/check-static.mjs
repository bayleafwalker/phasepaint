import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {withFirefox} from '../assurance/firefox.mjs'
import {chromium} from 'playwright'
import {fixtures} from './portable-check.mjs'
import {openRegions,packRegions} from './panorama/regions.mjs'
import {painting as fjord} from './panorama/painting.mjs'
import {offline} from './offline.mjs'
import {buildStatic} from './static.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-static-'))
const path=name=>join(root,name)
const site=path('site'),list=path('list.json')
const errors=[],requests=[]
let browser,server,fault
const entries=['lfb','lfd','qfp1','qfp2'].map(key=>({key,src:key+'.pp',view:key+'-288.pr'}))
entries.push({key:'index',src:'lfb.pp'})
try{
  fixtures(root)
  const data=await packRegions(fjord())
  const book=await openRegions({length:data.length,read:(at,n)=>data.subarray(at,at+n)})
  const viewport={x:23920,y:18360,width:10240,height:5600}
  const {record}=await book.region({viewport,outputWidth:256,outputHeight:140,sample:288n,phases:{boat:[1,2]}})
  for(const [key,bytes] of [['pi',data],['ps',await book.archive([viewport])]]){
    const src=key+'.pp',view=key+'-288.pr'
    entries.push({key,src,view})
    writeFileSync(path(src),bytes)
    writeFileSync(path(view),record)
  }
  function frame(key){
    const args=key==='pi'||key==='ps'?['--region',path(key+'.pp'),...Object.values(viewport).map(String)]:[path(key+'.pp')]
    return execFileSync('sdk/native/out/mole',[...args,'--request',path(key+'-288.pr')],{stdio:['ignore','pipe','pipe']})
  }
  for(const rows of [[{key:'../test'}],[entries[0],entries[0]]]){
    writeFileSync(list,JSON.stringify(rows))
    await assert.rejects(buildStatic(list,site),/page name/)
  }
  writeFileSync(list,JSON.stringify([entries[0],{...entries[2],view:entries[0].view}]))
  await assert.rejects(buildStatic(list,site),/request/i)
  writeFileSync(list,JSON.stringify(entries))
  const pages=await buildStatic(list,site)
  const files=readdirSync(site)
  assert.equal(files.filter(n=>n.endsWith('.ppreader')).length,3)
  assert.equal(files.filter(n=>n.endsWith('.pp')).length,6)
  server=createServer((req,res)=>{
    const name=req.url.slice(1)
    if(!files.includes(name)){res.writeHead(404).end();return}
    const data=readFileSync(join(site,name))
    requests.push({name,bytes:data.length})
    const html=name.endsWith('.html')
    res.setHeader('Content-Type',html?'text/html':'application/octet-stream')
    res.setHeader('Cache-Control',html?'no-store':'public,max-age=31536000,immutable')
    if(fault?.name===name){
      if(fault.mode==='short')return res.end(data.subarray(0,-1))
      if(fault.mode==='long')return res.end(Buffer.concat([data,Buffer.of(1)]))
      if(fault.mode==='bad')data[0]^=1
      if(fault.mode==='drop'){
        res.setHeader('Content-Length',data.length)
        res.write(data.subarray(0,100))
        return setTimeout(()=>res.destroy(),40)
      }
    }
    res.end(data)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url=key=>'http://127.0.0.1:'+server.address().port+'/'+key+'.html'
  browser=await chromium.launch({executablePath:process.env.CHROME})
  async function fresh(offline=false){
    const page=await browser.newPage({offline})
    page.setDefaultTimeout(7500)
    page.on('pageerror',e=>errors.push(String(e)))
    page.on('request',req=>{
      if(/^https?:/.test(req.url())&&(offline||!req.url().startsWith(url('index').replace('index.html',''))))errors.push(req.url())
    })
    return page
  }
  const pixels=async page=>Buffer.from(await page.evaluate(()=>{
    const c=document.querySelector('canvas')
    return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
  }))
  async function ready(page){
    await page.waitForSelector('#controls:enabled')
    assert.equal(await page.textContent('#error'),'')
    assert.deepEqual(errors,[])
  }
  const page=await fresh(),seen=new Set()
  for(const {key,reader,painting,html} of pages){
    requests.length=0
    await page.goto(url(key))
    await ready(page)
    const expected=[{name:key+'.html',bytes:html}]
    for(const asset of [reader,painting]){
      if(!seen.has(asset.name))expected.push({name:asset.name,bytes:asset.size})
      seen.add(asset.name)
    }
    const order=(a,b)=>a.name.localeCompare(b.name)
    assert.deepEqual(requests.sort(order),expected.sort(order))
    console.log(key,{reader:reader.size,media:painting.size,html,requests:requests.length,body:requests.reduce((n,r)=>n+r.bytes,0)})
    if(key==='index')continue
    const input=path(key+'.pp')
    const native=frame(key)
    assert.ok(native.equals(await pixels(page)))
    await page.context().setOffline(true)
    await page.click('#closer')
    await ready(page)
    await page.click('#step')
    const shot=await pixels(page)
    async function save(id,file){
      const download=page.waitForEvent('download')
      await page.click('#'+id)
      await (await download).saveAs(path(file))
      return readFileSync(path(file))
    }
    const record=await save('save','moved.pr')
    const file=await save('saveOffline','saved.html')
    assert.ok(file.equals(Buffer.from(await offline(readFileSync(input),record,{compact:true}))))
    const local=await fresh(true)
    await local.goto(pathToFileURL(path('saved.html')).href)
    await ready(local)
    assert.ok(shot.equals(await pixels(local)))
    assert.equal(await local.inputValue('#sample'),'289')
    await local.close()
    await page.context().setOffline(false)
  }
  await page.close()
  if(process.env.FIREFOX)await withFirefox(async({send,capabilities,context})=>{
    async function readFrame(){
      const until=performance.now()+8000
      while(!document.querySelector('#saveOffline')){
        const message=document.querySelector('#error')?.textContent
        if(message||performance.now()>until)throw Error(message||document.body.innerText.slice(0,200))
        await new Promise(resolve=>setTimeout(resolve,30))
      }
      const c=document.querySelector('canvas')
      const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      let text=''
      for(let i=0;i<pixels.length;i+=8192)text+=String.fromCharCode(...pixels.subarray(i,i+8192))
      return btoa(text)
    }
    const seen=new Set()
    for(const {key,reader,painting} of pages.filter(p=>p.key!=='index')){
      requests.length=0
      await send('browsingContext.navigate',{context,url:url(key),wait:'complete'})
      const result=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+readFrame+')()'})
      assert.equal(result.type,'success',result.exceptionDetails?.text)
      const native=frame(key)
      assert.ok(native.equals(Buffer.from(result.result.value,'base64')))
      const expected=[key+'.html',painting.name]
      if(!seen.has(reader.name))expected.push(reader.name)
      seen.add(reader.name)
      assert.deepEqual(requests.map(r=>r.name).sort(),expected.sort())
    }
    console.log('Firefox',capabilities.browserVersion,'static reuse and native frames passed')
  })
  for(const [what,mode,error] of [['reader','bad',/checksum/],['painting','bad',/checksum/],
    ['painting','short',/Incomplete/],['painting','long',/exceeds/],['painting','drop',/.+/]]){
    const page=await fresh()
    fault={name:pages[0][what].name,mode}
    await page.goto(url('lfb'))
    await page.waitForSelector('#retry:visible')
    assert.match(await page.textContent('#message'),error)
    assert.equal(await page.locator('canvas').count(),0)
    fault=null
    await page.click('#retry')
    await ready(page)
    await page.close()
  }
  console.log('Static reuse, offline HTML, corruption and interrupted delivery passed')
}finally{
  await browser?.close()
  server?.close()
  rmSync(root,{recursive:true,force:true})
}
