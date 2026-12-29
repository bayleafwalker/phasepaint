// Exercise the portable edition, the native CLI and an independent time oracle.
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,openSync,closeSync,copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {gunzipSync,gzipSync} from 'node:zlib'
import {spawnSync,execFileSync} from 'node:child_process'
import {chromium} from 'playwright'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'

const file=name=>readFileSync(new URL(name,import.meta.url))
const driver=(await WebAssembly.instantiate(file('current.wasm'))).instance.exports
const mask=0xffffffffn
const phase=(...args)=>driver.current_phase(...args)>>>0
const live=0xffffffff
for(const args of [[0n,64,1,1,1,10,1,0,live],[0n,1,1,101,1,10,1,0,live],
  [0n,1,1,1,0,10,1,0,live],[0n,1,1,1,1,0,1,0,live],[0n,1,1,1,1,10,1,0,10],
  [2n**53n,1,1,1,1,10,1,0,live]])assert.equal(phase(...args),live)
assert.equal(phase(0n,0,1,1,1,live,1,0,live-1),live-1)
assert.equal(phase(2n**53n-1n,63,0,0,1000,live,live-1,live-2,live),
  Number((((2n**53n-1n)*(mask-1n))+mask-2n)%mask))
function target(i,c,s){
  if(!i)return 0n
  let x=((i&mask)+(i>>32n)*65537n+BigInt(s)*65521n+BigInt(c)*104729n)&mask
  for(const [shift,mul] of [[16n,2246822507n],[13n,3266489909n]])
    x=((x^(x>>shift))*mul)&mask
  return (x^(x>>16n))%1501n
}
function tick(ms,c,s,a,hz){
  const u=ms>5000n?ms-5000n:0n,L=17000n,f=u%L
  const p=target(u/L,c,s),q=target(u/L+1n,c,s)
  const v=(p*L**3n+(q-p)*(3n*L*f*f-2n*f**3n))*BigInt(a)/(100n*L**3n)
  return (ms+v)*BigInt(hz)/1000n
}
for(const c of [0,1,63])for(const seed of [0,71,4294967295]){
  let last=0n
  for(let i=0n;i<100000n;i++){
    const t=driver.sample(i,c,seed,100,1000)
    assert(t>=last&&t<=last+2n)
    last=t
    if(i%127n===0n)assert.equal(t,tick(i,c,seed,100,1000))
  }
}
const times=[0,4999,5000,5001,21999,22000,22001,30000,60000,90000,120000,86400000,3915100000,
  39151000000,1e12,Number.MAX_SAFE_INTEGER,1,1,0]
