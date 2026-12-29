import {createHash} from 'node:crypto'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {fragment} from './index.mjs'
import {waymarks,readWaymarks} from './editions.mjs'
import {readWeather,writeWeather} from './revisions.mjs'

const root=resolve(process.argv[2])
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  for(const kind of ['rain','fire']){
    const site=join(root,kind,'site')
    const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:390,height:844}})
    const errors=[]
    page.on('pageerror',e=>errors.push(String(e)))
    const origin='https://'+kind+'.test'
    let requests=0
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      requests++
      if(url.origin!==origin)return route.abort()
      return route.fulfill({path:join(site,url.pathname.slice(1)||'index.html')})
    })
    async function digest(){
      return page.evaluate(async()=>{
        const bytes=document.querySelector('canvas').getContext('2d').getImageData(0,0,3840,2160).data
        return new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)).toHex()
      })
    }
    const rain=kind==='rain'
    const original=rain?'#v1.28c747d7.3599,1,617,6':'#v1.fb8e974a.327000,5500,99,88,77,45'
    await page.goto(origin+'/'+original)
    const panel=page.locator('#moments')
    await panel.locator('summary').click()
    await page.context().setOffline(true)
    const count=requests
    const before=await digest()
    const input=panel.locator('input[type=text]')
    await panel.locator('#current').click()
    assert.equal(await input.inputValue(),original)
    await input.fill('https://unused.invalid/#named1.%00')
    await panel.locator('#preview').click()
    assert(await panel.locator('#apply').isDisabled())
    assert.equal(await digest(),before)
    const text=rain?fragment(waymarks,readWaymarks(original)):original
    await input.fill('https://unused.invalid/'+text)
    await panel.locator('#preview').click()
    if(!rain)await panel.locator('#upgrade input').check()
    assert((await panel.locator('div').textContent()).includes(rain?'mist 1':'front-ember 100'))
    assert.equal(await digest(),before)
    await panel.locator('#apply').click()
    assert(page.url().includes('#named1.'))
    const after=await digest()
    if(rain)assert.equal(after,before)
    assert.equal(requests,count)
    await page.context().setOffline(false)
    await page.reload()
    await panel.waitFor()
    assert.equal(await digest(),after)
    const named=new URL(page.url()).hash
    const offline=rain?
      ['-B','-c',"import sys,pathlib; sys.path.insert(0,'studio/trail/controls'); from offline import render; sys.stdout.buffer.write(render(pathlib.Path(sys.argv[1]),sys.argv[2]).tobytes())",site,named]:
      ['-B','studio/ember/evening/offline.py',site,join(root,'fire/coal'),named]
    const native=execFileSync(process.env.PY||'python3',offline,{maxBuffer:34000000})
    assert.equal(createHash('sha256').update(native).digest('hex'),after)
    if(rain){
      const layers=page.locator('.plane')
      const hashes=new Set()
      for(let mask=0;mask<8;mask++){
        for(let i=0;i<3;i++)await layers.nth(i).setChecked(!!(mask&(1<<i)))
        await page.click('#save')
        const key=new URL(page.url()).hash
        assert.equal(key,writeWeather(readWeather('#v2.28c747d7.3599,'+mask+',617,6')))
        const expected=execFileSync(process.env.PY||'python3',['-B','-c',
          "import sys,hashlib,pathlib; sys.path.insert(0,'studio/trail/controls'); from offline import render; print(hashlib.sha256(render(pathlib.Path(sys.argv[1]),sys.argv[2]).tobytes()).hexdigest())",
          site,key],{encoding:'utf8'}).trim()
        assert.equal(await digest(),expected,key)
        hashes.add(expected)
      }
      assert.equal(hashes.size,8)
    }else{
      assert.equal(await page.locator('#log-3-glow').inputValue(),'100')
      await page.click('#save')
      assert(new URL(page.url()).hash.startsWith('#v2.61e539eb.327000,5500,99,88,77,45,'))
    }
    assert.deepEqual(errors,[])
    console.log(kind,'invalid and offline preview, named apply and fresh reload passed')
    await page.close()
  }
}finally{await browser.close()}
