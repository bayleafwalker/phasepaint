import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {serializeShot,timeline} from './shots.mjs'
import {chromium} from 'playwright'
const path=process.argv[2]
const spec=JSON.parse(readFileSync(join(path,'camera.json')))
const proc=spawn(process.env.PY||'python3',['-B','studio/spatial/stream.py',path],{stdio:['ignore','pipe','inherit']})
let browser
try{
  const url=await Promise.race([once(proc.stdout,'data').then(([s])=>String(s).trim()),
    once(proc,'exit').then(()=>{throw Error('Camera server did not start')})])
  browser=await chromium.launch({executablePath:process.env.CHROME})
  const page=await browser.newPage({viewport:{width:375,height:844}})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.goto(url)
  const wait=id=>page.waitForFunction(id=>document.querySelector('#view').dataset.pose===id,id)
  const first=(spec.cameras.length>>1)+',0'
  await wait(first)
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.equal((await page.request.get(url+'demo.qfp.gz')).status(),404)
  const move=(name,value)=>page.locator('#'+name).evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},value)
  await page.uncheck('#ahead')
  const frame=()=>page.locator('#view').evaluate(c=>c.toDataURL())
  const initial=await frame()
  await page.route('**/*.gz',r=>r.fulfill({body:'broken'}))
  await move('t',spec.frames-1)
  await page.waitForSelector('#retry:visible')
  assert.equal(await frame(),initial)
  await page.unroute('**/*.gz')
  await page.click('#retry')
  await wait((spec.cameras.length>>1)+','+(spec.frames-1))
  await page.click('#home')
  await wait(first)
  await page.check('#ahead')
  const hashes=await page.evaluate(async()=>{
    const el=id=>document.getElementById(id)
    const canvas=el('view'),ctx=canvas.getContext('2d')
    const result=[]
    const stop=Date.now()+120000
    for(let t=0;t<=+el('t').max;t++){
      el('t').value=t
      for(let s=0;s<=+el('slot').max;s++){
        el('slot').value=s
        el('slot').dispatchEvent(new Event('input'))
        while(canvas.dataset.pose!==s+','+t){
          if(Date.now()>stop||!el('retry').hidden)throw Error('Missing '+s+','+t+' '+el('status').value)
          await new Promise(resolve=>setTimeout(resolve,2))
        }
        const data=ctx.getImageData(0,0,canvas.width,canvas.height).data
        const rgb=new Uint8Array(data.length/4*3)
        for(let i=0,j=0;i<data.length;i++)if(i%4!==3)rgb[j++]=data[i]
        result.push(new Uint8Array(await crypto.subtle.digest('SHA-256',rgb)).toHex())
      }
    }
    return result
  })
  assert.deepEqual(hashes,spec.rgb)
  await page.click('#home')
  await wait(first)
  assert.equal(await frame(),initial)
  await move('zoom',3)
  assert.notEqual(await frame(),initial)
  await page.click('#play')
  await wait((spec.cameras.length>>1)+',1')
  await page.click('#play')
  assert.equal(await page.innerText('#play'),'Play')
  const key={slot:0,t:spec.frames-1,zoom:1,x:0,y:0,ms:250,curve:'hold',time:'hold'}
  const line=timeline([key,{...key,slot:spec.cameras.length-1,t:0,zoom:3}],spec)
  const open=body=>page.setInputFiles('#shotFile',{name:'shot.json',mimeType:'application/json',buffer:Buffer.from(body)})
  const shot=await serializeShot(line,300,spec)
  await open(shot)
  await wait((spec.cameras.length-1)+',0')
  assert.equal(await page.inputValue('#zoom'),'3')
  assert.equal(await page.inputValue('#at'),'300')
  const last=await frame()
  await open(shot.replace('"at":300','"at":301'))
  await page.waitForFunction(()=>document.querySelector('#shotStatus').textContent.includes('Damaged'))
  assert.equal(await frame(),last)
  await page.fill('#at','0')
  await page.press('#at','Enter')
  await wait('0,'+(spec.frames-1))
  assert.equal(await page.inputValue('#zoom'),'1')
  await page.click('#play')
  await wait((spec.cameras.length-1)+',0')
  await page.click('#manual')
  assert.equal(await page.innerText('#play'),'Play')
  assert(await page.locator('#shotSeek').isHidden())
  assert.deepEqual(errors,[])
  console.log(hashes.length+' streamed frames verified, damaged page recovery, zoom, saved shot replay, play and mobile passed')
}finally{
  proc.kill()
  await browser?.close()
}
