const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {pathToFileURL} = require('node:url')

async function test(browser, dir) {
  const page = await browser.newPage({offline:true})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(5000)
  async function open(name) {
    await page.goto(pathToFileURL(path.join(dir,name)).href)
    await page.waitForSelector('main')
  }
  async function download(id,name) {
    const done = page.waitForEvent('download')
    await page.click('#'+id)
    const file = path.join(dir,name)
    await (await done).saveAs(file)
    assert.match(await page.innerText('#status'),new RegExp(fs.statSync(file).size+' bytes'))
  }
  async function seek(ms,expected) {
    await page.fill('#time',ms)
    await page.press('#time','Enter')
    assert.equal(await page.inputValue('#scrub'),String(expected))
  }
  async function pixels() {
    return Buffer.from(await page.evaluate(()=>{
      const canvas=document.querySelector('#edit')
      const ctx=canvas.getContext('2d')
      const result=[]
      for(let i=0;i<32;i++){
        document.querySelector('#scrub').value=i
        document.querySelector('#scrub').dispatchEvent(new Event('input'))
        const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data
        for(let j=0;j<rgba.length;j++) if(j%4!==3)result.push(rgba[j])
      }
      return result
    }))
  }
  await open('project.html')
  await seek('3199',31)
  await seek('3200',0)
  await seek('3200000000000000000000000000100',1)
  await page.selectOption('#region','3')
  await page.selectOption('#rate','-1')
  await page.press('#phase','ArrowRight')
  await page.click('#undo')
  assert.equal(await page.inputValue('#phase'),'0')
  await page.press('#phase','ArrowRight')
  await page.selectOption('#region','4')
  await page.getByRole('button',{name:'Rank 2'}).click()
  await page.selectOption('#region','1')
  await page.getByRole('button',{name:'Footage'}).click()
  await page.selectOption('#brush','hold')
  await page.locator('#edit').scrollIntoViewIfNeeded()
  const box=await page.locator('#edit').boundingBox()
  await page.mouse.click(box.x+box.width*.3,box.y+box.height*.5)
  await page.waitForFunction(()=>document.querySelector('#quality').textContent.includes('13 held'))
  await page.selectOption('#region','0')
  await page.getByRole('button',{name:'Bands'}).click()
  const original=await pixels()
  fs.writeFileSync(path.join(dir,'browser.rgb'),original)
  await download('save','revision.html')
  await download('send','loop.html')
  await open('revision.html')
  assert.ok(original.equals(await pixels()))
  await open('loop.html')
  assert.ok(original.equals(await pixels()))
  assert.equal(await page.isVisible('#save'),false)
  assert.ok(await page.evaluate(()=>JSON.parse(document.querySelector('#reel').textContent).regions.every(
    r=>Object.keys(r.options).length===1)))
  assert.deepEqual(errors,[])
}

;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try {await test(browser,process.argv[2])} finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
