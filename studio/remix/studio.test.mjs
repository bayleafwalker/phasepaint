// One painting through every Studio tool, on the server people run.
import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import {gunzipSync,gzipSync} from 'node:zlib'
import {chromium} from 'playwright'
import {studio} from '../serve.mjs'
import {pack} from '../../experiments/living/bundle.mjs'
import {compileProgram,openPaintingFile,LFB2,magicOf} from '../../experiments/living/lifeblood/painting-file.mjs'

const wasm=await readFile(new URL('../../experiments/living/lifeblood/life.wasm',import.meta.url))
const scene=(width,height,id='large')=>({version:2,id,width,height,clocks:[{id:'walk'}],events:[],layers:[
  {id:'ground',kind:'plate',rect:[0,0,width,height],color:'#223344'},
  {id:'walker',kind:'pose',clock:'walk',rect:[0,0,40,60],color:'#ccddee',path:Array.from({length:6},(_,i)=>[i*30,100])}]})
const painting=(w,h)=>({name:'large.phasepaint',mimeType:'application/octet-stream',buffer:gzipSync(compileProgram(scene(w,h),{hz:12}))})
let browser,server,base
before(async()=>{
  server=studio();server.listen(0,'127.0.0.1');await once(server,'listening')
  base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({executablePath:process.env.CHROME})
})
after(async()=>{await browser?.close();server?.close()})
async function visit(t,path,options){
  const context=await browser.newContext({viewport:{width:1280,height:850},...options})
  t.after(()=>context.close())
  const errors=[]
  context.on('page',p=>{p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message))})
  const page=await context.newPage()
  await page.goto(base+path)
  return {page,context,errors}
}
const text=(p,id)=>p.locator('#'+id).textContent()
const shot=p=>p.locator('canvas').first().evaluate(c=>c.toDataURL())
const paint=(p,colour)=>p.locator('#color').evaluate((c,v)=>{c.value=v;c.dispatchEvent(new Event('change'))},colour)
const editorReady=p=>p.waitForFunction(()=>document.querySelector('#edit-status').textContent.match(/saved edits|Recovered|Local/))
const saved=p=>p.waitForFunction(()=>document.querySelector('#edit-status').textContent.startsWith('Saved edits'))
async function download(page,id){
  const wait=page.waitForEvent('download')
  await page.click('#'+id)
  const file=await wait
  return {name:file.suggestedFilename(),bytes:await readFile(await file.path())}
}
const all={concurrency:4}

