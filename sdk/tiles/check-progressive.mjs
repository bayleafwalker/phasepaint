import {chromium} from 'playwright'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const [src,site]=process.argv.slice(2)
const hash=data=>createHash('sha256').update(data).digest('hex')
const scale=readFileSync(join(site,'base.pb')).readUInt32LE(4)
function expected(n,small){
  const pixels=execFileSync('sdk/tiles/render',[src,String(n),'1'],{maxBuffer:34000000})
  if(!small)return hash(pixels)
  const reduced=Buffer.alloc(pixels.length/scale**2)
  let pos=0
  for(let y=scale/2;y<2160;y+=scale)for(let x=scale/2;x<3840;x+=scale){
    const from=(y*3840+x)*4
    reduced.writeUInt32LE(pixels.readUInt32LE(from),pos)
    pos+=4
  }
  return hash(reduced)
}
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:scale===16?240:390,height:844}})
  page.setDefaultTimeout(12000)
  const errors=[],requests=[]
  page.on('pageerror',e=>errors.push(String(e)))
  const origin='https://print.test'
  let fail='',hold=false,release,bad=false
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),name=url.pathname.slice(1)||'index.html'
    requests.push(name)
    if(url.origin!==origin||name===fail)return route.abort()
    if(name==='base.pb'&&bad)return route.fulfill({body:'broken'})
    if(hold&&name==='8.pp')return new Promise(resolve=>{
      release=()=>resolve(route.fulfill({path:join(site,name)}))
    })
    return route.fulfill({path:join(site,name)})
  })
  const info=()=>page.locator('p').textContent()
  const ready=quality=>page.waitForFunction(q=>document.querySelector('canvas').dataset.quality===q||
    document.querySelector('p').textContent.includes('still image'),quality)
  async function check(n,small,seek=true){
    const digest=await page.evaluate(async({n,seek})=>{
      const c=document.querySelector('canvas'),s=document.querySelector('input')
      if(seek){
        s.value=n
        s.dispatchEvent(new Event('input'))
      }
      if(Number(s.value)!==n)throw Error('Sample jumped')
      const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      return new Uint8Array(await crypto.subtle.digest('SHA-256',data)).toHex()
    },{n,seek})
    assert.equal(digest,expected(n,small),'sample '+n)
  }
  await page.goto(origin)
  await ready('base')
  assert.equal(await info(),'')
  assert(!requests.some(s=>s.endsWith('.pp')||s==='ground.png'))
  console.log('base requests',requests)
  await check(0,true,false)
  if(process.env.BASE_CAPTURE)await page.locator("canvas").screenshot({path:process.env.BASE_CAPTURE})
  const retry=page.getByRole('button',{name:'Load 4K'})
  const cuts=Array.from({length:9},(_,i)=>i+'.pp')
  if(readFileSync(join(site,'edition.pt'))[4])cuts.unshift('ground.png')
  for(const [i,name] of cuts.entries()){
    fail=name
    await retry.click()
    await retry.waitFor()
    assert.match(await info(),/still available/)
    assert.equal(requests.at(-1),name)
    await check(i*397,true)
  }
  fail=''
  hold=true
  const late=page.waitForRequest(origin+'/8.pp')
  await retry.click()
  await late
  await check(3599,true)
  release()
  await ready('uhd')
  await check(3599,false,false)
  assert.equal(requests.filter(f=>f==='life.wasm').length,1)
  const count=requests.length
  await page.context().setOffline(true)
  await check(0,false)
  await check(617,false)
  assert.equal(requests.length,count)
  await page.context().setOffline(false)
  hold=false
  bad=true
  await page.reload()
  await ready('uhd')
  await check(0,false,false)
  assert.deepEqual(errors,[])
  console.log(cuts.length,'interruptions, seek during upgrade, offline UHD seam and corrupt base fallback passed')
}finally{await browser.close()}
