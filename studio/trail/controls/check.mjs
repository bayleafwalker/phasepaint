import {chromium} from 'playwright'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
const root=process.argv[2]
const refs=JSON.parse(readFileSync(root+'/reference.json'))
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage({reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',error=>errors.push(String(error)))
  const url='http://127.0.0.1:4878/'
  async function ready(){
    await page.waitForFunction(()=>!document.querySelector('fieldset').disabled||document.querySelector('output').textContent.startsWith('Still'))
    assert.equal(await page.locator('output').textContent().then(s=>s.startsWith('Still')),false,await page.locator('output').textContent())
  }
  async function check(i){
    const hash=await page.evaluate(async()=>{
      const bytes=document.querySelector('canvas').getContext('2d').getImageData(0,0,3840,2160).data
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
    })
    assert.equal(hash,refs[i],'Case '+i)
  }
  await page.goto(url)
  await ready()
  await page.context().setOffline(true)
  await check(0)
  async function seek(n){
    await page.locator('#seek').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},n)
  }
  await seek(617)
  await check(1)
  await page.check('#hold')
  await seek(3599)
  await page.selectOption('#rain',{index:0})
  await check(2)
  const lights=page.locator('.lamp')
  await lights.first().uncheck()
  await check(3)
  await lights.last().uncheck()
  await page.selectOption('#rain',{index:1})
  await check(4)
  await page.click('#save')
  assert.equal(page.url(),url+'#3599,1,617,6')
  await page.screenshot({path:root+'/controls.png'})
  await page.context().setOffline(false)
  await page.reload()
  await ready()
  await check(4)
  for(const light of await lights.all())await light.uncheck()
  await page.selectOption('#rain',{index:2})
  await check(5)
  for(const light of await lights.all())await light.check()
  await page.selectOption('#rain',{index:3})
  await page.uncheck('#hold')
  await check(6)
  await page.click('#play')
  await page.waitForFunction(()=>document.querySelector('#seek').value!=='3599')
  await page.click('#play')
  await page.route('**/dark-1.png',route=>route.fulfill({body:'bad'}))
  await page.reload()
  await page.waitForFunction(()=>document.querySelector('output').textContent.startsWith('Still'))
  assert(await page.locator('img').isVisible())
  assert.deepEqual(errors,[])
  console.log('Seven 4K oracle matches, offline controls, bookmark reload, play and corrupt lamp fallback')
}finally{await browser.close()}
