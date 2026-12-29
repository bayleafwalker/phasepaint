import {chromium} from 'playwright'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import {standalone,report} from './research.mjs'

const folder=await mkdtemp(join(tmpdir(),'study-'))
const path=join(folder,'review.html')
await standalone(path)
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']})
try{
  const page=await browser.newPage()
  const issues=[]
  page.setDefaultTimeout(5000)
  page.on('pageerror',error=>{issues.push(error.message);console.error(error.message)})
  page.on('request',req=>{if(/^https?:/.test(req.url()))issues.push(req.url())})
  const $=id=>page.locator('#'+id)
  const kit=process.argv[2]
  for(const mode of ['reader','artist',...(kit?['harbour']:[])]){
    await page.goto(pathToFileURL(path).href+'?practice')
    await page.reload()
    await $('mode').selectOption(mode)
    await $('agree').check()
    if(mode==='harbour'){
      await $('kit').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{}')})
      await $('begin').click()
      await page.waitForSelector('#error:not(:empty)')
      await $('kit').setInputFiles(kit)
    }
    await $('begin').click()
    await $('trial').waitFor()
    let count=0
    while(await $('trial').isVisible()){
      if(++count>11)throw Error('Study did not advance')
      if(await $('transport').isVisible()){
        await $('step').click()
        await $('play').click()
        await $('play').click()
      }
      for(const field of await page.locator('#record select').all())await field.selectOption({index:1})
      for(const field of await page.locator('#questions input').all())await field.fill('12')
      await $('notes').fill('Synthetic fixture · '+count)
      if(count===1){
        await page.setViewportSize({width:320,height:740})
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        await page.setViewportSize({width:1100,height:840})
      }
      await $('next').click()
    }
    const waiting=page.waitForEvent('download')
    await $('save').click()
    const file=await (await waiting).path()
    const data=JSON.parse(await readFile(file))
    assert.equal(data.kind,'synthetic')
    assert.equal(data.rows[0].note,'Synthetic fixture · 1')
    assert.equal(data.rows.length,mode==='reader'?6:mode==='artist'?3:JSON.parse(await readFile(kit)).tasks.length)
    const result=await report([file],mode==='harbour'?kit:null)
    assert.equal(result.responses,1)
    assert.equal(JSON.stringify(result).includes('Synthetic fixture'),false)
    console.log(mode,count,'synthetic responses validated')
  }
  assert.deepEqual(issues,[])
}finally{
  await browser.close()
  await rm(folder,{recursive:true})
}
