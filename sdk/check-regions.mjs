// Serve real HTTP ranges, disconnect, then hand the saved view to fresh
// processes that have never seen the complete PN01 program.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {build} from './build.mjs'
import {crc} from './media/index.mjs'
import {openRegions} from './panorama/regions.mjs'
import {painting} from './panorama/painting.mjs'
import {openEdition} from './request.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-range-'))
const path=name=>join(root,name)
const traffic=[]
let browser,server
try{
  await build(root)
  const data=readFileSync(path('fjord.pi'))
  const whole=[]
  server=createServer((req,res)=>{
    const name=req.url.slice(1)
    if(!name)return res.end('<!doctype html><title>Offline range check</title>')
    if(/^fjord-pages\/(?:index|[0-9]+)\.bin$/.test(name)){
      assert.equal(req.headers.range,undefined)
      const part=readFileSync(path(name))
      whole.push(part.length)
      return res.writeHead(200,{'Cache-Control':'no-store'}).end(part)
    }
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
  const direct=await page.evaluate(async q=>{
    const {openStaticRegions}=await import('./panorama/regions.mjs')
    window.staticBook=await openStaticRegions(name=>fetch('./fjord-pages/'+name))
    const {media,record,stats}=await staticBook.region(q)
    if(!media.every((v,i)=>v===region.media[i])||media.length!==region.media.length||
       !record.every((v,i)=>v===region.record[i])||record.length!==region.record.length)throw Error('Whole-file mismatch')
    return stats
  },q)
  assert.equal(whole.length,stats.pages+1)
  assert.equal(whole.reduce((s,n)=>s+n,0),stats.initial+stats.transferred+4)
  assert.equal(direct.reads,stats.pages)
  await page.context().setOffline(true)
  server.close()
  const snapshots=await page.evaluate(async q=>{
    const {openEdition}=await import('./request.mjs')
    if((await staticBook.region(q)).stats.reads)throw Error('Missing local static pages')
    const cut=await book.region(q)
    if(cut.stats.reads)throw Error('Missing local pages')
    const scene=await openEdition(cut.media),renderer=await scene.createRenderer()
    const portable=await book.region(q,{},{portable:true})
    const scoped=await openEdition(portable.media),draw=await scoped.createRenderer()
    const result={media:Array.from(cut.media),frames:[],package:Array.from(portable.media),scoped:[]}
    for(const request of [scoped.restore(portable.record),{...q,viewport:{x:24000,y:19000,width:9000,height:4500},
      outputWidth:123,outputHeight:61,sample:(1n<<64n)-1n,phases:{boat:[1,2]}}]){
      result.scoped.push({record:Array.from(scoped.save(request)),rgba:Array.from(draw.draw(request))})
    }
    draw.close();scoped.close();book.clear()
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
  const clients=[['sdk/native/out/mole'],['python3','-B','sdk/independent/regions.py']]
  if(process.env.PP_COLLECTION_LINUX)clients.push([process.env.PP_COLLECTION_LINUX])
  if(process.env.PP_COLLECTION_ARM)clients.push(['qemu-aarch64',process.env.PP_COLLECTION_ARM])
  const coords=['23920','18360','10240','5600']
  const total=stats.initial+stats.transferred
  const pi=path('fjord.pi')
  const book=await openRegions({length:data.length,read:(i,n)=>data.subarray(i,i+n)})
  const west={...q.viewport,width:5119},east={...q.viewport,x:29040,width:5120}
  const top={...q.viewport,height:2001},bottom={...q.viewport,y:20361,height:3599}
  const shared=await book.archive([west,east,top,bottom])
  const sparse=path('shared.ps'),short=path('gap.ps'),bad=path('bad.ps')
  writeFileSync(sparse,shared)
  writeFileSync(short,await book.archive([west,east,{...top,height:2000},bottom]))
  const invalid=Buffer.from(shared)
  invalid.writeUInt32LE(0xffffffff,16)
  invalid.writeUInt32LE(crc(invalid.subarray(16,80)),12)
  writeFileSync(bad,invalid)
  assert.equal(shared.length,total+80)
  const corrupt=Buffer.from(data)
  const gap=traffic.findIndex(([start],i)=>i&&start!==traffic[i-1][1]+1)
  assert.ok(gap>=2)
  corrupt[traffic[gap-1][1]+1]^=1
  writeFileSync(path('outside.pi'),corrupt)
  corrupt[traffic[2][0]]^=1
  writeFileSync(path('inside.pi'),corrupt)
  for(const [cmd,...args] of clients){
    const read=(file,...extra)=>spawnSync(cmd,[...args,'--region',file,...coords,...extra])
    for(const file of [pi,path('outside.pi')]){
      const result=read(file,'--max-read',String(total))
      assert.equal(result.status,0)
      assert.ok(result.stdout.equals(media))
    }
    const across=read(sparse,'--max-read',String(shared.length))
    assert.equal(across.status,0,cmd)
    assert.ok(across.stdout.equals(media))
    for(const fail of [read(path('inside.pi')),read(pi,'--max-read',String(total-1)),read(short),read(bad),
        read(sparse,'--max-read',String(shared.length-1)),read(sparse,'--max-read','79')]){
      assert.equal(fail.status,3)
      assert.equal(fail.stdout.length,0)
    }
    assert.ok(execFileSync(cmd,[...args,'--region',pi,'0','0','68800','28800']).equals(painting()))
  }
  // Rebuild valid checksums after malformed directory or page edits.
  // This reaches the schema checks instead of stopping at the first CRC.
  const tiny=['tiny',32,20,12,[['wave',7]],[[255,255,0,0,255,-1,0]],[],[10,0,2,1],[]]
  function raw(change){
    const group=[6,0,1,[0,0,4,0]],rows=[[0,0,[0,0,1,1,3,3]]],box=[6,1,1,7,3]
    change(group,rows,box)
    const page=Buffer.from(JSON.stringify(rows))
    const directory=Buffer.from(JSON.stringify([tiny,[group],[[...box,page.length,page.length,crc(page)]]]))
    const head=Buffer.alloc(16)
    head.write('PI01')
    head.writeUInt32LE(directory.length,4)
    head.writeUInt32LE(directory.length,8)
    head.writeUInt32LE(crc(directory),12)
    return Buffer.concat([head,directory,page])
  }
  const tinyFile=path('tiny.pi'),tinyArgs=['--region',tinyFile,'0','0','32','20']
  const load=async bytes=>{
    const reader=await openRegions({length:bytes.length,read:(i,n)=>bytes.subarray(i,i+n)})
    return (await reader.region({viewport:{x:0,y:0,width:32,height:20}})).media
  }
  const good=raw(()=>{})
  writeFileSync(tinyFile,good)
  for(const [cmd,...args] of clients)assert.ok(execFileSync(cmd,[...args,...tinyArgs]).equals(await load(good)))
  for(const mutate of [
    g=>g[1]=5,g=>g[3].pop(),g=>g[3]=Array(130).fill(0),
    (_,rows)=>rows.push(rows[0]),(_,rows)=>rows[0][0]=1,(_,rows)=>rows[0][2][0]=9,
    (_,rows)=>rows[0][2][1]=3,(_,rows)=>rows[0][1]=20000,(_,rows,box)=>box[3]++,
    (_,rows,box)=>box[0]=8,(_,rows,box)=>box[1]=-8000001
  ]){
    const invalid=raw(mutate)
    writeFileSync(tinyFile,invalid)
    await assert.rejects(load(invalid))
    for(const [cmd,...args] of clients){
      const failure=spawnSync(cmd,[...args,...tinyArgs])
      assert.equal(failure.status,3)
      assert.equal(failure.stdout.length,0)
    }
  }
  for(const {record,rgba} of snapshots.frames){
    const view=Uint8Array.from(record)
    const expected=Buffer.from(oracle.draw(cut.restore(view)))
    assert.ok(expected.equals(Buffer.from(rgba)))
    writeFileSync(files[1],view)
    const native=[files[0],'--request',files[1]]
    const readers=[['sdk/native/out/mole',...native],['python3','-B','sdk/independent/request.py',...files]]
    if(process.env.PP_COLLECTION_LINUX)readers.push([process.env.PP_COLLECTION_LINUX,...native])
    if(process.env.PP_COLLECTION_ARM)readers.push(['qemu-aarch64',process.env.PP_COLLECTION_ARM,...native])
    for(const [cmd,...args] of clients){
      const pixels=execFileSync(cmd,[...args,'--region',pi,...coords,'--request',files[1]])
      assert.ok(expected.equals(execFileSync(cmd,[...args,'--region',sparse,...coords,'--request',files[1]])),cmd)
      assert.ok(expected.equals(pixels),cmd)
    }
    for(const [cmd,...args] of readers)assert.ok(expected.equals(execFileSync(cmd,args)),cmd)
  }
  assert.notDeepEqual(snapshots.frames[0].rgba,snapshots.frames[1].rgba)
  const wire=Buffer.from(snapshots.package),scoped=await openEdition(wire)
  const bundle=path('view.pp'),requestFile=path('view.pr')
  const readers=clients.map(([cmd,...args])=>cmd==='python3'?
    [cmd,'-B','sdk/independent/request.py',bundle,requestFile]:[cmd,...args,bundle,'--request',requestFile])
  const body=wire.subarray(wire.readUInt32LE(36))
  for(const [cmd,...args] of clients){
    const encoded=execFileSync(cmd,[...args,'--region',pi,...coords,'--covered'])
    assert.ok(encoded.equals(body),cmd)
  }
  writeFileSync(bundle,wire)
  for(const frame of snapshots.scoped){
    const record=Buffer.from(frame.record),view=scoped.restore(record)
    const expected=Buffer.from(oracle.draw(view))
    assert.ok(expected.equals(Buffer.from(frame.rgba)))
    writeFileSync(requestFile,record)
    for(const [cmd,...args] of readers)assert.ok(expected.equals(execFileSync(cmd,args)),cmd)
  }
  function rejected(status){
    for(const [cmd,...args] of readers){
      const result=spawnSync(cmd,args)
      assert.equal(result.status,status,cmd+' '+result.stderr)
      assert.equal(result.stdout.length,0)
    }
  }
  const exact=Buffer.from(snapshots.scoped[0].record)
  for(const [at,value] of [[20,23919],[24,18359],[28,10241],[32,5601]]){
    const invalid=Buffer.from(exact)
    invalid.writeUInt32LE(value,at)
    invalid.writeUInt32LE(crc(invalid.subarray(0,-4)),invalid.length-4)
    assert.throws(()=>scoped.restore(invalid))
    writeFileSync(requestFile,invalid)
    rejected(2)
  }
  writeFileSync(requestFile,exact)
  for(const [at,value] of [[4,0xffffffff],[8,28800],[12,0],[16,0],[20,0]]){
    const invalid=Buffer.from(wire),body=invalid.subarray(invalid.readUInt32LE(36))
    body.writeUInt32LE(value,at)
    invalid.writeUInt32LE(crc(body),44)
    await assert.rejects(openEdition(invalid))
    writeFileSync(bundle,invalid)
    rejected(3)
  }
  console.log('Portable coverage',wire.length,'bytes, held subview and four invalid edges verified')
  scoped.close()
  cut.close();oracle.close();full.close()
  console.log(whole.length,'whole-file reads and',clients.length,'offline readers')
  console.log('Offline reflection, clock holds and maximum sample matched',stats,'PI01',data.length,'PP01',readFileSync(path('fjord.pp')).length)
}finally{
  server?.close()
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