test('Studio',all,async t=>{
  await Promise.all([
  t.test('the editor opens large layered paintings and exports them',async t=>{
    const {page,errors}=await visit(t,'/experiments/living/')
    await page.waitForFunction(()=>document.querySelector('#scene').value==='last-ferry')
    for(const [w,h] of [[1720,720],[1920,1080],[1080,1920]]){
      await page.setInputFiles('#load',{name:'a.living',mimeType:'application/json',buffer:Buffer.from(await pack(scene(w,h)))})
      await page.waitForFunction(w=>document.querySelector('canvas').width===w,w)
      assert.equal(await text(page,'notice'),'')
    }
    const {name,bytes}=await download(page,'export')
    assert.equal(name,'large.phasepaint')
    assert.deepEqual(new Uint8Array(gunzipSync(bytes)),compileProgram(scene(1080,1920)))
    await page.setInputFiles('#load',{name,mimeType:'',buffer:bytes})
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('finished painting'))
    await page.setInputFiles('#load',{name:'plain.json',mimeType:'',buffer:Buffer.from(JSON.stringify(scene(220,200,'plain')))})
    await page.waitForFunction(()=>document.querySelector('canvas').height===200)
    assert.deepEqual(errors,[])
  }),
  t.test('edits survive a reload, undo from the keyboard and warn when unsaved',async t=>{
    const {page,errors}=await visit(t,'/experiments/living/?scene=glasswater')
    await editorReady(page)
    const original=await shot(page)
    await page.selectOption('#layer','gate-0')
    await paint(page,'#eeaa88');await saved(page)
    const edited=await shot(page)
    assert.notEqual(edited,original)
    await page.reload()
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('saved edits are back'))
    assert.equal(await shot(page),edited)
    await page.locator('h1').click()
    await page.keyboard.press('Control+z')
    assert.equal(await shot(page),original)
    await page.keyboard.press('Control+Shift+z')
    assert.equal(await shot(page),edited)
    await saved(page)
    await page.evaluate(()=>{document.querySelector('#recovery').open=true})
    await page.uncheck('#auto-edits')
    await page.selectOption('#layer','gate-0')
    await paint(page,'#112233')
    let warned=0
    page.on('dialog',d=>{warned++;assert.equal(d.type(),'beforeunload');d.accept()})
    await page.reload()
    assert.equal(warned,1)
    await editorReady(page)
    assert.equal(await shot(page),original,'autosave stays off once turned off')
    assert.deepEqual(errors,[])
  }),
  t.test('a second tab says when it can no longer save',async t=>{
    const {page,context,errors}=await visit(t,'/experiments/living/?scene=north-mole')
    await editorReady(page)
    const other=await context.newPage()
    await other.goto(base+'/experiments/living/?scene=north-mole')
    await editorReady(other)
    await paint(page,'#123456');await saved(page)
    await paint(other,'#654321')
    await other.waitForFunction(()=>document.querySelector('#notice').textContent.startsWith('Your edits are no longer being saved'))
    assert.deepEqual(errors,[])
  }),
  t.test('one painting travels editor, Joints, editor, Light desk and Remix',async t=>{
    const {page,context,errors}=await visit(t,'/experiments/living/?scene=north-mole')
    await editorReady(page)
    const go=async(from,button,path)=>{
      const wait=context.waitForEvent('page')
      await from.click('#'+button)
      const next=await wait
      await next.waitForURL(u=>u.pathname===path&&!u.search)
      return next
    }
    const joints=await go(page,'to-joints','/experiments/living/rig/')
    await joints.waitForFunction(()=>document.querySelector('#name').textContent==='north-mole')
    const editor=await go(joints,'to-editor','/experiments/living/')
    await editor.waitForFunction(()=>document.querySelector('#scene').options.length===1&&document.querySelector('#scene').value==='north-mole')
    const light=await go(editor,'to-light','/studio/light/')
    await light.waitForFunction(()=>document.querySelector('#scene').value==='custom')
    assert.equal(await text(light,'message'),'')
    const remix=await go(light,'to-remix','/studio/remix/')
    await remix.waitForFunction(()=>document.querySelector('#size').textContent==='96 × 48')
    assert.equal(await remix.locator('#share').isDisabled(),false)
    await remix.waitForURL(/#n=.*d=/)
    for(const p of [page,joints,light,remix])assert.equal(await p.locator('.studio-bar a').count(),6)
    await remix.reload()
    await remix.waitForFunction(()=>document.querySelector('#size').textContent==='96 × 48')
    assert.deepEqual(errors,[])
  }),
  t.test('the Light desk lights a large painting and undoes from the keyboard',async t=>{
    const {page,errors}=await visit(t,'/studio/light/')
    await page.waitForSelector('canvas')
    await page.setInputFiles('#file',painting(900,960))
    await page.waitForFunction(()=>document.querySelector('canvas').width===900)
    const before=await shot(page)
    await page.locator('#exposure').fill('2');await page.locator('#exposure').press('Tab')
    assert.notEqual(await shot(page),before)
    await page.locator('h1').click();await page.keyboard.press('Control+z')
    assert.equal(await shot(page),before)
    const {name,bytes}=await download(page,'bake')
    assert.equal(name,'lit.phasepaint')
    assert.equal(magicOf(new Uint8Array(gunzipSync(bytes))),LFB2)
    assert.deepEqual(errors,[])
  }),
  t.test('the player opens every format and keeps its errors on screen',async t=>{
    const {page,errors}=await visit(t,'/web/')
    const open=f=>page.setInputFiles('input[type=file]',f)
    await page.waitForSelector('canvas')
    await open({name:'bad.phasepaint',mimeType:'',buffer:Buffer.from('nonsense')})
    await page.waitForFunction(()=>document.querySelector('#error').textContent)
    await page.waitForTimeout(1500)
    assert.match(await text(page,'error'),/not a Phasepaint painting/)
    assert.match(await page.locator('output').textContent(),/draws\/s/,'the old painting keeps playing')
    for(const [f,w,h] of [[painting(900,960),900,960],['experiments/living/ferry/last-ferry.qfp.gz',160,80],['blood-native/packs/demo.qfp.gz',1720,720]]){
      await open(f)
      await page.waitForFunction(([w,h])=>{const c=document.querySelector('canvas');return c.width===w&&c.height===h},[w,h])
      assert.equal(await text(page,'error'),'')
    }
    await open(painting(900,960))
    await page.waitForFunction(()=>document.querySelector('canvas').width===900)
    const first=await shot(page)
    await page.waitForFunction(old=>document.querySelector('canvas').toDataURL()!==old,first)
    assert.deepEqual(errors,[])
  }),
  t.test('a remix is shared by link and saved as a playable painting',async t=>{
    const {page,errors}=await visit(t,'/studio/remix/',{reducedMotion:'reduce'})
    await page.waitForFunction(()=>document.querySelector('#size').textContent==='160 × 80')
    const before=await shot(page)
    await page.locator('#hue').fill('90')
    await page.locator('#swatches input').nth(2).fill('#ff0000')
    await page.locator('#speeds select').first().selectOption('5')
    await page.click('#shapes [value=portrait]')
    await page.locator('#position').fill('250')
    await page.waitForFunction(()=>document.querySelector('#size').textContent==='45 × 80')
    const after=await shot(page)
    assert.notEqual(after,before)
    await page.waitForURL(/f=portrait\.250/)
    const copy=await (await page.context().newPage())
    await copy.emulateMedia({reducedMotion:'reduce'})
    await copy.goto(page.url())
    await copy.waitForFunction(()=>document.querySelector('#size').textContent==='45 × 80')
    assert.equal(await shot(copy),after)
    const {name,bytes}=await download(page,'save')
    assert.equal(name,'last-ferry-remix.phasepaint')
    const art=await openPaintingFile(wasm,new Uint8Array(gunzipSync(bytes)))
    const shown=await page.locator('canvas').evaluate(c=>[...c.getContext('2d').getImageData(0,0,c.width,c.height).data])
    assert.deepEqual([...art.draw(0)],shown)
    const poster=await download(page,'poster')
    assert.equal(poster.bytes.readUInt32BE(16),45*36)
    await copy.goto(base+'/studio/remix/#p=last-ferry&h=oops')
    await copy.reload()
    await copy.waitForFunction(()=>document.querySelector('#notice').textContent.includes('damaged'))
    assert.equal(await text(copy,'size'),'160 × 80')
    assert.deepEqual(errors,[])
  }),
  t.test('a small painting of your own fits in a link and a large one does not',async t=>{
    const {page,context,errors}=await visit(t,'/studio/remix/',{reducedMotion:'reduce'})
    await page.setInputFiles('#file',{...painting(200,170),name:'My walk.phasepaint'})
    await page.waitForFunction(()=>document.querySelector('#size').textContent==='200 × 170')
    await page.locator('#hue').fill('60')
    await page.waitForURL(/d=.*h=60/)
    assert.equal(await page.locator('#share').isDisabled(),false)
    const copy=await context.newPage()
    await copy.emulateMedia({reducedMotion:'reduce'})
    await copy.goto(page.url())
    await copy.waitForFunction(()=>document.querySelector('#size').textContent==='200 × 170')
    assert.equal(await shot(copy),await shot(page))
    assert.equal((await download(copy,'save')).name,'My-walk-remix.phasepaint')
    await copy.goto(base+'/studio/remix/#n=x&d=abcd');await copy.reload()
    await copy.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Showing Last Ferry instead'))
    // Noise does not compress, so this one cannot fit.
    const noisy=scene(300,300,'noisy')
    noisy.clocks=[];noisy.layers=[noisy.layers[0],...Array.from({length:60},(_,i)=>({id:'n'+i,kind:'mask',rect:[0,i*5,300,5],color:'#aabbcc',
      coverage:Buffer.from(Uint8Array.from({length:1500},(_,j)=>Math.imul(i*1500+j+1,2654435761)>>>17&1?255:0)).toString('base64')}))]
    await page.setInputFiles('#file',{name:'noisy.phasepaint',mimeType:'',buffer:gzipSync(compileProgram(noisy,{hz:12}))})
    await page.waitForFunction(()=>document.querySelector('#size').textContent==='300 × 300')
    assert.equal(await page.locator('#share').isDisabled(),true)
    assert.deepEqual(errors,[])
  }),
  t.test('clock speeds can be set, kept, saved and opened again',async t=>{
    const {page,context,errors}=await visit(t,'/experiments/living/?scene=north-mole')
    await editorReady(page)
    assert.equal(await page.inputValue('#seconds'),'5')
    await page.fill('#seconds','7.5');await page.press('#seconds','Enter')
    await page.waitForFunction(()=>document.querySelector('#seconds').value==='15/2')
    await page.fill('#offset','1/4');await page.press('#offset','Enter')
    await page.waitForFunction(()=>document.querySelector('#ratio').textContent.startsWith('1/4')||document.querySelector('#source').textContent.includes('15/2 s'))
    for(const [value,reason] of [['0','above zero'],['fast','Use a number']]){
      await page.fill('#seconds',value);await page.press('#seconds','Enter')
      await page.waitForFunction(r=>document.querySelector('#notice').textContent.includes(r),reason)
    }
    await page.reload();await editorReady(page)
    assert.equal(await page.inputValue('#seconds'),'15/2')
    const {name,bytes}=await download(page,'save')
    assert.equal(name,'north-mole.scene.json')
    const {scene:kept,drivers}=JSON.parse(bytes)
    assert.deepEqual(drivers[0],{id:'turn',seconds:[15,2],offset:[1,4]})
    const made=await download(page,'export')
    assert.deepEqual(new Uint8Array(gunzipSync(made.bytes)),compileProgram(kept,{drivers}))
    await page.click('#own-speed')
    assert.equal(await page.inputValue('#seconds'),'5')
    assert.equal(await page.locator('#own-speed').isVisible(),false)
    await page.setInputFiles('#load',{name,mimeType:'application/json',buffer:bytes})
    await page.waitForFunction(()=>document.querySelector('#seconds').value==='15/2')
    assert.deepEqual(errors,[])
  }),
  t.test('only a page on this computer can hand a painting over',async t=>{
    const {page,context,errors}=await visit(t,'/studio/remix/',{reducedMotion:'reduce'})
    const bytes=[...painting(200,170).buffer]
    const give=async origin=>{
      await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<title>sender</title>'}))
      const from=await context.newPage()
      await from.goto(origin+'/')
      const wait=context.waitForEvent('page')
      await from.evaluate(([url,bytes])=>{
        const tab=window.open(url,'_blank')
        addEventListener('message',e=>{if(e.source===tab){window.ready=true;tab.postMessage({phasepaint:'painting',name:'Handed over',bytes:Uint8Array.from(bytes)},'*')}})
      },[base+'/studio/remix/?from=window',bytes])
      const to=await wait
      await from.waitForFunction(()=>window.ready)
      return to
    }
    const good=await give('http://127.0.0.1:45671')
    await good.waitForFunction(()=>document.querySelector('#size').textContent==='200 × 170')
    const bad=await give('http://outside.test')
    await bad.waitForTimeout(800)
    assert.equal(await text(bad,'size'),'')
    assert.deepEqual(errors,[])
  }),
  t.test('ambient follows the clock, the weather and a shared location',async t=>{
    const {page,context,errors}=await visit(t,'/studio/ambient/?time=12:00',{reducedMotion:'reduce',
      geolocation:{latitude:60.16952,longitude:24.93545},permissions:['geolocation']})
    const asked=[]
    await context.route('https://api.open-meteo.com/**',r=>{asked.push(r.request().url());return r.fulfill({json:{current:{weather_code:73}},headers:{'access-control-allow-origin':'*'}})})
    await page.waitForFunction(()=>document.querySelector('#time').textContent==='12:00')
    const noon=await shot(page)
    assert.deepEqual(asked,[],'nothing is sent until asked')
    await page.selectOption('#weather','local')
    await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('snow'))
    assert.deepEqual(asked,['https://api.open-meteo.com/v1/forecast?latitude=60.2&longitude=24.9&current=weather_code'])
    await page.goto(base+'/studio/ambient/?time=23:30&weather=rain&clean')
    await page.waitForFunction(()=>document.querySelector('#time').textContent==='23:30')
    assert.notEqual(await shot(page),noon)
    assert.equal(await page.locator('#panel').evaluate(e=>getComputedStyle(e).pointerEvents),'none')
    assert.deepEqual(errors,[])
  }),
  t.test('ambient keeps a painting lit in the Light desk',async t=>{
    const {page,context,errors}=await visit(t,'/studio/light/',{reducedMotion:'reduce'})
    await page.waitForSelector('main:not([hidden])')
    await page.setInputFiles('#file',painting(220,200))
    await page.waitForFunction(()=>document.querySelector('canvas')?.width===220)
    await page.locator('#exposure').fill('1');await page.locator('#exposure').press('Tab')
    const wait=context.waitForEvent('page')
    await page.click('#to-ambient')
    const ambient=await wait
    await ambient.waitForLoadState('domcontentloaded')
    await ambient.waitForFunction(()=>document.querySelector('canvas')?.width===220&&document.querySelector('#scene').value==='own')
    // It shows first and is kept a moment later. Leaving before that loses it.
    await ambient.waitForFunction(()=>localStorage.getItem('phasepaint.ambient.scene')==='own')
    const look=async()=>{await ambient.waitForFunction(()=>document.querySelector('canvas')?.width===220&&document.querySelector('#time').textContent==='12:00');return shot(ambient)}
    await ambient.goto(base+'/studio/ambient/?time=12:00')
    const lit=await look()
    assert.equal(await text(ambient,'notice'),'')
    // The same painting without its lighting is darker, so the lighting came along.
    await ambient.setInputFiles('#file',painting(220,200))
    await ambient.waitForFunction(was=>document.querySelector('canvas').toDataURL()!==was,lit)
    await ambient.setInputFiles('#file',[painting(300,200),{name:'wrong.light.json',mimeType:'application/json',buffer:Buffer.from('{}')}])
    await ambient.waitForFunction(()=>document.querySelector('#notice').textContent.includes('another painting'))
    for(const id of ['last-ferry','glasswater']){
      await ambient.selectOption('#scene',id)
      await ambient.waitForFunction(()=>document.querySelector('canvas')?.width!==220)
      const noon=await shot(ambient)
      await ambient.goto(base+'/studio/ambient/?time=00:30&scene='+id)
      await ambient.waitForFunction(()=>document.querySelector('#time').textContent==='00:30')
      assert.notEqual(await shot(ambient),noon,id+' follows the hour')
      await ambient.goto(base+'/studio/ambient/?time=12:00')
      await ambient.waitForFunction(id=>document.querySelector('#scene').value===id&&document.querySelector('#time').textContent==='12:00',id)
      if(id==='last-ferry'){await ambient.selectOption('#scene','own');await look()}
    }
    assert.deepEqual(errors,[])
  }),
  t.test('huge paintings open in Remix, the Light desk and Ambient',async t=>{
    const {page,context,errors}=await visit(t,'/studio/remix/')
    await page.waitForFunction(()=>document.querySelector('canvas').width===160)
    await page.setInputFiles('#file',painting(200000,900))
    await page.waitForFunction(()=>document.querySelector('#size').textContent==='200000 × 900, shown at 4096 × 18')
    // A square crop is small enough to show and save at its own size.
    await page.locator('#shapes button[value=square]').click()
    await page.waitForFunction(()=>document.querySelector('canvas').width===900&&document.querySelector('canvas').height===900)
    const {bytes}=await download(page,'save')
    const saved=await openPaintingFile(wasm,new Uint8Array(gunzipSync(bytes)))
    assert.deepEqual([saved.width,saved.height],[900,900])
    await page.goto(base+'/studio/light/')
    await page.waitForSelector('main:not([hidden])')
    await page.setInputFiles('#file',painting(60000,60000))
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('60000 × 60000, shown at 2048 × 2048'))
    const wait=context.waitForEvent('page')
    await page.click('#to-ambient')
    const ambient=await wait
    await ambient.waitForFunction(()=>document.querySelector('canvas')?.width===2048&&document.querySelector('#scene').value==='own')
    assert.equal(await text(ambient,'notice'),'')
    assert.deepEqual(errors,[])
  }),
  t.test('take and transition tools follow an edited painting and a huge one',async t=>{
    const {page,errors}=await visit(t,'/experiments/living/')
    await editorReady(page)
    const busiest=async()=>{
      await page.click('#peak')
      await page.waitForFunction(()=>/^1 \/ /.test(document.querySelector('#delta').textContent)&&!document.querySelector('#peak').disabled)
      return [await page.locator('#tick').inputValue(),(await text(page,'delta')).split(' · ')[0]]
    }
    assert.deepEqual(await busiest(),['4320','1 / 1466'])
    // A colour changes no shapes, so the same transition wins in the edited painting.
    await page.selectOption('#layer',{index:4});await paint(page,'#eeaa88');await saved(page)
    assert.deepEqual(await busiest(),['4320','1 / 1466'])
    for(const opened of [null,scene(60000,40000)]){
      if(opened){
        await page.setInputFiles('#load',{name:'a.living',mimeType:'application/json',buffer:Buffer.from(await pack(opened))})
        await page.waitForSelector('#window:not([hidden])')
        // The walker's five steps of 30 pixels, then its return.
        assert.deepEqual(await busiest(),['0','1 / 4800'])
        assert.match(await text(page,'owners'),/Visible · walker/)
      }
      await page.click('#record');await page.waitForTimeout(60)
      await page.click('#next-pose');await page.waitForTimeout(60);await page.click('#record')
      await page.fill('#px','20');await page.fill('#py',opened?'130':'40');await page.click('#trace')
      await page.click('#take-trace')
      assert.match(await text(page,'run-summary'),/^1 \/ \d+ · /)
      assert.equal(await text(page,'notice'),'')
      await page.click('#clear-trace')
    }
    assert.deepEqual(errors,[])
  }),
  t.test('a finger moves the window, and Ctrl with the wheel zooms where it points',async t=>{
    const {page,context,errors}=await visit(t,'/experiments/living/',{hasTouch:true})
    await editorReady(page)
    await page.setInputFiles('#load',{name:'a.living',mimeType:'application/json',buffer:Buffer.from(await pack(scene(60000,40000)))})
    await page.waitForSelector('#window:not([hidden])')
    const canvas=page.locator('canvas'),whole=await text(page,'shown')
    const view=async()=>(await text(page,'shown')).match(/from (\d+), (\d+) · (\d+) × (\d+)/)?.slice(1).map(Number)
    await canvas.scrollIntoViewIfNeeded()
    let box=await canvas.boundingBox()
    const at=(u,v)=>({x:box.x+box.width*u,y:box.y+box.height*v})
    const middle=at(.75,.5)
    await page.mouse.move(middle.x,middle.y)
    await page.keyboard.down('Control')
    for(let i=0;i<4;i++)await page.mouse.wheel(0,-240)
    await page.keyboard.up('Control')
    await page.waitForFunction(was=>document.querySelector('#shown').textContent!==was,whole)
    await page.waitForTimeout(100)
    const near=await view()
    // The pixel under the pointer stays there, though the window changes shape on the page.
    box=await canvas.boundingBox()
    const held=(middle.y-box.y)/box.height
    assert.ok(near[2]<60000)
    assert.ok(Math.abs(near[0]+near[2]*.75-45000)<=near[2]/50,near.join())
    assert.ok(Math.abs(near[1]+near[3]*held-20000)<=near[3]/50,near.join())
    const touch=await context.newCDPSession(page),send=(type,...points)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:points})
    await send('touchStart',at(.7,.5))
    for(const u of [.6,.5,.4])await send('touchMove',at(u,.5))
    await send('touchEnd')
    await page.waitForTimeout(100)
    const after=await view()
    assert.ok(Math.abs(after[0]-near[0]-near[2]*.3)<=near[2]/50,near.join()+' '+after.join())
    assert.deepEqual(after.slice(1),near.slice(1))
    assert.equal(await text(page,'owners'),'')
    assert.deepEqual(errors,[])
  }),
  t.test('the editor shows a huge scene through a window',async t=>{
    const {page,errors}=await visit(t,'/experiments/living/')
    await page.waitForFunction(()=>document.querySelector('#scene').value==='last-ferry')
    assert.equal(await page.locator('#window').isVisible(),false)
    await page.setInputFiles('#load',{name:'a.living',mimeType:'application/json',buffer:Buffer.from(await pack(scene(60000,40000)))})
    await page.waitForSelector('#window:not([hidden])')
    assert.equal(await text(page,'shown'),'60000 × 40000 · 1 of every 56 pixels')
    assert.equal(await page.locator('#wider').isDisabled(),true)
    const whole=await shot(page)
    await page.selectOption('#layer','walker')
    await page.click('#find')
    const found=await shot(page)
    assert.notEqual(found,whole)
    assert.match(await text(page,'shown'),/from 0, \d+ · \d+ × \d+$/)
    // Pick the walker where it stands, then let playback move it on.
    await page.fill('#px','20');await page.fill('#py','130');await page.click('#trace')
    assert.match(await text(page,'owners'),/Visible · walker.*ground/)
    await page.click('#clear-trace')
    await paint(page,'#eeaa88');await saved(page)
    const edited=await shot(page)
    assert.notEqual(edited,found)
    for(const box of ['outline','solo']){await page.check('#'+box);assert.notEqual(await shot(page),edited);await page.uncheck('#'+box)}
    await page.selectOption('#input','walk');await page.click('#next-pose')
    const moved=await shot(page)
    await page.check('#onion');assert.notEqual(await shot(page),moved);await page.uncheck('#onion')
    await page.click('#sync')
    assert.equal(await shot(page),edited)
    await page.click('#undo');assert.equal(await shot(page),found);await page.click('#redo')
    // Drag the painting to the left, and the window moves right without picking.
    await page.click('#wider')
    const from=await page.locator('#shown').textContent(),box=await page.locator('canvas').boundingBox()
    await page.mouse.move(box.x+box.width*.8,box.y+box.height/2);await page.mouse.down()
    await page.mouse.move(box.x+box.width*.3,box.y+box.height/2,{steps:4});await page.mouse.up()
    assert.notEqual(await text(page,'shown'),from)
    assert.equal(await text(page,'owners'),'')
    await page.click('#pin')
    const sheet=await download(page,'crop')
    assert.match(sheet.name,/^large-walker-0-100-0-0\.png$/)
    await page.click('#whole')
    assert.equal(await text(page,'shown'),'60000 × 40000 · 1 of every 56 pixels')
    await page.click('#run');await page.waitForTimeout(300);await page.click('#run')
    const {bytes}=await download(page,'export')
    const made=await openPaintingFile(wasm,new Uint8Array(gunzipSync(bytes)))
    assert.deepEqual([made.width,made.height],[60000,40000])
    await page.selectOption('#scene',{index:0})
    assert.equal(await text(page,'notice'),'')
    assert.deepEqual(errors,[])
  }),
  t.test('every tool fits a phone',async t=>{
    const {page}=await visit(t,'/studio/remix/',{viewport:{width:375,height:780}})
    for(const path of ['/studio/remix/','/studio/ambient/','/studio/light/','/experiments/living/','/experiments/living/rig/']){
      await page.goto(base+path)
      await page.waitForSelector('.studio-bar a')
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path)
    }
  })])
})
