// Serve real HTTP ranges, disconnect, then hand the saved view to fresh
// processes that have never seen the complete PN01 program.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {painting} from './panorama/painting.mjs'
import {openEdition} from './request.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-range-'))
const path=name=>join(root,name)
const traffic=[]
let browser,server
try{
  await build(root)
  const data=readFileSync(path('fjord.pi'))
  server=createServer((req,res)=>{
    const name=req.url.slice(1)
    if(!name)return res.end('<!doctype html><title>Offline range check</title>')
    if(name==='fjord.pi'){
      const match=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range??'')
      if(!match||+match[1]>+match[2]||+match[2]>=data.length)return res.writeHead(416).end()
      const [a,b]=match.slice(1).map(Number)
      traffic.push([a,b])
      return res.writeHead(206,{'Content-Range':'bytes '+a+'-'+b+'/'+data.length,
        'Content-Length':b-a+1,'Cache-Control':'no-store'}).end(data.subarray(a,b+1))
    }
    if(!/^(?:media\/|panorama\/)?[a-z-]+\.mjs$/.test(name))return res.writeHead(404).end()
    try{res.setHeader('Content-Type','text/javascript');res.end(readFileSync(path(name)))}
    catch{res.writeHead(404).end()}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port+'/')
  const q={viewport:{x:23920,y:18360,width:10240,height:5600},outputWidth:256,outputHeight:140}
  const stats=await page.evaluate(async({length,q})=>{
    const {openRegions,rangeSource}=await import('./panorama/regions.mjs')
    const source=rangeSource(length,range=>fetch('fjord.pi',{headers:{Range:range}}))
    window.book=await openRegions(source)
    window.region=await book.region(q)
    return {initial:book.initial,...region.stats}
  },{length:data.length,q})
  assert.equal(traffic.length,stats.reads+2)
  assert.equal(traffic.reduce((s,[x,y])=>s+y-x+1,0),stats.initial+stats.transferred)
  assert.ok(stats.initial+stats.transferred<data.length/3)
  await page.context().setOffline(true)
  server.close()
  const snapshots=await page.evaluate(async q=>{
    const {openEdition}=await import('./request.mjs')
    const cut=await book.region(q)
    if(cut.stats.reads)throw Error('Missing local pages')
    book.clear()
    const scene=await openEdition(cut.media),renderer=await scene.createRenderer()
    const result={media:Array.from(cut.media),frames:[]}
    for(const request of [q,{...q,phases:{boat:[1,2]}},{...q,sample:(1n<<64n)-1n,phases:{tide:[1,3]}}]){
      result.frames.push({record:Array.from(scene.save(request)),rgba:Array.from(renderer.draw(request))})
    }
    renderer.close();scene.close()
    return result
  },q)
  const full=await openEdition(painting()),oracle=await full.createRenderer()
  const media=Uint8Array.from(snapshots.media),cut=await openEdition(media)
  writeFileSync(path('water.pn'),media)
  const files=[path('water.pn'),path('water.pr')]
  for(const {record,rgba} of snapshots.frames){
    const view=Uint8Array.from(record)
    const expected=Buffer.from(oracle.draw(cut.restore(view)))
    assert.ok(expected.equals(Buffer.from(rgba)))
    writeFileSync(files[1],view)
    const native=[files[0],'--request',files[1]]
    const readers=[['sdk/native/out/mole',...native],['python3','-B','sdk/independent/request.py',...files]]
    if(process.env.PP_COLLECTION_LINUX)readers.push([process.env.PP_COLLECTION_LINUX,...native])
    if(process.env.PP_COLLECTION_ARM)readers.push(['qemu-aarch64',process.env.PP_COLLECTION_ARM,...native])
    for(const [cmd,...args] of readers)assert.ok(expected.equals(execFileSync(cmd,args)),cmd)
  }
  assert.notDeepEqual(snapshots.frames[0].rgba,snapshots.frames[1].rgba)
  cut.close();oracle.close();full.close()
  console.log('Offline reflection, clock holds and maximum sample matched',stats,'PI01',data.length,'PP01',readFileSync(path('fjord.pp')).length)
}finally{
  server?.close()
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
