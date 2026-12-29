import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'

const temp=mkdtempSync(join(tmpdir(),'reveal-check-')),file=join(temp,'crossing.html')
const browser=await chromium.launch({executablePath:process.env.CHROME})
try{
  execFileSync(process.execPath,['studio/reveal/build.mjs',file],{stdio:'inherit'})
  const tab=await browser.newPage({offline:true,viewport:{width:1250,height:830}})
  tab.setDefaultTimeout(5000)
  const errors=[]
  tab.on('pageerror',e=>errors.push(e.message))
  const el=id=>tab.locator('#'+id)
  await tab.goto(pathToFileURL(file).href)
  await tab.waitForFunction(()=>document.querySelector('#stack').textContent.includes('egret'))
  assert.match(await el('stack').innerText(),/egret.*lamp/)
  assert.match(await el('stats').innerText(),/5184 phase cells · 74 stack queries/)
  await el('timed').check()
  assert.match(await el('stats').innerText(),/8 pairs · 5184 samples at 144 Hz/)
  assert.equal(await tab.locator('#pairs button').count(),8)
  await tab.locator('#pairs button').filter({hasText:'visit 324'}).click()
  assert.match(await el('stack').innerText(),/egret.*lamp/)
  await el('timed').uncheck()
  await el('cross').click()
  const before=await el('scene').evaluate(c=>c.toDataURL())
  if(process.argv[2])await tab.screenshot({path:process.argv[2]})
  await el('echo').click()
  assert.match(await el('stack').innerText(),/egret-echo.*lamp-echo/)
  await el('cross').click()
  const save=tab.waitForEvent('download')
  await el('save').click()
  const state=readFileSync(await (await save).path())
  await el('scene').press('ArrowLeft')
  assert.match(await el('position').innerText(),/79/)
  await tab.locator('#pairs button').first().click()
  await tab.locator('input[type=range]').first().fill('14')
  for(let i=0;i<6;i++){
    await el('play').click()
    await tab.waitForTimeout(80)
    await el('play').click()
  }
  await el('state').setInputFiles({name:'view.json',mimeType:'application/json',buffer:state})
  await tab.waitForFunction(()=>document.querySelector('#position').textContent.includes('80'))
  assert.equal(await el('scene').evaluate(c=>c.toDataURL()),before)
  await el('file').setInputFiles({name:'bad.gz',mimeType:'application/gzip',buffer:Buffer.from('broken')})
  await tab.waitForFunction(()=>document.querySelector('#status').textContent.length)
  assert.equal(await el('scene').evaluate(c=>c.toDataURL()),before)
  await el('file').setInputFiles(resolve('experiments/living/lifeblood/programs/reed-light.qfp.gz'))
  await tab.waitForFunction(()=>document.querySelector('#scene').width===64)
  await el('state').setInputFiles({name:'old.json',mimeType:'application/json',buffer:state})
  await tab.waitForFunction(()=>document.querySelector('#status').textContent.includes('Invalid view'))
  await el('home').click()
  await tab.waitForFunction(()=>document.querySelector('#scene').width===160)
  await tab.setViewportSize({width:320,height:680})
  assert(await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  assert.deepEqual(errors,[])
  console.log('Offline crossing, mirror, repeated hold/resume, file recovery and mobile passed')
}finally{await browser.close();rmSync(temp,{recursive:true,force:true})}
