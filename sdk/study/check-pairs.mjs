// Exercise mechanics only. Never count these synthetic clicks as ratings.
import {chromium} from 'playwright'
import {readFileSync as file} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {strict as assert} from 'node:assert'
const root=resolve(process.argv[2])
const plan=JSON.parse(file(join(root,'plan.json')))
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:390,height:844}})
  page.setDefaultTimeout(20000)
  const origin='https://pair.test'
  const errors=[]
  let missing=true
  page.on('pageerror',err=>errors.push(String(err)))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),name=url.pathname.slice(1)||'index.html'
    if(url.origin!==origin||!/^(index\.html|plan\.json|\d+-[01]\.rgba)$/.test(name))
      return route.abort()
    if(missing&&name.endsWith('.rgba'))return route.fulfill({body:'bad'})
    const body=file(join(root,name))
    return route.fulfill({body,headers:{'content-length':String(body.length)},contentType:
      name==='index.html'?'text/html':name==='plan.json'?'application/json':'application/octet-stream'})
  })
  await page.goto(origin)
  await page.waitForFunction(()=>document.querySelector('[role=status]').textContent.includes('incomplete'))
  assert(await page.locator('fieldset button').first().isDisabled())
  missing=false
  await page.reload()
  for(let i=0;i<plan.cases.length;i++){
    await page.waitForFunction(()=>!document.querySelector('#step').disabled)
    assert(await page.locator('fieldset button').first().isDisabled())
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.click('#step')
    const hashes=await page.evaluate(()=>Promise.all(Array.from(document.querySelectorAll('canvas'),async c=>{
      const bytes=c.getContext('2d').getImageData(0,0,480,270).data
      return new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)).toHex()
    })))
    for(let side=0;side<2;side++){
      const n=480*270*4
      const strip=file(join(root,i+'-'+side+'.rgba'))
      assert.equal(hashes[side],createHash('sha256').update(strip.subarray(n,2*n)).digest('hex'))
    }
    await page.click('#play')
    await page.waitForFunction(()=>document.querySelector('output').value!=='Frame 2 of 60')
    await page.click('#play')
    await page.click('button[value="same"]')
  }
  const result=await page.evaluate(async()=>await (await fetch(document.querySelector('#download').href)).json())
  assert.equal(result.run,plan.run)
  assert.equal(result.answers.length,plan.cases.length)
  assert(result.answers.every((a,i)=>a.index===i&&a.choice==='same'&&a.seen>=2))
  assert.deepEqual(errors,[])
  console.log('Both sides matched frame 2 for',result.answers.length,'pairs. Missing media, play, step and export passed.')
}finally{await browser.close()}
