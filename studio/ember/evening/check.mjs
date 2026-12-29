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
// Alter grades after partial and complete staging. The direct native
// renderer starts fresh on every call and cannot reuse a stale bed.
const selected={age:4350,drop:25,ember:90,glow:54,sparks:0}
const key=hot.bookmark(345678,selected)
assert.deepEqual(hot.restore(key),{sample:345678,controls:selected})
for(const sample of [0,end])for(const age of [null,0,10800]){
  const bookmark=hot.bookmark(sample,{age})
  assert.equal(hot.restore(bookmark).controls.age,age)
  assert.equal(hash(draw(bookmark)),hash(hot.draw(sample,{age})))
}
for(const value of [key.replace('25,','025,'),key.replace(',54,',',,'),key.slice(0,-1),
    key.replace('4350','--'),key.replace('345678','１２３'),key+'x',key.replace('v1.','v2.'),key.replace(hot.editionId,'00000000'),
    key.replace('4350','10801'),key.replace('25,','101,'),key.replace('345678','648001')]){
  assert.throws(()=>hot.restore(value))
  assert.equal(spawnSync(join(out,'coal'),[src,join(out,'fuel.bin'),value]).status,2)
}
for(const bad of [{age:-1},{drop:101},{glow:.5},{ember:NaN},{sparks:'0'},{rain:3}]){
  assert.throws(()=>hot.draw(0,bad))
}
for(const [sample,controls] of [[345678,selected],[648000,{age:321}],[0,{age:10800}],
    [248940,{drop:0}],[248999,{drop:0}],[249000,{drop:15}],[249060,{ember:0,glow:9,sparks:37}]]){
  const before=hot.bookmark(sample,controls)
  const expected=hash(draw(before))
  assert.equal(hash(hot.draw(sample,controls)),expected,before)
  if(controls.age==null){
    for(let i=1;i<=12;i++)hot.draw(sample+i,controls)
    const next=sample+60
    const altered={...controls,glow:80}
    assert.equal(hash(hot.draw(next,altered)),hash(draw(hot.bookmark(next,altered))))
  }
}
for(const [sample,key] of [[288000,'drop'],[288000,'ember'],[288000,'glow'],[0,'sparks']]){
  assert.notEqual(hash(hot.draw(sample,{[key]:0})),reference.get(sample),key)
}
assert.equal(hash(hot.draw(0,{age:10800})),reference.get(end))
assert.notEqual(hash(hot.draw(450000,{age:0})),hash(hot.draw(450003,{age:0})))
assert.equal(hash(hot.draw(288000)),reference.get(288000))
console.log('Edited fuel, falling wood, ember, reflection and sparks matched fresh native seeks',key)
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
    await page.locator('#seek').fill(String(n))
    assert.equal(await digest(),reference.get(n),'offline browser at '+n)
  }
  await page.getByText('Direct the fire',{exact:true}).click()
  await page.locator('#seek').fill('345678')
  for(const [name,value] of Object.entries(selected))await page.locator('#'+name).fill(String(value))
  assert(await page.isChecked('#hold'))
  assert.equal(await digest(),hash(draw(key)))
  await page.click('#save')
  assert.equal(page.url(),origin+'/'+key)
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.click('#reset')
  assert.equal(await digest(),hash(draw(345678)))
  await page.evaluate(()=>location.hash='v1.00000000.0,-,100,100,100,100')
  await page.waitForFunction(()=>document.querySelector('p').textContent.includes('Cannot restore'))
  assert.equal(await digest(),hash(draw(345678)))
  await page.evaluate(k=>location.hash=k,key)
  await page.waitForFunction(()=>document.querySelector('p').textContent.includes('restored'))
  assert.equal(await digest(),hash(draw(key)))
  await page.click('#reset')
  await page.check('#local')
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const ids=gunzipSync(read('owners.gz'))
  const prefix='#v2.'+crc(ids.subarray(0,-4)).toString(16).padStart(8,'0')+'.'
  const logs=Array(9).fill(100)
  let token
  for(const [i,t] of [4400,6100,5500].entries()){
    await page.locator('#age').fill(String(t))
    for(const [j,label] of ['drop','ember','glow'].entries()){
      const percent=45+j*15+i
      await page.locator('#log-'+(i+1)+'-'+label).fill(String(percent))
      logs[i*3+j]=percent
      token=prefix+[345678,t,100,100,100,100,...logs].join(',')
      assert.equal(await digest(),hash(draw(token)),token)
    }
  }
  await page.click('#save')
  assert.equal(page.url(),origin+'/'+token)
  await page.click('#reset')
  assert(!await page.isChecked('#local'))
  assert.equal(await digest(),hash(draw(345678)))
  await page.evaluate(k=>location.hash=k,key)
  await page.waitForFunction(()=>document.querySelector('#age').value==='4350')
  await page.evaluate(k=>location.hash=k,token)
  await page.waitForFunction(()=>document.querySelector('#local').checked)
  assert.equal(await digest(),hash(draw(token)))
  await page.click('#reset')
  await page.locator('[data-time="7500"]').click()
  assert.equal(await digest(),reference.get(450000))
  await page.locator('[data-time="0"]').click()
  await page.click('#play')
  await page.waitForFunction(()=>document.querySelector('#seek').valueAsNumber>2)
  await page.click('#play')
  assert.equal(requests,count)
  await page.context().setOffline(false)
  await page.route('**/owners.gz',route=>route.fulfill({body:'broken'}))
  await page.goto(origin+'/'+token)
  await page.reload()
  await page.waitForFunction(()=>document.querySelector('p').textContent.includes('Cannot restore'))
  assert(await page.locator('#billets').isHidden())
  assert.equal(await digest(),reference.get(0))
  await page.evaluate(k=>location.hash=k,key)
  await page.waitForFunction(()=>document.querySelector('#age').value==='4350')
  assert.equal(await digest(),hash(draw(key)))
  assert.deepEqual(errors,[])
  console.log('Offline Chromium, late entry, reverse seeks, reduced motion, playback and damaged score checks passed')
}finally{await browser.close()}
