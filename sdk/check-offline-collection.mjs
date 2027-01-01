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
const entries=names.map(key=>({key:key+' 🪶',src:key+'.pp',view:key+'-97.resume'}))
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
