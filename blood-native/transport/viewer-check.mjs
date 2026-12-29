import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const {pixels,width,height,assets}=JSON.parse(readFileSync(0,'utf8'))
const [url,prefix]=process.argv.slice(2)
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']})
try{
  const page=await browser.newPage({viewport:{width:1366,height:850}})
  const errors=[],requested=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('request',req=>requested.push(new URL(req.url()).pathname.split('/').pop()))
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,160))})
  const wait=t=>page.waitForFunction(t=>document.querySelector('#water')?.dataset.tick===String(t),t,{timeout:10000})
  const frame=()=>page.evaluate(async()=>{
    const c=document.querySelector('#water')
    const p=c.getContext('2d').getImageData(0,0,c.width,c.height)
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',p.data)),v=>v.toString(16).padStart(2,'0')).join('')
  })
  const exact=async(t,id=t)=>{
    await wait(t)
    await page.waitForFunction(()=>!document.querySelector('#status').textContent.includes('Loading'))
    assert.equal(await frame(),pixels[id],String(id))
  }
  const input=(id,n)=>page.locator('#'+id).evaluate((el,n)=>{
    el.value=n
    el.dispatchEvent(new Event('input',{bubbles:true}))
  },n)
  const click=id=>page.locator('#'+id).click()
  const checkFit=async()=>{
    assert.deepEqual(await page.locator('#water').evaluate(c=>[c.width,c.height]),[width,height])
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  }
  await page.goto(url)
  await exact(0)
  const initial=requested.slice()
  assert.deepEqual(initial.filter(n=>n.endsWith('.gz')),['0.gz'])
  await checkFit()
  if(prefix)await page.screenshot({path:prefix+'-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  await checkFit()
  if(prefix)await page.screenshot({path:prefix+'-mobile.png',fullPage:true})
  await click('next')
  await exact(1)
  await page.setViewportSize({width:1366,height:850})
  let release
  const gate=new Promise(resolve=>{release=resolve})
  await page.route('**/2.gz',async route=>{
    await gate
    await route.continue().catch(()=>{})
  })
  const waiting=page.waitForRequest('**/2.gz')
  await input('scrub',24)
  await waiting
  assert.equal(await frame(),pixels[1])
  await input('scrub',36)
  await exact(36)
  release()
  await page.unroute('**/2.gz')
  await input('current0',65)
  await exact(36,'hold')
  await click('next')
  await exact(37,'still')
  await click('solo1')
  await click('next')
  await exact(38,'solo')
  await click('release')
  await input('scrub',36)
  await exact(36)
  await page.route('**/4.gz',route=>route.fulfill({body:'corrupt'}))
  await input('scrub',48)
  await page.locator('#retry').waitFor({state:'visible'})
  assert.equal(await frame(),pixels[36])
  await page.unroute('**/4.gz')
  await click('retry')
  await exact(48)
  await input('scrub',71)
  await exact(71)
  await input('variation',75)
  await page.selectOption('#light','120')
  await exact(71,'light')
  await page.selectOption('#light','0')
  await input('variation',0)
  await click('later')
  await exact(86400*45*12+71)
  await click('reset')
  await exact(0)
  await page.evaluate(()=>{
    const canvas=document.getElementById('water')
    window.played=[]
    new MutationObserver(()=>window.played.push(Number(canvas.dataset.tick))).observe(canvas,{attributes:true,attributeFilter:['data-tick']})
  })
  await click('play')
  await page.waitForFunction(()=>Number(document.querySelector('#water').dataset.tick)>=13)
  await click('play')
  assert.equal(await page.locator('#play').textContent(),'Play')
  assert.deepEqual(await page.evaluate(()=>window.played.slice(0,14)),Array.from({length:14},(_,i)=>i))
  await input('scrub',24)
  await exact(24)
  await click('prev')
  await click('next')
  await exact(24)
  assert.deepEqual(errors,[])
  const cache=await page.locator("#residency").textContent()
  const total=initial.reduce((n,k)=>n+assets[k],0)
  assert(Number.isFinite(total))
  console.log(JSON.stringify({version:browser.version(),width,height,
    paintingBytes:assets['pages.json']+assets['0.gz'],initialBodyBytes:total,firstFrame:pixels[0],
    firstRequests:initial,cache,checks:['native crop','mobile','cancel','hold','solo','retry','light','45 days','playback']},null,2))
}finally{await browser.close()}
