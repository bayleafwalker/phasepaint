import {chromium} from 'playwright'
import {createHash} from 'node:crypto'
import {execFileSync,spawnSync} from 'node:child_process'
import {readFileSync as file,readdirSync,statSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {gzipSync,gunzipSync} from 'node:zlib'
const [src,out]=process.argv.slice(2).map(p=>resolve(p))
const root=join(out,'site')
const read=name=>file(join(root,name))
const {hearth,end}=await import(pathToFileURL(join(root,'player.mjs')))
const {crc}=await import(pathToFileURL(join(root,'edition.mjs')))
const hash=b=>createHash('sha256').update(b).digest('hex')
const draw=n=>execFileSync(join(out,'coal'),[src,join(out,'fuel.bin'),String(n)],{maxBuffer:34000000})
const regular=n=>execFileSync('sdk/tiles/render',[src,String(n),'1'],{maxBuffer:34000000})
const wasm=read('coal.wasm'),wire=read('edition.pt'),fuel=read('fuel.fc.gz')
const open=(f=fuel,load=i=>read(i+'.pp'))=>hearth(wasm,wire,f,load)
const bad=gunzipSync(fuel)
bad[5]^=1
bad.writeUInt32LE(crc(bad.subarray(0,-4)),bad.length-4)
await assert.rejects(open(gzipSync(bad)),/another painting/)
await assert.rejects(open(gzipSync(Buffer.alloc(bad.length+1))),/Oversized/)
await assert.rejects(open(fuel,()=>read('1.pp')),/Mixed plate/)
for(const v of ['-1','648001','1.2','junk']){
  assert.equal(spawnSync(join(out,'coal'),[src,join(out,'fuel.bin'),v]).status,2)
}
const hot=await open()
for(const n of [-1,end+1,0.5,NaN])assert.throws(()=>hot.draw(n))
for(const n of [0,1,59])assert.equal(hash(hot.draw(n)),hash(regular(n)))
const times=[0,59,60,3599,3600,126000,249000,248999,288000,291000,315000,345000,372000,395999,396000,450000,end-1,end]
const reference=new Map()
for(const t of times){
  const pixels=draw(t)
  assert.equal(pixels.length,3840*2160*4)
  reference.set(t,hash(pixels))
  assert.equal(hash(hot.draw(t)),reference.get(t),'Wasm at '+t)
}
for(const t of times.toReversed())assert.equal(hash(hot.draw(t)),reference.get(t))
// Fill all 24 staged bands, cut one preparation short, reverse, then
// discard a partial result with a distant seek during a falling fragment.
for(const [start,count] of [[0,25],[287940,6],[395940,25],[248940,3]]){
  for(let n=start;n<start+count;n++)hot.draw(n)
  assert.equal(hash(hot.draw(start+60)),reference.get(start+60))
  hot.draw(start+61)
  assert.equal(hash(hot.draw(0)),reference.get(0))
}
assert.notEqual(reference.get(0),reference.get(3600))
assert.notEqual(reference.get(396000),reference.get(450000))
assert.notEqual(reference.get(450000),reference.get(end))
assert.equal(hash(hot.draw(450059)),reference.get(450000))
const all=readdirSync(root,{recursive:true}).map(p=>statSync(join(root,p))).filter(s=>s.isFile()).reduce((a,s)=>a+s.size,0)
console.log({fresh:times.length,wasmBytes:wasm.length,linear:hot.bytes,fuel:fuel.length,site:all})
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  const page=await browser.newPage({reducedMotion:'reduce',viewport:{width:390,height:844}})
  page.setDefaultTimeout(15000)
  const errors=[],origin='https://coal.test'
  let requests=0,broken=true
  page.on('pageerror',e=>errors.push(String(e)))
  await page.route('**/*',route=>{
    requests++
    const url=new URL(route.request().url()),name=url.pathname.slice(1)||'index.html'
    if(url.origin!==origin)return route.abort()
    if(broken&&name==='fuel.fc.gz')return route.fulfill({body:gzipSync(bad)})
    return route.fulfill({path:join(root,name)})
  })
  await page.goto(origin)
  await page.waitForFunction(()=>document.querySelector('p').textContent.includes('another painting'))
  assert(await page.locator('#play').isDisabled())
  broken=false
  await page.goto(origin+'/?sample=450000')
  await page.waitForFunction(()=>!document.querySelector('input').disabled)
  const count=requests
  await page.context().setOffline(true)
  async function digest(){
    return page.evaluate(async()=>{
      const ctx=document.querySelector('canvas').getContext('2d')
      const pixels=ctx.getImageData(0,0,3840,2160).data
      return new Uint8Array(await crypto.subtle.digest('SHA-256',pixels)).toHex()
    })
  }
  assert.equal(await digest(),reference.get(450000))
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  for(const n of [288000,59,0,395999,396000,450000,end,0]){
    await page.locator('input').fill(String(n))
    assert.equal(await digest(),reference.get(n),'offline browser at '+n)
  }
  await page.locator('[data-time="7500"]').click()
  assert.equal(await digest(),reference.get(450000))
  await page.locator('[data-time="0"]').click()
  await page.click('#play')
  await page.waitForFunction(()=>document.querySelector('input').valueAsNumber>2)
  await page.click('#play')
  assert.equal(requests,count)
  assert.deepEqual(errors,[])
  console.log('Offline Chromium, late entry, reverse seeks, reduced motion, playback and damaged score checks passed')
}finally{await browser.close()}
