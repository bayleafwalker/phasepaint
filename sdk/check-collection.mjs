// Start empty. Never display a painting until all network access is gone.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-collection-'))
const path=name=>join(root,name)
let browser
try{
  await build(root)
  fixtures(root)
  const names=['lfb','lfd','pn','qfp1','qfp2']
  const total=[...names.flatMap(n=>[n+'.pp',n+'-97.resume']),'life.wasm','pack.wasm']
    .reduce((n,name)=>n+statSync(path(name)).size,0)
  writeFileSync(path('index.html'),`<!doctype html><style>phase-paint{display:block;height:140px}</style>
    <phase-paint portable workers="auto" quality="auto"></phase-paint>`)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage()
  const traffic=[],errors=[]
  page.on('pageerror',err=>errors.push(String(err)))
  await page.route('**/*',route=>{
    const name=new URL(route.request().url()).pathname.slice(1)
    return name==='missing.pp'?route.fulfill({status:404,body:''}):route.fulfill({path:path(name)})
  })
  await page.goto('https://gallery.test/index.html')
  const info=await page.evaluate(async({names,total})=>{
    const {prepareCollection}=await import('./element.mjs')
    window.el=document.querySelector('phase-paint')
    window.entries=names.map(key=>({key,src:key+'.pp',view:key+'-97.resume'}))
    window.book=await prepareCollection(entries,{maxBytes:total})
    if(el.childElementCount)throw Error('Displayed during preparation')
    return {id:book.id,bytes:book.bytes,keys:book.keys}
  },{names,total})
  assert.equal(info.bytes,total)
  assert.deepEqual(info.keys,names)
  assert.match(info.id,/^[a-f0-9]{64}$/)
  await page.context().setOffline(true)
  page.on('request',req=>traffic.push(req.url()))
  for(const name of names){
    const rgba=await page.evaluate(async key=>{
      const sample=await el.selectFrom(book,key)
      if(sample!==287n)throw Error('Wrong initial sample')
      const c=el.querySelector('canvas')
      return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
    },name)
    const expected=execFileSync('sdk/native/out/mole',[path(name+'.pp'),'--request',path(name+'-97.resume')])
    assert.ok(expected.equals(Buffer.from(rgba)),name)
  }
  await page.evaluate(async()=>{
    window.second=el.cloneNode(false)
    document.body.append(second)
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
    await second.selectFrom(book,'lfb')
    if(second.inspectView().format!=='LFB1'||el.inspectView().format!=='QFP2')
      throw Error('Collection hosts interfered')
  })
  await assert.rejects(page.evaluate(()=>el.selectFrom(book,'missing')),/Unknown/)
  await page.evaluate(()=>book.close())
  await assert.rejects(page.evaluate(()=>el.selectFrom(book,'lfb')),/closed/)
  assert.equal(await page.evaluate(()=>el.seek(617)),617n)
  assert.deepEqual(traffic,[])
  assert.deepEqual(errors,[])
  await page.context().setOffline(false)
  const results=await page.evaluate(async({total,id})=>{
    const {prepareCollection}=await import('./element.mjs')
    const reject=async(entries,options)=>{
      try{(await prepareCollection(entries,options)).close()}catch(e){return e.message}
      throw Error('Unexpected successful preparation')
    }
    const a=entries[0]
    const abort=new AbortController()
    abort.abort()
    return [
      await reject(entries,{maxBytes:total-1}),
      await reject([a,a]),
      await reject([a,{key:'lost',src:'missing.pp'}]),
      await reject([{...a,view:entries[1].view}]),
      await reject(entries.slice().reverse(),{expectedId:id}),
      await reject(entries,{signal:abort.signal})
    ]
  },{total,id:info.id})
  assert.match(results[0],/budget exhausted|Oversized asset/)
  assert.match(results[1],/key/)
  assert.match(results[2],/404/)
  assert.match(results[3],/request|edition|media/i)
  assert.match(results[4],/identity/)
  assert.match(results[5],/abort/i)
  const roundTrip=await page.evaluate(async({total,id})=>{
    const {prepareCollection}=await import('./element.mjs')
    const bytes=async url=>new Uint8Array(await (await fetch(url)).arrayBuffer())
    const inputs=await Promise.all(entries.map(async e=>({key:e.key,src:await bytes(e.src),view:await bytes(e.view)})))
    const pending=prepareCollection(inputs,{expectedId:id,maxBytes:total})
    for(const entry of inputs){entry.src.fill(0);entry.view.fill(0)}
    const book=await pending
    const result={id:book.id,bytes:book.bytes,keys:book.keys}
    book.close()
    return result
  },{total,id:info.id})
  assert.deepEqual(roundTrip,info)
  assert.equal(await page.evaluate(()=>el.inspectView().request.sample),617n)
  await page.route('**/pack.wasm',route=>route.fulfill({status:404,body:''}))
  await assert.rejects(page.evaluate(async()=>{
    const {prepareCollection}=await import('./element.mjs')
    await prepareCollection(entries)
  }),/404/)
  assert.equal(await page.evaluate(()=>el.inspectView().request.sample),617n)
  console.log(info,results)
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
