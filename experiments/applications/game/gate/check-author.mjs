import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {backup,vector} from './state.mjs'
import {execFileSync} from 'node:child_process'
const url='https://gate.invalid/applications/game/gate/author.html'
const files=['author.html','author.mjs','rehearsal.mjs','state.mjs','editions.mjs',
  'demo.qfp.gz','moon.qfp.gz','warning.qfp.gz',
  '../../../living/lifeblood/program.mjs','../../../living/lifeblood/life.wasm']
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const c=await browser.newContext({offline:true,viewport:{width:375,height:800}})
  const errors=[]
  let corrupt=false
  await c.route('**/*',r=>{
    const f=files.find(n=>new URL(n,url).href===r.request().url())
    if(!f)return r.abort()
    if(corrupt&&f==='moon.qfp.gz')return r.fulfill({body:'broken'})
    return r.fulfill({path:fileURLToPath(new URL(f,import.meta.url)),
      contentType:f.endsWith('.mjs')?'text/javascript':f.endsWith('html')?'text/html':'application/octet-stream'})
  })
  const p=await c.newPage()
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.addInitScript(()=>{
    window.touched=[]
    for(const key of ['localStorage','sessionStorage','indexedDB','BroadcastChannel'])
      Object.defineProperty(window,key,{get(){window.touched.push(key);throw Error(key)}})
  })
  await p.goto(url)
  await p.waitForSelector('#desk')
  const result=async expected=>assert.equal(await p.textContent('#result'),expected)
  const frame=id=>p.locator('#'+id).evaluate(cv=>new Uint8Array(cv.getContext('2d').getImageData(0,0,160,96).data.buffer).toBase64())
  await result('West on · East on')
  const first=await frame('after')
  await p.locator('#lamps input[type=text]').first().fill('<b>Ferry</b>')
  assert.equal(await frame('after'),first)
  assert.equal(await p.locator('b').count(),0)
  await p.locator('.retire').first().check()
  await result('West off · East on')
  assert.notEqual(await frame('after'),first)
  await p.click('#warning')
  await result('West off · East off')
  assert.equal(await frame('before'),await frame('after'))
  assert(await p.locator('.take').last().isDisabled())
  await p.check('#here2')
  await result('West off · East on')
  assert.match(await p.textContent('#afterEvents'),/channel-closed/)
  await p.locator('.retire').first().uncheck()
  await p.locator('.take').first().uncheck()
  await result('West off · East on')
  await p.selectOption('#dest','dusk')
  await p.locator('#time').fill('35999')
  const upload=text=>p.setInputFiles('#file',{name:'sample.json',mimeType:'application/json',buffer:Buffer.from(text)})
  await upload(await backup(1))
  await p.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Loaded'))
  await result('West off · East off')
  for(const [id,bits] of [['old',1],['before',2],['after',0]]){
    const ref=execFileSync(process.env.PLAYER,['--draw-phases','demo',...vector(35999,bits).flat().map(String)],
      {env:{...process.env,PP_PACK_DIR:fileURLToPath(new URL('.',import.meta.url))}})
    assert(ref.equals(Buffer.from(await frame(id),'base64')))
  }
  await upload('{}')
  await p.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Damaged'))
  await result('West off · East off')
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(await p.evaluate(()=>window.touched),[])
  corrupt=true
  await p.reload()
  await p.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Unexpected artwork'))
  assert(await p.locator('#desk').isHidden())
  assert.deepEqual(errors,[])
  console.log('Offline rehearsal, storage isolation, native parity and damaged inputs passed')
}finally{await browser.close()}
