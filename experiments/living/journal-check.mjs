import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const context=await browser.newContext()
  await context.route('https://paint.test/**',r=>['journal.mjs','records.mjs'].includes(r.request().url().split('/').at(-1))
    ?r.fulfill({body:readFileSync(new URL(r.request().url().split('/').at(-1),import.meta.url)),contentType:'text/javascript'})
    :r.fulfill({body:'<!doctype html>',contentType:'text/html'}))
  const tabs=await Promise.all([0,1].map(async()=>{
    const page=await context.newPage()
    await page.goto('https://paint.test/')
    await page.evaluate(async()=>{
      window.api=await import('./journal.mjs')
      window.events=api.sharedJournal('bay')
    })
    return page
  }))
  const [a,b]=tabs
  const send=(page,id,tick)=>page.evaluate(([id,tick])=>events.deliver([{id,tick}]),[id,tick])
  const read=()=>a.evaluate(async()=>{const j=api.sharedJournal('bay');await j.ready;return j.snapshot.deliveries})
  for(let i=0;i<32;i++){
    const adds=await Promise.all([send(a,'lamp',i),send(b,'bird',i)])
    assert.equal(adds.flat().length,2)
    assert.equal((await read()).length,2*i+2)
  }
  assert.equal((await Promise.all(tabs.map(p=>send(p,'wind',32)))).flat().length,1)
  await a.evaluate(()=>events.reset())
  await send(b,'bell',1)
  assert.deepEqual(await read(),[{id:'bell',tick:1}])
  await a.evaluate(async()=>{
    const denied=api.sharedJournal('bay')
    await denied.ready
    Object.defineProperty(window,'indexedDB',{get(){throw Error('blocked')}})
    await denied.deliver([{id:'rain',tick:2}])
    if(denied.persistent||denied.count!==2)throw Error('transaction denial lost session')
  })
  await b.evaluate(async()=>{
    const j=api.sharedJournal('bay')
    await j.ready
    if(j.count!==1)throw Error('session leaked')
    api.openJournal('old').deliver([{id:'lamp',tick:11}])
    const old=api.sharedJournal('old')
    await old.ready
    if(old.count!==1)throw Error('migration')
    await old.reset()
    const again=api.sharedJournal('old')
    await again.ready
    if(again.count)throw Error('v1 resurrected')
  })
  console.log('32 paired writes, duplicate, remote reset, migration, transaction denial passed')
}finally{await browser.close()}
