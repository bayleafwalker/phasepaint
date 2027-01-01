// Open this exercise in the unmodified, already published editors. Each
// context is offline before the first navigation. Keep recordings out of
// the saved drawing and compare actual ink when the rack is held.
import assert from 'node:assert/strict'
import {readFile,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {chromium} from 'playwright'
import {observations} from './study.mjs'
import {openCapture} from '../../host/capture.mjs'

const [, ,presentDir,deskDir,out]=process.argv
if(!out)throw Error('Use node author.mjs PATH_TO_HARBOUR PATH_TO_QUEUE_KIT OUTPUT_DIRECTORY')
const tmp=await mkdtemp(join(resolve(out),'closing-'))
const editor=pathToFileURL(resolve(presentDir,'Editor.html')).href
const desk=pathToFileURL(resolve(deskDir,'Drawing-desk.html')).href
const initial=resolve(deskDir,'Sorting-office.drawing.json')
const example=name=>fileURLToPath(new URL('examples/'+name,import.meta.url))
const project=example('Closing-time.phasepaint.json')
const before=example('Before.queue.json'),after=example('After.queue.json')
const {early,late}=observations()
const browser=await chromium.launch({executablePath:process.env.CHROME||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH})
const network=[],errors=[]
async function open(url){
  const ctx=await browser.newContext({offline:true,reducedMotion:'reduce'})
  ctx.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url())})
  const page=await ctx.newPage()
  page.on('pageerror',err=>errors.push(err.message))
  await page.goto(url)
  return page
}
async function download(page,button,name){
  const saved=page.waitForEvent('download')
  await button.click()
  const file=join(tmp,name)
  await (await saved).saveAs(file)
  return file
}
async function verifyDesk(page,path,rows){
  const recording=openCapture(await readFile(path))
  await page.locator('#capture-file').setInputFiles(path)
  await page.locator('#capture-name').filter({hasText:recording.name}).waitFor()
  const readings=await page.locator('#capture-time').evaluate(input=>{
    const names=['arrived','waiting','busy','delayed','done','dead']
    const result=[]
    for(let ms=0;ms<=+input.max;ms+=+input.step){
      input.valueAsNumber=ms
      input.dispatchEvent(new Event('input',{bubbles:true}))
      result.push(names.map(key=>Number(document.querySelector('#picture [data-readout="'+key+'"]').textContent)))
    }
    return result
  })
  assert.deepEqual(readings,rows.map(row=>row.slice(0,6)))
  await page.locator('#capture-time').fill('10400')
  await page.locator('#capture-file').setInputFiles(project)
  await page.locator('#capture-error').filter({hasText:'Keeping the previous recording'}).waitFor()
  assert.equal(await page.locator('#capture-time').inputValue(),'10400')
}
const textButton=(page,name)=>page.getByRole('button',{name,exact:true}).first()
const pixels=page=>page.locator('main canvas').evaluate(c=>c.toDataURL())
const count=(page,n)=>page.locator('.reading').filter({hasText:new RegExp('· '+n+' waiting$')}).waitFor()

try{
  const sheet=await open(desk)
  await sheet.setInputFiles('#file',initial)
  await sheet.locator('#cues button').filter({hasText:'Try again'}).click()
  await sheet.selectOption('#pick','shelf')
  assert.equal(await sheet.inputValue('#binding'),'delayed')
  await sheet.fill('#text','Due back')
  await verifyDesk(sheet,before,early.samples)
  await verifyDesk(sheet,after,late.samples)
  const saved=await download(sheet,sheet.locator('#save'),'Due-back.drawing.json')
  const drawing=JSON.parse(await readFile(saved))
  const shelf=drawing.cues.find(c=>c.id==='retry').items.find(o=>o.id==='shelf')
  assert.equal(shelf.text,'Due back')
  assert.equal(shelf.binding.signal,'delayed')
  assert.ok(!JSON.stringify(drawing).includes('Two queues'))
  await sheet.context().close()
  const again=await open(desk)
  await again.setInputFiles('#file',saved)
  await again.locator('#cues button').filter({hasText:'Try again'}).click()
  await again.locator('#picture').filter({hasText:'Due back'}).waitFor()
  await verifyDesk(again,after,late.samples)
  await again.context().close()
  console.log('Three desk passes of 171 samples × 6 signals, including a revised drawing')
  const page=await open(editor)
  const edit=async name=>{await page.locator('#inside').click();await textButton(page,name).click()}
  await page.locator('main canvas[data-work=ferry]').waitFor()
  await edit('Open project')
  await page.getByLabel('Open a saved project').setInputFiles(project)
  await textButton(page,'Open 4 slides').click()
  await count(page,18)
  const full=await pixels(page)
  const frames=[]
  for(let i=2;i<=4;i++){
    await page.locator('#next').click()
    await page.locator('#count').filter({hasText:i+' / 4'}).waitFor()
    await count(page,0)
    frames.push(await pixels(page))
  }
  assert.notEqual(full,frames[0])
  assert.equal(frames[0],frames[1])
  assert.equal(frames[1],frames[2])
  await page.goto(editor+'#open')
  for(const [path,n] of [[before,10],[after,11]]){
    await count(page,18)
    await edit('Edit this slide')
    await page.locator('summary').click()
    await page.getByLabel('Open a queue recording').setInputFiles(path)
    await page.locator('details [role=status]').filter({hasText:'18 waiting'}).waitFor()
    await textButton(page,'Preview').click()
    await count(page,18)
    await page.getByLabel('Queue position').fill('101')
    await count(page,n)
    await page.getByLabel('Queue position').fill('100')
  }
  await edit('Edit this slide')
  await page.getByLabel('Heading').fill('Eighteen at ten seconds')
  const file=await download(page,textButton(page,'Offline HTML'),'Closing-time.html')
  await page.context().close()
  const end=await open(pathToFileURL(file).href)
  await count(end,18)
  assert.equal(await end.locator('h1').textContent(),'Eighteen at ten seconds')
  await end.getByLabel('Queue position').fill('101')
  await count(end,11)
  await end.context().close()
  assert.deepEqual(errors,[])
  assert.deepEqual(network,[])
  console.log(browser.version(),'two recordings, four slides, re-bound offline export and zero network requests')
}finally{await browser.close()}
