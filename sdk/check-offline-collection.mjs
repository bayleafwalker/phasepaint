import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import {fixtures} from './portable-check.mjs'
import {offline} from './offline.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-book-'))
const path=name=>join(root,name)
const names=['lfb','lfd','pn','qfp1','qfp2']
const entries=names.map(key=>({key:key+' 🪶\n\0',src:key+'.pp',view:key+'-97.resume'}))
const errors=[]
async function fresh(file,visit){
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage({offline:true,viewport:{width:390,height:844},reducedMotion:'reduce'})
    page.setDefaultTimeout(5000)
    page.on('pageerror',err=>errors.push(String(err)))
    page.on('request',req=>{if(!req.url().startsWith('data:')&&req.url()!==pathToFileURL(path(file)).href)errors.push(req.url())})
    await page.goto(pathToFileURL(path(file)).href)
    await page.waitForSelector('#collection:enabled')
    const select=async i=>{
      await page.selectOption('#collection',String(i))
      await page.waitForSelector('#collection:enabled')
    }
    const match=async i=>{
      const key=names[i]
      const expected=execFileSync('sdk/native/out/mole',[path(key+'.pp'),'--request',path(key+'-97.resume')])
      const actual=await page.evaluate(()=>{
        const c=document.querySelector('canvas')
        return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
      })
      assert.ok(expected.equals(Buffer.from(actual)),key)
    }
    await visit(page,select,match)
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
try{
  fixtures(root)
  writeFileSync(path('list.json'),JSON.stringify(entries))
  execFileSync(process.execPath,['sdk/offline.mjs','--collection',path('list.json'),path('book.html'),path('data')])
  const html=readFileSync(path('book.html'),'utf8')
  await fresh('book.html',async(page,select,match)=>{
    await match(0)
    await page.click('#step')
    for(let i=1;i<names.length;i++){await select(i);await match(i)}
    await select(0)
    assert.equal(await page.inputValue('#sample'),'288')
    const got=page.waitForEvent('download')
    await page.click('#positions')
    await (await got).saveAs(path('positions.json'))
  })
  const saved=JSON.parse(readFileSync(path('positions.json')))
  assert.equal(saved.views.length,5)
  assert.equal(saved.current,0)
  writeFileSync(path('wrong.json'),JSON.stringify({...saved,id:'wrong'}))
  writeFileSync(path('invalid.json'),JSON.stringify({...saved,views:[...saved.views,saved.views[0]]}))
  function run(native, file, ...options){
    const args=['-B','sdk/independent/collection.py',path(file.startsWith('overview/')?'overview':'data'),path(file),...options]
    if(native)args.push('--native','sdk/native/out/mole')
    return spawnSync('python3',args)
  }
  function success(result){
    assert.equal(result.status,0,result.stderr.toString())
    return result.stdout
  }
  function reject(result,pattern){
    assert.equal(result.status,2)
    assert.equal(result.stdout.length,0)
    assert.match(result.stderr.toString(),pattern)
  }
  const edited=execFileSync('sdk/native/out/mole',[path('pn.pp'),'--save','--from',path('pn-97.resume'),'--sample','4097'])
  writeFileSync(path('edit.pr'),edited)
  const clients=[['sdk/native/out/mole']]
  if(process.env.PP_COLLECTION_LINUX)clients.push([process.env.PP_COLLECTION_LINUX])
  if(process.env.PP_COLLECTION_ARM)clients.push(['qemu-aarch64',process.env.PP_COLLECTION_ARM])
  for(const [cmd,...args] of clients){
    const read=(file,...options)=>spawnSync(cmd,[...args,'--collection',path('data'),path(file),...options])
    for(const [i,record] of saved.views){
      writeFileSync(path('exact.pr'),Buffer.from(record,'base64'))
      const expected=spawnSync('sdk/native/out/mole',[path(names[i]+'.pp'),'--play',path('exact.pr'),'3','97'])
      const result=read('positions.json','--member',String(i),'--play','3','97')
      assert.deepEqual(success(result),success(expected))
      assert.deepEqual(result.stderr,expected.stderr)
    }
    const inputs=[],replies=[]
    for(const [i,record] of saved.views){
      const exact=Buffer.from(record,'base64')
      writeFileSync(path('exact.pr'),exact)
      const oracle=spawnSync('sdk/native/out/mole',[path(names[i]+'.pp'),'--play',path('exact.pr'),'2','97'])
      const rgba=success(oracle)
      for(let j=0;j<2;j++){
        const q=Buffer.alloc(9)
        q[0]=i
        const sample=exact.readBigUInt64LE(12)+BigInt(j*97)
        q.writeBigUInt64LE(sample,1)
        const events=oracle.stderr.toString().trim().split('\n').filter(line=>line.startsWith(sample+'\t')).map(line=>line.split('\t')[1])
        inputs.push(q)
        replies.push(Buffer.from([137,55,...events].join(' ')+'\n'),rgba.subarray(j*rgba.length/2,(j+1)*rgba.length/2))
      }
    }
    const bounded=cmd===process.env.PP_COLLECTION_LINUX
    const rounds=bounded?20:1
    const stream=(input,limit=137*55)=>spawnSync(bounded?'prlimit':cmd,[
      ...(bounded?['--as='+96*1048576,'--',cmd]:[]),...args,'--collection',path('data'),path('positions.json'),'--stream',String(limit)
    ],{input,maxBuffer:8<<20})
    const frames=success(stream(Buffer.concat(Array(rounds).fill(inputs).flat())))
    assert.ok(frames.equals(Buffer.concat(Array(rounds).fill(replies).flat())))
    reject(stream(inputs[0],100),/collection/)
    reject(stream(inputs[0].subarray(1)),/collection/)
    reject(stream(Buffer.alloc(9,128)),/collection/)
    console.log(rounds*10,'resident frames verified',bounded?'at 96 MiB':'')
    const original=readFileSync(path('data/collection.json'),'utf8')
    writeFileSync(path('data/collection.json'),original.replace('lfb','bad'))
    reject(read('positions.json'),/collection/)
    writeFileSync(path('data/collection.json'),original)
    writeFileSync(path('data/0.pp'),Buffer.from('damaged'))
    assert.deepEqual(success(read('positions.json')),success(read('positions.json','--member','1')))
    reject(read('positions.json','--member','0'),/collection/)
    writeFileSync(path('data/0.pp'),readFileSync(path('lfb.pp')))
    reject(read('wrong.json'),/collection/)
    reject(read('invalid.json'),/collection/)
    const mixed=structuredClone(saved)
    mixed.views[4][1]=mixed.views[0][1]
    writeFileSync(path('mixed.json'),JSON.stringify(mixed))
    reject(read('mixed.json'),/collection/)
    console.log('Collection replay and corruption checks passed',cmd,...args)
  }
  if(process.env.PP_COLLECTION_LINUX){
    const exe=process.env.PP_COLLECTION_LINUX
    const limited=(mib,i)=>spawnSync('prlimit',['--as='+mib*1048576,'--',exe,'--collection',path('data'),path('positions.json'),'--member',String(i)])
    const denied=limited(4,4)
    assert.equal(denied.status,1)
    assert.equal(denied.stdout.length,0)
    for(let i=0;i<30;i++){
      const index=i%5
      writeFileSync(path('exact.pr'),Buffer.from(saved.views[index][1],'base64'))
      const expected=success(spawnSync('sdk/native/out/mole',[path(names[index]+'.pp'),'--request',path('exact.pr')]))
      assert.deepEqual(success(limited(96,index)),expected)
    }
    console.log('30 fresh Linux selections at 96 MiB and low-memory failure passed')
  }
  for(const native of [false,true]){
    assert.deepEqual(success(run(native,'data/start.json')),execFileSync('sdk/native/out/mole',[path('lfb.pp'),'--request',path('lfb-97.resume')]))
    for(const [i,record] of saved.views){
      writeFileSync(path('exact.pr'),Buffer.from(record,'base64'))
      const oracle=spawnSync('sdk/native/out/mole',[path(names[i]+'.pp'),'--request',path('exact.pr')])
      const result=run(native,'positions.json','--member',String(i))
      assert.deepEqual(success(result),success(oracle))
      assert.deepEqual(result.stderr,oracle.stderr)
    }
    reject(run(native,'wrong.json'),/wrong collection/)
    reject(run(native,'invalid.json'),/invalid position/)
    reject(run(native,'positions.json','--replace',path('edit.pr')),/edition|rejected/)
    const update=success(run(native,'positions.json','--member','2','--replace',path('edit.pr'),'--save'))
    if(native)assert.deepEqual(update,readFileSync(path('return.json')))
    writeFileSync(path('return.json'),update)
    writeFileSync(path('data/0.pp'),Buffer.from('damaged'))
    const recovered=JSON.parse(success(run(native,'positions.json','--save')))
    assert.equal(recovered.current,1)
    assert.deepEqual(recovered.views,saved.views.slice(1))
    reject(run(native,'positions.json','--member','0'),/damaged/)
    writeFileSync(path('data/0.pp'),readFileSync(path('lfb.pp')))
  }
  await fresh('book.html',async(page,select,match)=>{
    await match(0)
    for(const file of ['wrong.json','invalid.json']){
      await page.setInputFiles('#resumeCollection',path(file))
      await page.waitForFunction(()=>!document.querySelector('#resumeCollection').value)
      assert.match(await page.textContent('#collectionStatus'),/match|Invalid/i)
      await match(0)
      assert.equal(await page.inputValue('#sample'),'287')
    }
    await page.setInputFiles('#resumeCollection',path('positions.json'))
    await page.waitForFunction(()=>document.querySelector('#sample').value==='288')
    await select(4)
    await match(4)
    await page.setInputFiles('#resumeCollection',path('return.json'))
    await page.waitForFunction(()=>document.querySelector('#sample').value==='4097')
    assert.equal(await page.inputValue('#collection'),'2')
    await select(0)
    assert.equal(await page.inputValue('#sample'),'288')
  })
  function corrupt(name){
    const value=readFileSync(path(name),'base64')
    assert.ok(html.includes(value))
    return html.replace(value,(value[0]==='A'?'B':'A')+value.slice(1))
  }
  writeFileSync(path('bad.html'),corrupt('lfb.pp'))
  await fresh('bad.html',async(page,select,match)=>{
    await match(1)
    assert.equal(await page.inputValue('#collection'),'1')
    assert.ok(await page.evaluate(()=>document.querySelector('#collection').options[0].disabled))
    await select(2)
    await match(2)
    await page.setInputFiles('#resumeCollection',path('positions.json'))
    await page.waitForFunction(()=>!document.querySelector('#resumeCollection').value)
    assert.equal(await page.inputValue('#collection'),'1')
    await match(1)
  })
  writeFileSync(path('camera.html'),corrupt('pn-97.resume'))
  await fresh('camera.html',async(page,select,match)=>{
    await match(0)
    await select(2)
    assert.match(await page.textContent('#collectionStatus'),/camera/i)
    assert.equal(await page.inputValue('#sample'),'0')
    await select(1)
    await match(1)
  })
  const data=entries.map(({key,src,view})=>({key,src:readFileSync(path(src)),view:readFileSync(path(view))}))
  await assert.rejects(offline(null,null,{collection:[data[0],data[0]]}),/key/)
  await assert.rejects(offline(null,null,{collection:[{...data[0],view:data[1].view}]}),/request/)
  await offline(null,null,{collection:data.map(({key,src})=>({key,src})),directory:path('overview')})
  const start=JSON.parse(readFileSync(path('overview/start.json')))
  assert.equal(start.views.length,5)
  assert.equal(success(run(true,'overview/start.json')).length,96*48*4)
  const key='</script><img src=x>🪶'
  const escaped=await offline(null,null,{collection:[{...data[0],key}]})
  assert.ok(!escaped.includes(key))
  console.log('Offline collection survived fresh browsers, position replay, damaged scene and damaged camera')
}finally{rmSync(root,{recursive:true,force:true})}