const tmp=mkdtempSync(join(tmpdir(),'pp-current-'))
const pack=join(tmp,'demo.qfp.gz'),page=join(tmp,'index.html')
function run(args,list=times,code=0){
  const input=join(tmp,'times')
  writeFileSync(input,new Uint8Array(BigUint64Array.from(list,BigInt).buffer))
  const fd=openSync(input,'r')
  try{
    const child=spawnSync(process.env.PLAYER,args.map(String),{stdio:[fd,'pipe','pipe'],
      env:{...process.env,PP_PACK_DIR:tmp,PP_EVENT_LOG:''},timeout:30000,maxBuffer:120000000})
    assert.ifError(child.error)
    assert.equal(child.status,code,String(child.stderr))
    if(code)assert.equal(child.stdout.length,0)
    return child.stdout
  }finally{closeSync(fd)}
}
try{
  if(process.argv[2])copyFileSync(resolve(process.argv[2]),pack)
  else{
    // One static border and a moving spot. Include a reversed clock.
    const words=Uint32Array.from([0x3142464c,4,2,12,2,2,0,0xff204060,3,1,0,5,4,2,
      0xff102080,1,2,20,22,24,1720,1722,1722,1724,
      0xfff0a520,0,3,31,33,35,37,0,1,1,2,2,3])
    writeFileSync(pack,gzipSync(new Uint8Array(words.buffer)))
  }
  const bytes=gunzipSync(readFileSync(pack))
  const p=await openProgram(file('../../experiments/living/lifeblood/life.wasm'),bytes)
  const {width:w,height:h,hz,clockCount:clocks}=p
  const words=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
  const ref=Buffer.from(p.draw(0))
  for(const [s,a,day] of [[71,0,0],[0,100,120],[71,60,86400],[4294967295,38,3600]]){
    const rgba=run(['--flow-stream','demo',times.length,s,a,day])
    for(const [j,time] of times.entries()){
      const ms=BigInt(time)
      const ratios=Array.from({length:clocks},(_,i)=>{
        const at=8+3*i,d=BigInt(words[at])
        const t=tick(ms,i,s,a,hz)
        assert.equal(t,driver.sample(ms,i,s,a,hz))
        const n=(t*BigInt(words[at+1])+BigInt(words[at+2]))%d
        assert.equal(phase(ms,i,s,a,hz,Number(d),words[at+1],words[at+2],live),Number(n))
        return [n,d]
      })
      const slot=day?Math.floor(time%(day*1000)*1024/(day*1000)):0
      const palette=p.palette.map(ink=>driver.ink(ink,slot)>>>0)
      const expected=Buffer.from(p.drawPhases(ratios,palette))
      if(!expected.equals(rgba.subarray(j*w*h*4,(j+1)*w*h*4)))throw Error('pixel mismatch at '+time)
      if(!a&&!day)assert(expected.equals(Buffer.from(p.draw(ms*BigInt(hz)/1000n))))
    }
    assert(ref.equals(Buffer.from(p.draw(0))))
  }
  const zeros=Array.from({length:clocks},()=>[0,1])
  for(const bad of [[],[...p.palette,1],p.palette.map(()=>0)])assert.throws(()=>p.drawPhases(zeros,bad))
  for(const args of [[-1,70],[0,101],[0,60,1],[0,60,86401]])
    run(['--flow-stream','demo',1,...args],[0],2)
  run(['--flow-stream','demo',2,1,70],[0,2**53],2)
  execFileSync(process.execPath,[fileURLToPath(new URL('edition.mjs',import.meta.url)),pack,page])
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const tab=await browser.newPage({offline:true,reducedMotion:'reduce',viewport:{width:390,height:820}})
    tab.setDefaultTimeout(5000)
    const errors=[]
    tab.on('pageerror',e=>errors.push(e.message))
    await tab.goto(pathToFileURL(page).href)
    await tab.waitForSelector('main')
    const get=id=>tab.locator('#'+id)
    const pixels=async()=>Buffer.from(await get('water').evaluate(c=>{
      const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      return new Uint8Array(a.buffer).toBase64()
    }),'base64')
    assert((await pixels()).equals(ref))
    await get('light').selectOption('120')
    await get('day').evaluate(el=>{el.value='60000';el.dispatchEvent(new Event('input'))})
    await get('later').click()
    const moment=45*86400000+60000
    const saved=await pixels()
    assert(saved.equals(run(['--flow-stream','demo',1,71,60,120],[moment])))
    const save=tab.waitForEvent('download')
    await get('save').click()
    const f=await (await save).path()
    const state=JSON.parse(readFileSync(f))
    assert.equal(state.ms,moment)
    await get('compare').click()
    assert(!(await pixels()).equals(saved))
    await get('start').click()
    await get('file').setInputFiles(f)
    await tab.waitForFunction(()=>document.querySelector('#time').value.includes('Day 46'))
    assert((await pixels()).equals(saved))
    await get('file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...state,identity:'other'}))})
    await get('warning').waitFor()
    assert((await pixels()).equals(saved))
    assert.equal(state.version,1)
    let isolated
    if(clocks>=2){
      const liveAt=ms=>Array.from({length:clocks},(_,i)=>{
        const at=8+3*i
        return Number((tick(BigInt(ms),i,71,60,hz)*BigInt(words[at+1])+BigInt(words[at+2]))%BigInt(words[at]))
      })
      const expected=nums=>run(['--draw-phases','demo',...nums.flatMap((n,i)=>[n,words[8+i*3]])],[])
      const jump=async t=>get('day').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},t)
      const download=async()=>{
        const event=tab.waitForEvent('download')
        await get('save').click()
        return JSON.parse(readFileSync(await (await event).path()))
      }
      const load=async data=>{
        await get('file').setInputFiles({name:'view.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))})
      }
      await get('light').selectOption('0')
      await get('hold0').click()
      await jump(61234)
      const pinned=liveAt(moment+1234)
      pinned[0]=liveAt(moment)[0]
      assert((await pixels()).equals(expected(pinned)))
      const held=await download()
      assert.equal(held.version,2)
      assert.deepEqual(held.holds,pinned.map((n,i)=>i===0?n:null))
      assert.equal(held.solo,null)
      await get('solo0').click()
      await jump(63234)
      const solo=pinned.slice()
      solo[0]=liveAt(moment+3234)[0]
      assert((await pixels()).equals(expected(solo)))
      assert(await get('hold1').isDisabled())
      await get('solo1').click()
      await jump(65789)
      const other=solo.slice()
      other[1]=liveAt(moment+5789)[1]
      assert((await pixels()).equals(expected(other)))
      isolated=await download()
      assert.equal(isolated.solo,1)
      assert.deepEqual(isolated.frozen,solo)
      await get('release').click()
      assert((await pixels()).equals(expected(liveAt(moment+5789))))
      await load(isolated)
      await tab.waitForSelector('#solo1[aria-pressed=true]')
      assert((await pixels()).equals(expected(other)))
      await get('solo1').click()
      const resumed=liveAt(moment+5789)
      resumed[0]=pinned[0]
      assert((await pixels()).equals(expected(resumed)))
      await load(held)
      await tab.waitForFunction(()=>document.querySelector('#day').value==='61234')
      assert((await pixels()).equals(expected(pinned)))
      for(const delta of [{holds:[]},{holds:[words[8],...held.holds.slice(1)]},
        {holds:[-1,...held.holds.slice(1)]},{holds:[0.5,...held.holds.slice(1)]},
        {frozen:null},{frozen:held.holds},{solo:clocks},{solo:null},{version:1},{version:3}]){
        await get('warning').evaluate(el=>{el.hidden=true})
        await load({...isolated,...delta})
        await get('warning').waitFor()
        assert((await pixels()).equals(expected(pinned)))
        assert.equal(await get('hold0').getAttribute('aria-pressed'),'true')
      }
      for(let i=1;i<clocks;i++)await get('hold'+i).click()
      await jump(60000)
      await get('seed').fill('303')
      await get('seed').press('Enter')
      assert((await pixels()).equals(expected(pinned)))
      await get('light').selectOption('120')
      const night=p.palette.map(ink=>driver.ink(ink,512)>>>0)
      assert((await pixels()).equals(Buffer.from(p.drawPhases(pinned.map((n,i)=>[n,words[8+i*3]]),night))))
      await load(state)
      await tab.waitForFunction(()=>document.querySelector('#release').disabled)
      assert((await pixels()).equals(saved))
      assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    const folder=join(tmp,'web')
    execFileSync(process.execPath,[fileURLToPath(new URL('web.mjs',import.meta.url)),pack,folder])
    const site='https://painting.invalid/'
    let damaged=false
    await tab.route(site+'**',route=>{
      const name=new URL(route.request().url()).pathname.slice(1)||'index.html'
      if(!/^[a-z0-9.-]+$/.test(name)||name.includes('..')||name==='favicon.ico')return route.abort()
      if(damaged&&/\.lf[bd]$/.test(name))return route.fulfill({body:'broken'})
      return route.fulfill({path:join(folder,name)})
    })
    await tab.goto(site+'#'+encodeURIComponent(JSON.stringify(state)))
    await tab.waitForSelector('main')
    assert((await pixels()).equals(saved))
    if(isolated){
      await tab.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.link=s}}}))
      await tab.evaluate(v=>{location.hash=encodeURIComponent(JSON.stringify(v))},isolated)
      await tab.waitForSelector('#solo1[aria-pressed=true]')
      const webPixels=await pixels()
      await get('share').click()
      const link=await tab.evaluate(()=>window.link)
      assert.deepEqual(JSON.parse(decodeURIComponent(new URL(link).hash.slice(1))),isolated)
      await tab.goto(link)
      await tab.reload()
      await tab.waitForSelector('#solo1[aria-pressed=true]')
      assert((await pixels()).equals(webPixels))
      await tab.evaluate(v=>{location.hash=encodeURIComponent(JSON.stringify({...v,solo:-1}))},isolated)
      await get('warning').waitFor()
      assert((await pixels()).equals(webPixels))
    }
    damaged=true
    await tab.reload()
    await tab.waitForFunction(()=>document.querySelector('#warning').textContent.includes('Damaged file'))
    assert(await get('water').isVisible())
    assert(await tab.locator('main').isHidden())
    assert.deepEqual(errors,[])
    assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }finally{await browser.close()}
  console.log('900000 timing steps, 76 native/Wasm frames, palette isolation, offline mobile save/reopen, '+(clocks>=2?'hold/solo native parity and links, ':'')+'damaged inputs passed')
}finally{rmSync(tmp,{recursive:true,force:true})}
