import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {deflateSync,inflateSync} from 'node:zlib'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {withFirefox} from '../assurance/firefox.mjs'
import {basicMole} from './edition.mjs'
import {packMedia} from './media/index.mjs'
import {publishLayers} from './progressive.mjs'
import {offline} from './offline.mjs'
import {buildStatic} from './static.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-upgrade-')),path=name=>join(root,name)
const site=path('site'),list=path('list.json'),native='sdk/native/out/mole'
const base=path('editions/base.pp'),full=path('editions/detail.pp')
const entries=['patch','direct'].map(key=>({key,src:'editions/base.pp',view:'start.pr',
  detail:'editions/detail.pp',patch:key==='patch'?'editions/detail.lfr':undefined}))
const requests=[],errors=[]
let browser,server,mode,release
try{
  const mole=readFileSync('experiments/living/lifeblood/programs/north-mole.qfp.gz')
  const metadata={clocks:['turn','swell']}
  writeFileSync(path('start.pp'),await packMedia(basicMole(mole),metadata))
  writeFileSync(path('last.pp'),await packMedia(mole,metadata))
  const result=await publishLayers(path('start.pp'),path('last.pp'),path('editions'))
  assert.ok(result.usePatch)
  const start=execFileSync(native,[base,'--save','--view','4','3','70','40','105','60',
    '--sample','287','--hold','swell','3','7'])
  writeFileSync(path('start.pr'),start)
  writeFileSync(path('wrong.pp'),await packMedia(mole,{clocks:['swell','turn']}))
  for(const [change,reason] of [[{detail:'wrong.pp'},/Incompatible/],[{detail:'last.pp'},/reproduce/],
    [{detail:null},/requires/],[{patch:'start.pr'},/invalid|incorrect|decompress|header/i]]){
    writeFileSync(list,JSON.stringify([{...entries[0],...change}]))
    await assert.rejects(buildStatic(list,site),reason)
  }
  const raw=inflateSync(readFileSync(path(entries[0].patch)))
  writeFileSync(path('large.lfr'),deflateSync(raw,{level:0}))
  const capped={...entries[1],key:'capped',maxUpgradePixels:105*60}
  writeFileSync(list,JSON.stringify([capped]))
  const [probe]=await buildStatic(list,path('probe'))
  const cap=probe.upgrade.linear.reduce((a,b)=>a+b)
  for(const [change,reason] of [[{maxUpgradeLinearBytes:cap-1},/linear bytes/],
    [{maxUpgradePixels:105*60-1},/pixel budget/],[{maxUpgradePixels:0},/pixel budget/],
    [{maxUpgradeLinearBytes:1.5},/linear budget/]]){
    writeFileSync(list,JSON.stringify([{...capped,...change}]))
    await assert.rejects(buildStatic(list,site),reason)
  }
  writeFileSync(list,JSON.stringify([...entries,{...entries[0],key:'large',patch:'large.lfr',view:null},{...capped,maxUpgradeLinearBytes:cap}]))
  const [patched,direct,large]=await buildStatic(list,site)
  assert.deepEqual(large.upgrade,direct.upgrade)
  const {patch,decoder,full:detail}=patched.upgrade
  assert.ok(patch&&decoder)
  assert.equal(direct.reader.name,patched.reader.name)
  assert.equal(direct.upgrade.full.name,detail.name)
  server=createServer((req,res)=>{
    const name=req.url.slice(1)
    if(!/^[a-z0-9]+\.[a-z]+$/.test(name)){res.writeHead(404).end();return}
    const data=readFileSync(join(site,name))
    requests.push(name)
    res.setHeader('Content-Type',name.endsWith('.html')?'text/html':'application/octet-stream')
    res.setHeader('Cache-Control','no-store')
    if((mode==='drop'||mode==='both')&&name===detail.name){
      res.setHeader('Content-Length',data.length)
      res.write(data.subarray(0,40))
      return setTimeout(()=>res.destroy(),40)
    }
    if(mode==='delay'&&name===detail.name){release=()=>res.end(data);return}
    if((mode==='corrupt'||mode==='both')&&name===patch.name)data[0]^=1
    res.end(data)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url=key=>'http://127.0.0.1:'+server.address().port+'/'+key+'.html'
  browser=await chromium.launch({executablePath:process.env.CHROME})
  async function fresh(key){
    const page=await browser.newPage({offline:!key})
    if(key==='capped')await page.addInitScript(()=>{
      const instantiate=WebAssembly.instantiate
      window.arenas=[]
      WebAssembly.instantiate=async(...args)=>{
        const result=await instantiate(...args)
        arenas.push(result.instance.exports.memory)
        return result
      }
    })
    page.on('pageerror',err=>errors.push(String(err)))
    page.setDefaultTimeout(7500)
    if(key){
      requests.length=0
      await page.goto(url(key))
      await page.waitForSelector('#detail:enabled')
      assert.equal(requests.length,3)
      assert.ok(!requests.includes(detail.name)&&!requests.includes(patch.name))
    }
    return page
  }
  async function pixels(page){
    return Buffer.from(await page.evaluate(()=>{
      const c=document.querySelector('canvas')
      return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
    }))
  }
  async function save(page,id){
    const download=page.waitForEvent('download')
    await page.click('#'+id)
    return readFileSync(await (await download).path())
  }
  async function verify(page,edition){
    const src=await save(page,'recover'),view=await save(page,'save')
    assert.ok(src.equals(readFileSync(edition)))
    writeFileSync(path('saved.pr'),view)
    const args=[edition,'--request',path('saved.pr')]
    const expected=execFileSync(native,args,{stdio:['ignore','pipe','pipe']})
    assert.ok(expected.equals(await pixels(page)))
    if(process.env.PP_ARM_READER)assert.ok(expected.equals(execFileSync('qemu-aarch64',
      [process.env.PP_ARM_READER,...args],{stdio:['ignore','pipe','pipe']})))
    await page.context().setOffline(true)
    const html=await save(page,'saveOffline')
    assert.ok(html.equals(Buffer.from(await offline(src,view,{compact:true}))))
    writeFileSync(path('saved.html'),html)
    const saved=await fresh()
    await saved.goto(pathToFileURL(path('saved.html')).href)
    await saved.waitForSelector('#controls:enabled')
    assert.ok(expected.equals(await pixels(saved)))
    assert.equal(await saved.locator('#detail').count(),0)
    await saved.close()
    await page.context().setOffline(false)
    return view
  }
  const done=page=>page.waitForFunction(()=>document.querySelector('#detailStatus')?.textContent==='Detail active')
  const retry=page=>page.waitForFunction(()=>document.querySelector('#detail')?.textContent==='Retry detail')
  const limited=await fresh('capped')
  await limited.click('#detail')
  await done(limited)
  const arenas=await limited.evaluate(bounds=>arenas.map((m,i)=>{
    const remaining=(bounds[i]-m.buffer.byteLength)/65536
    try{m.grow(remaining+1);return false}catch(error){return remaining>=0&&error instanceof RangeError}
  }),probe.upgrade.linear)
  assert.deepEqual(arenas,[true,true])
  await verify(limited,full)
  await limited.close()
  // Pause the final candidate read after the network finishes. The base
  // clock must still advance until the replacement passes validation.
  const playing=await fresh('direct')
  await playing.evaluate(size=>{
    const read=Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer=async function(){
      if(this.size===size){
        Blob.prototype.arrayBuffer=read
        await new Promise(resolve=>{window.finishRead=resolve})
      }
      return read.call(this)
    }
  },detail.size)
  await playing.click('#play')
  await playing.click('#detail')
  await playing.waitForFunction(()=>!!window.finishRead)
  const prior=await playing.inputValue('#sample')
  await playing.waitForFunction(prior=>document.querySelector('#sample').value!==prior,prior)
  await playing.evaluate(()=>window.finishRead())
  await done(playing)
  await playing.click('#play')
  const later=await verify(playing,full)
  assert.ok(later.readBigUInt64LE(12)>BigInt(prior))
  await playing.close()
  const page=await fresh('direct')
  mode='drop'
  await page.click('#detail')
  await retry(page)
  assert.ok((await verify(page,base)).equals(start))
  mode='delay'
  async function delay(){
    const wait=page.waitForRequest(r=>r.url().endsWith(detail.name))
    await page.click('#detail')
    await wait
    for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,10))
    assert.ok(release)
  }
  await delay()
  await page.click('#detail')
  await retry(page)
  release();release=null
  assert.ok((await save(page,'save')).equals(start))
  await delay()
  await page.click('#step')
  await page.click('#closer')
  const changed=await save(page,'save')
  assert.ok(!changed.equals(start))
  writeFileSync(path('changed.pr'),changed)
  const migrated=execFileSync(native,[full,'--fit','--from-base',base,path('changed.pr')])
  release();release=null
  await done(page)
  assert.ok((await verify(page,full)).equals(migrated))
  await page.close()
  mode='both'
  const bounded=await fresh('patch')
  await bounded.click('#detail')
  await retry(bounded)
  assert.ok(requests.includes(patch.name)&&requests.includes(detail.name))
  assert.ok((await verify(bounded,base)).equals(start))
  mode='ok'
  await bounded.check('#detailBudget')
  await bounded.click('#detail')
  await retry(bounded)
  assert.match(await bounded.textContent('#error'),/budget/)
  assert.ok((await verify(bounded,base)).equals(start))
  const count=requests.length
  await bounded.uncheck('#detailBudget')
  await bounded.click('#detail')
  await done(bounded)
  assert.equal(requests.length,count)
  await verify(bounded,full)
  await bounded.close()
  mode='delay'
  const suspended=await fresh('direct')
  const waiting=suspended.waitForRequest(r=>r.url().endsWith(detail.name))
  await suspended.click('#detail')
  await waiting
  await suspended.click('#release')
  assert.ok(await suspended.isDisabled('#play'))
  assert.ok(release)
  release();release=null
  await suspended.waitForFunction(()=>document.querySelector('#detail').textContent==='Apply detail')
  await suspended.click('#release')
  await suspended.waitForSelector('#controls:enabled')
  assert.ok((await save(suspended,'save')).equals(start))
  await suspended.click('#detail')
  await done(suspended)
  await verify(suspended,full)
  await suspended.close()
  for(mode of ['ok','corrupt']){
    const p=await fresh('patch')
    await p.evaluate(size=>{
      const read=Blob.prototype.arrayBuffer
      window.detailReads=0
      Blob.prototype.arrayBuffer=function(){
        if(this.size===size)window.detailReads++
        return read.call(this)
      }
    },detail.size)
    await p.click('#play')
    await p.click('#detail')
    await done(p)
    assert.equal(await p.textContent('#play'),'Pause')
    await p.click('#play')
    assert.ok(requests.includes(patch.name)&&requests.includes(decoder.name))
    assert.equal(requests.includes(detail.name),mode==='corrupt')
    assert.equal(await p.evaluate(()=>window.detailReads),mode==='corrupt'?1:0)
    await verify(p,full)
    await p.close()
  }
  assert.deepEqual(errors,[])
  mode='ok'
  if(process.env.FIREFOX)await withFirefox(async({send,context,capabilities})=>{
    requests.length=0
    await send('browsingContext.navigate',{context,url:url('patch'),wait:'complete'})
    async function run(){
      const get=id=>document.getElementById(id)
      const until=performance.now()+7000
      async function wait(f){
        while(!f()){
          if(performance.now()>until)throw Error(get('detailStatus')?.textContent||'Timeout')
          await new Promise(resolve=>setTimeout(resolve,30))
        }
      }
      await wait(()=>get('detail'))
      get('detail').click()
      await wait(()=>get('detailStatus').textContent==='Detail active')
      const c=document.querySelector('canvas')
      return btoa(String.fromCharCode(...c.getContext('2d').getImageData(0,0,c.width,c.height).data))
    }
    const answer=await send('script.evaluate',{target:{context},awaitPromise:true,expression:'('+run+')()'})
    assert.equal(answer.type,'success',answer.exceptionDetails?.text)
    assert.ok(requests.includes(patch.name)&&!requests.includes(detail.name))
    const record=execFileSync(native,[full,'--fit','--from-base',base,path('start.pr')])
    writeFileSync(path('firefox.pr'),record)
    const expected=execFileSync(native,[full,'--request',path('firefox.pr')],{stdio:['ignore','pipe','pipe']})
    assert.ok(expected.equals(Buffer.from(answer.result.value,'base64')))
    console.log('Firefox',capabilities.browserVersion,'verified revision')
  })
  console.log('Static upgrade passed',{base:patched.painting.size,full:detail.size,patch:patch.size,decoder:decoder.size,
    directPage:direct.html,patchPage:patched.html,reader:patched.reader.size})
}finally{
  release?.()
  await browser?.close()
  server?.close()
  rmSync(root,{recursive:true,force:true})
}
