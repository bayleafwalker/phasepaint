import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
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
const entries=names.map(key=>({key,src:key+'.pp',view:key+'-97.resume'}))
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
  execFileSync(process.execPath,['sdk/offline.mjs','--collection',path('list.json'),path('book.html')])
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
  const key='</script><img src=x>🪶'
  const escaped=await offline(null,null,{collection:[{...data[0],key}]})
  assert.ok(!escaped.includes(key))
  console.log('Offline collection survived fresh browsers, position replay, damaged scene and damaged camera')
}finally{rmSync(root,{recursive:true,force:true})}
