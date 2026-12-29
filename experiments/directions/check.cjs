const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const {mkdtempSync,copyFileSync,rmSync}=require('node:fs')
const {execFileSync}=require('node:child_process')
const root=path.resolve(__dirname,'../..')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME})
 const tmp=mkdtempSync(require('node:os').tmpdir()+'/phase-study-')
 try{
  const p=await b.newPage({reducedMotion:'reduce'})
  const errors=[]
  p.on('pageerror',e=>errors.push(String(e)))
  if(!process.env.LIVE)await p.route('https://paint.test/**',r=>{
    const f=path.resolve(root,'.'+new URL(r.request().url()).pathname)
    return f.startsWith(root+'/')?r.fulfill({path:f,...(f.endsWith('.mjs')?{contentType:'text/javascript'}:{})}):r.abort()
  })
  await p.goto(process.env.LIVE||'https://paint.test/experiments/directions/index.html')
  const ready=async()=>{
    await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('tick '),null,{timeout:10000})
    assert.deepEqual(errors,[])
  }
  async function compare(t){
    const href=await p.locator('#download').getAttribute('href')
    const file=path.resolve(root,'web',href)
    copyFileSync(file,path.join(tmp,'demo.qfp.gz'))
    const ref=execFileSync(process.env.PLAYER,['--seek','demo',String(t)],{env:{...process.env,PP_PACK_DIR:tmp},maxBuffer:6000000})
    const pixels=await p.locator('#view').evaluate(c=>{
      const v=c.getContext('2d').getImageData(0,0,c.width,c.height).data
      let h=0
      for(let i=0;i<v.length;i+=4)h=Math.imul(h^v[i]^(v[i+1]<<8)^(v[i+2]<<16)^(v[i+3]<<24),16777619)
      return h
    })
    let h=0
    for(let i=0;i<ref.length;i+=4)h=Math.imul(h^ref.readInt32LE(i),16777619)
    assert.equal(pixels,h,href+' '+t)
  }
  await ready()
  assert.equal(await p.locator('#next-event').isVisible(),false)
  for(const name of await p.locator('#scene option').evaluateAll(a=>a.map(e=>e.value))){
    await p.selectOption('#scene',name)
    await ready()
    await p.locator('#seek').fill('96')
    await compare(96)
  }
  await p.click('#peak');await ready();await compare(22651945407000)
  assert.equal(await p.locator('#next-event').isVisible(),true)
  await p.click('#next-event')
  const event=Number((await p.locator('#status').textContent()).match(/tick ([\d,]+)/)[1].replaceAll(',',''))
  assert(event>22651945407000)
  await compare(event)
  await p.click('#previous-event')
  const priorEvent=Number((await p.locator('#status').textContent()).match(/tick ([\d,]+)/)[1].replaceAll(',',''))
  assert(priorEvent<event)
  await compare(priorEvent)
  await p.click('#next-event');await compare(event)
  await p.locator('#seek').press('ArrowLeft');await compare(event-1)
  const windows=()=>p.locator('#hcanvas').evaluate(c=>c.toDataURL())
  const start=await windows()
  await p.click('#h-age');assert.notEqual(await windows(),start)
  await p.click('#h-zero');assert.equal(await windows(),start)
  await p.click('#t-find');assert.match(await p.locator('#t-read').textContent(),/15,010/)
  await p.setViewportSize({width:360,height:720})
  assert(await p.evaluate(()=>document.body.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  console.log('Blood browser/native study hashes, late seek, chance, alignment and mobile passed')
 }finally{await b.close();rmSync(tmp,{recursive:true,force:true})}
})()
