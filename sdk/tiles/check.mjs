import {chromium} from 'playwright'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=process.argv[2]
function native(n){
  const p=spawnSync('sdk/tiles/render',[dir,String(n),'1'],{maxBuffer:34000000})
  assert.ifError(p.error)
  assert.equal(p.status,0,String(p.stderr))
  assert.equal(p.stdout.length,3840*2160*4)
  return createHash('sha256').update(p.stdout).digest('hex')
}
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage({reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(String(e)))
  const origin='https://fire.test'
  let offline=false,requests=0,mixed=true
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    requests++
    if(offline||url.origin!==origin)return route.abort()
    if(mixed&&url.pathname==="/0.pp")return route.fulfill({path:join(dir,"site","1.pp")})
    return route.fulfill({path:join(dir,'site',url.pathname.slice(1)||'index.html')})
  })
  await page.goto(origin)
  await page.waitForFunction(()=>!document.querySelector("p").textContent.startsWith("Opening"))
  assert.match(await page.locator("p").textContent(),/Mixed print at plate 0/)
  assert(await page.locator("#play").isDisabled())
  mixed=false
  await page.reload()
  await page.waitForFunction(()=>!document.querySelector('p').textContent.startsWith('Opening'))
  assert.equal(await page.locator('p').textContent(),'')
  const before=requests
  offline=true
  await page.context().setOffline(true)
  const start=native(0)
  assert.equal(native(3600),start)
  for(const n of [0,3599,617,1800,0]){
    const hash=await page.evaluate(async n=>{
      const input=document.querySelector('input')
      input.value=n
      input.dispatchEvent(new Event('input'))
      const ctx=document.querySelector('canvas').getContext('2d')
      const data=ctx.getImageData(0,0,3840,2160).data
      const bytes=await crypto.subtle.digest('SHA-256',data)
      return new Uint8Array(bytes).toHex()
    },n)
    assert.equal(hash,native(n),'native and browser at '+n)
    if(n===617)assert.notEqual(hash,start)
  }
  const rate=await page.evaluate(async()=>{
    const input=document.querySelector('input'),start=performance.now()
    document.querySelector('#play').click()
    let last=0,draws=0
    while(performance.now()-start<3000){
      await new Promise(requestAnimationFrame)
      if(+input.value!==last){last=+input.value;draws++}
    }
    return draws*1000/(performance.now()-start)
  })
  console.log('Observed distinct sample selections per second',rate)
  assert(rate>0)
  await page.click('#play')
  assert.equal(requests,before)
  assert.deepEqual(errors,[])
  console.log('5 UHD frames matched exactly, 3600 = 0, offline seek and playback passed')
}finally{await browser.close()}
