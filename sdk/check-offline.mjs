import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {offline} from './offline.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-offline-'))
const path=name=>join(root,name)
let browser
try{
  writeFileSync(path('reader.html'),await offline())
  execFileSync('python3',['-B','-c',`
import gzip,sys
from pathlib import Path
sys.path.insert(0,'blood-native/transport')
from lfd import transform
Path(sys.argv[1]).write_bytes(transform(gzip.decompress(Path('experiments/living/lifeblood/programs/north-mole.qfp.gz').read_bytes())))
`,path('sample.lfd')])
  execFileSync(process.execPath,['sdk/native/check-package.mjs',root])
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({offline:true,viewport:{width:390,height:844},reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  page.setDefaultTimeout(5000)
  const load=async(id,file)=>{
    await page.setInputFiles('#'+id,path(file))
    await page.waitForFunction(()=>!document.querySelector('#painting').disabled)
    assert.deepEqual(errors,[])
  }
  const pixels=async()=>Buffer.from(await page.evaluate(()=>{
    const c=document.querySelector('canvas')
    return Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
  }))
  const save=async()=>{
    const download=page.waitForEvent('download')
    await page.click('#save')
    return readFileSync(await (await download).path())
  }
  await page.goto(pathToFileURL(path('reader.html')).href)
  assert.deepEqual(errors,[])
  for(const name of ['qfp1','qfp2','pn','lfd','lfb']){
    await load('painting',name+'.pp')
    assert.equal(await page.textContent('#error'),'')
    for(const step of [1,97]){
      const base=name+'-'+step
      await load('view',base+'.resume')
      assert.equal(await page.textContent('#error'),'')
      assert.deepEqual(await save(),readFileSync(path(base+'.resume')))
      const frames=readFileSync(path(base+'.frames')),size=frames.length/12
      for(let i=0;i<3;i++){
        if(i&&step===1)await page.click('#step')
        if(i&&step!==1){
          await page.fill('#sample',String(287+i*step))
          await page.click('form button')
        }
        assert.ok((await pixels()).equals(frames.subarray(i*size,(i+1)*size)),base+' frame '+i)
      }
    }
    await load('view',name+'-18446744073709551615.pr')
    assert.ok(await page.isDisabled('#play'))
    assert.ok((await pixels()).equals(readFileSync(path(name+'-18446744073709551615.rgba'))))
    const before=await save()
    await load('view',name==='pn'?'lfb-1.resume':'pn-1.resume')
    assert.match(await page.textContent('#error'),/incompatible/)
    assert.deepEqual(await save(),before)
  }
  await load('view','lfb-1.resume')
  await page.click('#play')
  await page.waitForFunction(()=>BigInt(document.querySelector('#sample').value)>287n)
  await page.click('#play')
  writeFileSync(path('paused.pr'),await save())
  const native=execFileSync('sdk/native/out/mole',[path('lfb.pp'),'--request',path('paused.pr')])
  assert.ok((await pixels()).equals(native))
  const media=readFileSync(path('lfb.pp'))
  await assert.rejects(offline(media,readFileSync(path('pn-1.resume'))),/incompatible/)
  writeFileSync(path('bundle.html'),await offline(media,readFileSync(path('paused.pr'))))
  await page.goto(pathToFileURL(path('bundle.html')).href)
  await page.waitForSelector('#controls:enabled')
  assert.ok((await pixels()).equals(native))
  assert.deepEqual(await save(),readFileSync(path('paused.pr')))
  await load('painting','qfp1.pp')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.click('#play')
  await page.waitForTimeout(300)
  assert.match(await page.textContent('#status'),/· 1 draw ·/)
  await page.click('#play')
  assert.ok(BigInt(await page.inputValue('#sample'))>0n)
  assert.deepEqual(errors,[])
  console.log('Offline file playback matched 35 Wasm frames, ten request round trips, five mismatches and native resume')
}
finally{await browser?.close();rmSync(root,{recursive:true,force:true})}
