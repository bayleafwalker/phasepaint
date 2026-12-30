// Observe the first captured browser surface matching native output after
// losing the paused picture. This includes capture and IPC, not scanout.
import {chromium} from 'playwright'
import sharp from 'sharp'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {fixtures} from './portable-check.mjs'
import {offline} from './offline.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-resume-'))
const path=name=>join(root,name)
let browser
try{
  fixtures(root)
  browser=await chromium.launch({executablePath:process.env.CHROME})
  console.log(browser.version())
  for(const name of ['qfp1','qfp2','lfb','lfd']){
    const file=path(name+'.pp'),record=path(name+'-97.resume')
    const expected=execFileSync('sdk/native/out/mole',[file,'--request',record])
    assert.equal(expected.length,137*55*4)
    if(process.env.INJECT_PIXEL)expected[0]^=1
    writeFileSync(path('reader.html'),await offline(readFileSync(file),readFileSync(record)))
    const page=await browser.newPage({offline:true,viewport:{width:320,height:240}})
    await page.goto(pathToFileURL(path('reader.html')).href)
    await page.waitForSelector('#controls:enabled',{timeout:5000})
    await page.evaluate(()=>{
      const canvas=document.querySelector('canvas')
      canvas.style.cssText='position:fixed;top:0;left:0;width:137px;height:55px;z-index:10'
      window.release=document.querySelector('#release')
      release.click()
      if(release.textContent!=='Restore renderer')throw Error('Missing paused view')
      canvas.getContext('2d').clearRect(0,0,137,55)
    })
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
    const session=await page.context().newCDPSession(page)
    let target
    const queue=[]
    const capture=()=>queue.length?Promise.resolve(queue.shift()):new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Missing captured frame '+name)),5000)
      target=value=>{target=null;clearTimeout(timer);resolve(value)}
    })
    session.on('Page.screencastFrame',({data,sessionId})=>{
      const received=performance.now()
      session.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
      if(target)target({data,received})
      else if(queue.length<12)queue.push({data,received})
    })
    const pixels=frame=>sharp(Buffer.from(frame.data,'base64')).extract({left:0,top:0,width:137,height:55})
      .ensureAlpha().raw().toBuffer()
    const blank=capture()
    await session.send('Page.startScreencast',{format:'png',everyNthFrame:1})
    assert.ok((await pixels(await blank)).every((v,i)=>v===(i%4===3?255:0)))
    queue.length=0
    const start=performance.now()
    const first=capture()
    await page.evaluate(()=>release.click())
    let frame=await first
    // Browser controls can change before the restored canvas appears.
    for(let i=0;;i++){
      const bytes=await pixels(frame)
      if(bytes.equals(expected))break
      assert.ok(i<10&&bytes.every((v,j)=>v===(j%4===3?255:0)),'Unexpected restored pixels '+name)
      frame=await capture()
    }
    await session.send('Page.stopScreencast')
    await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('second callback'))
    console.log(name,(frame.received-start).toFixed(2)+' ms to captured pixels',await page.textContent('#status'))
    await page.close()
  }
}finally{
  await browser?.close()
  rmSync(root,{recursive:true,force:true})
}
