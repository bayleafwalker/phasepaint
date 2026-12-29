import {chromium} from 'playwright'
import {readFileSync as file,readdirSync as files} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const root=process.argv[2],plan=JSON.parse(file(join(root,'plan.json')))
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']})
try{
  const page=await browser.newPage()
  const origin='https://pages.test',assets=new Map()
  for(const name of ['pages.mjs','delivery.mjs','revision.mjs'])
    assets.set('/blood-native/transport/'+name,file(new URL(name,import.meta.url)))
  for(const name of ['program.mjs','life.wasm'])
    assets.set('/experiments/living/lifeblood/'+name,file(new URL('../../experiments/living/lifeblood/'+name,import.meta.url)))
  let deliberatelyBad=false
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname==='/')return route.fulfill({body:'<!doctype html>',contentType:'text/html'})
    let body=assets.get(url.pathname)
    if(!body)return route.abort()
    if(deliberatelyBad && url.pathname.endsWith('/1.gz')){
      body=Buffer.from(body)
      body[body.length-1]^=1
    }
    return route.fulfill({body,contentType:url.pathname.endsWith('.mjs')?'text/javascript':'application/octet-stream'})
  })
  await page.exposeFunction('damage',flag=>{deliberatelyBad=flag})
  const results={}
  for(const item of plan){
    const folder=join(root,item.name)
    for(const name of files(folder))assets.set('/'+name,file(join(folder,name)))
    if(item.pins.index)assets.set('/invalid/0.gz',assets.get('/bad-index'))
    if(item.pins.index)assets.set('/invalid/index.json',assets.get('/index.json'))
    await page.goto(origin)
    const result=await page.evaluate(async data=>{
      const {openPages}=await import('/blood-native/transport/pages.mjs')
      const {hash,loadEdition}=await import('/blood-native/transport/delivery.mjs')
      const wasm=await (await fetch('/experiments/living/lifeblood/life.wasm')).arrayBuffer()
      const open=(pin=data.pin,path='/pages.json')=>openPages(wasm,path,pin)
      const check=(ok,msg)=>{if(!ok)throw Error(data.name+': '+msg)}
      const rejects=async(fn,match)=>{
        try{await fn()}catch(err){
          if(err.message.includes(match))return
          throw err
        }
        throw Error('Expected failure '+match)
      }
      const reader=await open()
      const first=await reader.prepare({ticks:data.start})
      const startBytes=reader.bytes
      const exact=async(view,t)=>check(await hash(view.draw(t))===data.frames[t],'Wrong tick '+t)
      for(const tick of data.start)await exact(first,tick)
      check(first.complete===false,'Control should have unloaded poses')
      await rejects(()=>first.copyTransport(),'Incomplete')
      await rejects(()=>first.cacheComplete(),'Incomplete')
      await rejects(()=>first.draw(-1),'range')
      await rejects(()=>first.draw(2**53),'integer')
      await rejects(()=>first.drawPhases(data.phases),'Pose not loaded')
      const abort=new AbortController()
      abort.abort()
      await rejects(()=>reader.prepare({complete:true,signal:abort.signal}),'abort')
      if(data.river){
        check(first.groups.length===1,'First second needs extra groups')
        await rejects(()=>first.draw(12),'Pose not loaded')
      }
      const next=await reader.prepare({ticks:[12]})
      await exact(next,12)
      const followingBytes=reader.bytes-startBytes
      const supplied=await reader.prepare({phases:[data.phases]})
      check(await hash(supplied.drawPhases(data.phases))===data.supplied,'Wrong supplied phase')
      for(const t of data.jumps)await exact(await reader.prepare({ticks:[t]}),t)
      const all=await reader.prepare({complete:true})
      check(all.complete && await hash(all.copyTransport())===data.rawHash,'Wrong complete transport')
      check(reader.bytes===data.allBytes && reader.receipts.length===data.groups+1,'Duplicate or missing bytes')
      await all.cacheComplete()
      const installed=await loadEdition(wasm,'/edition.json',data.edition)
      check(installed.mode==='cache' && installed.requests.length===1,'Cache promotion failed')
      await exact(installed.program,70)
      await exact(first,0)
      await exact(all,0)
      await exact(await reader.prepare({ticks:[70]}),70)
      check(reader.bytes===data.allBytes,'Unnecessary request')
      if(data.pins.index){
        await rejects(()=>open('0'.repeat(64)),'Invalid download')
        await rejects(()=>open(data.pins.oversize,'/oversize.json'),'Invalid pages manifest')
        await rejects(()=>open(data.pins.index,'/invalid/index.json'),'Invalid pose index')
        const wrong=await open(data.pins.wrong,'/wrong.json')
        await rejects(()=>wrong.prepare({complete:true}),'Program digest mismatch')
        const racing=await open()
        const superseded=racing.prepare({complete:true})
        const winner=racing.prepare({ticks:[0]})
        await rejects(()=>superseded,'abort')
        await exact(await winner,0)
        const damaged=await open()
        const previous=await damaged.prepare({ticks:[0]})
        await window.damage(true)
        await rejects(()=>damaged.prepare({complete:true}),'Invalid download')
        await window.damage(false)
        await exact(previous,0)
        await exact(await damaged.prepare({complete:true}),70)
      }
      return {fullBytes:data.fullBytes,rawBytes:data.rawBytes,rawHash:data.rawHash,
        firstProgramBytes:first.programBytes,groups:data.groups,firstGroups:first.groups,
        startBytes,followingBytes,allBytes:reader.bytes,manifestBytes:data.manifestBytes}
    },item)
    assert.equal(result.allBytes,item.allBytes)
    results[item.name]=result
  }
  console.log(JSON.stringify({version:browser.version(),results},null,2))
}finally{await browser.close()}
