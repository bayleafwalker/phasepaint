import {instrument,stages,stageTimes} from './upgrade-stages.mjs'
import {checkWorker} from './check-static-worker.mjs'
// Alternate cold, otherwise identical reader builds on loopback. One new
// Chromium process per sample so its prior high-water mark is independent.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {peakReader} from './peak-reader.mjs'
import {pattern} from './layer-fixture.mjs'
import {publishLayers} from './progressive.mjs'
import {buildStatic} from './static.mjs'

const repeats=Number(process.env.PP_REPEATS??5)
assert.ok(Number.isInteger(repeats)&&repeats>0&&repeats<=21&&repeats%2)
const root=mkdtempSync(join(tmpdir(),'pp-static-bench-')),path=file=>join(root,file)
const requests=[]
const server=createServer((req,res)=>{
  const name=req.url.slice(1)
  if(!/^[a-z0-9]+\.[a-z]+$/.test(name)){res.writeHead(404).end();return}
  requests.push(name)
  res.setHeader('Content-Type',name.endsWith('.html')?'text/html':'application/octet-stream')
  res.setHeader('Cache-Control','no-store')
  res.end(readFileSync(path('site/'+name)))
})
async function run({key,upgrade}){
  requests.length=0
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage()
    if(process.env.PP_STAGES==='1')await page.addInitScript(instrument,stages)
    const cdp=await browser.newBrowserCDPSession()
    await page.goto('http://127.0.0.1:'+server.address().port+'/'+key+'.html')
    await page.waitForSelector('#detail:enabled')
    const peak=await peakReader(page,cdp)
    let workers=0
    page.on('worker',()=>workers++)
    const opening=peak()
    const row=await page.evaluate(async()=>{
      const get=id=>document.getElementById(id)
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
      const context=CanvasRenderingContext2D.prototype,put=context.putImageData
      let previous=0,start=0,lastDraw=0,drawGap=0,callbackGap=0,updates=0
      context.putImageData=function(...args){
        const now=performance.now()
        if(start&&lastDraw){
          drawGap=Math.max(drawGap,now-lastDraw)
        }
        lastDraw=now
        updates++
        return put.apply(this,args)
      }
      get('play').click()
      for(let i=0;i<12;i++)await frame()
      performance.clearMarks()
      previous=start=performance.now()
      const before=updates
      get('detail').click()
      do{
        await frame()
        const now=performance.now()
        callbackGap=Math.max(callbackGap,now-previous)
        previous=now
        if(now-start>15000||get('detail')?.textContent==='Retry detail')throw Error(get('detailStatus').textContent)
      }while(get('detail'))
      get('play').click()
      context.putImageData=put
      const canvas=document.querySelector('canvas')
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
      const hash=await crypto.subtle.digest('SHA-256',pixels)
      const marks=performance.getEntriesByType('mark').filter(e=>e.name.startsWith('pp-')).map(e=>[e.name,e.startTime])
      return {marks,elapsed:previous-start,callbackGap,drawGap,updates:updates-before,hash:Array.from(new Uint8Array(hash))}
    })
    const final=peak()
    assert.ok(row.updates>0&&row.drawGap>0)
    assert.ok(requests.includes(upgrade.patch.name)&&!requests.includes(upgrade.full.name))
    assert.equal(workers,Number(key!=='page'))
    const download=page.waitForEvent('download')
    await page.click('#save')
    const view=await (await download).path()
    const rgba=execFileSync('sdk/native/out/mole',[path('edition/detail.pp'),'--request',view])
    assert.deepEqual(row.hash,Array.from(createHash('sha256').update(rgba).digest()))
    if(process.env.PP_STAGES==='1')Object.assign(row,stageTimes(row.marks))
    delete row.marks
    delete row.hash
    return {...row,openingKiB:opening,peakKiB:final,growthKiB:final-opening}
  }finally{await browser.close()}
}
try{
  writeFileSync(path('old'),pattern(1))
  writeFileSync(path('new'),pattern(2))
  const sizes=await publishLayers(path('old'),path('new'),path('edition'))
  assert.ok(sizes.usePatch)
  const entries=['page','worker','bounded'].map(key=>({key,worker:key==='bounded'?undefined:key==='worker',
    maxUpgradePixels:key==='bounded'?640*360:undefined,src:'edition/base.pp',
    detail:'edition/detail.pp',patch:'edition/detail.lfr'}))
  writeFileSync(path('list.json'),JSON.stringify(entries))
  const pages=await buildStatic(path('list.json'),path('site'))
  assert.ok(pages[2].upgrade.worker)
  assert.ok(pages[2].upgrade.linear[0]<pages[0].upgrade.linear[0])
  console.log({bounded:pages[2].upgrade.linear,repeats,base:sizes.opening,full:sizes.full,patch:sizes.patch,linear:pages[0].upgrade.linear})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  await checkWorker({url:'http://127.0.0.1:'+server.address().port+'/worker.html',upgrade:pages[1].upgrade,requests,path})
  const rows={page:[],worker:[],bounded:[]}
  for(let i=0;i<repeats;i++){
    for(const entry of pages)rows[entry.key].push(await run(entry))
    pages.push(pages.shift())
  }
  for(const [key,data] of Object.entries(rows)){
    console.log(key,JSON.stringify(Object.fromEntries(Object.keys(data[0]).map(field=>
      [field,+data.map(row=>row[field]).sort((a,b)=>a-b)[repeats>>1].toFixed(2)]))))
  }
}finally{
  server.closeAllConnections()
  server.close()
  rmSync(root,{recursive:true,force:true})
}
