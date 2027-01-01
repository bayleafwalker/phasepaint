// Verify a generated or unpacked kit as a recipient, without network access.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {chromium} from 'playwright'

if(!process.argv[2]) throw Error('Supply the directory containing index.html')
const folder=resolve(process.argv[2])
const cli=fileURLToPath(new URL('../cli.mjs',import.meta.url))
const local=name=>pathToFileURL(join(folder,name)).href
const read=name=>readFileSync(join(folder,name),'utf8')
const home=mkdtempSync(join(tmpdir(),'phasepaint-reopen-'))
function call(action,input) {
  const bytes=execFileSync(process.execPath,[cli,action,'-'],{
    input,env:{...process.env,PHASEPAINT_HOME:home},maxBuffer:8*1024*1024
  })
  return JSON.parse(bytes)
}

async function checkPages(browser) {
  const page=await browser.newPage({offline:true,reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  page.on('requestfailed',req=>errors.push(req.url().slice(0,150)))
  page.on('request',req=>{
    if(!['file:','data:','blob:'].includes(new URL(req.url()).protocol)) errors.push(req.url().slice(0,150))
  })
  await page.goto(local('index.html'))
  await page.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
  const refs=await page.locator('a').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href')))
  for(const name of new Set(refs)) {
    if(name.startsWith('#')) assert.equal(await page.locator(name).count(),1)
    else {
      assert.match(name,/^[a-z-]+(?:\.bundle)?\.(?:html|json|png|webp)$/)
      assert.ok(readFileSync(join(folder,name)).length,name)
    }
  }
  for(const width of [1280,768,375,320]) {
    await page.setViewportSize({width,height:900})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout at '+width)
    if(process.env.STUDIO_SHOTS)
      await page.screenshot({path:join(process.env.STUDIO_SHOTS,width+'.png'),fullPage:true})
  }
  assert.equal(await page.locator('img.loop:visible').count(),0)
  await page.locator('#motion').check()
  assert.equal(await page.locator('img.loop:visible').count(),2)
  for(const project of ['reach','aava','timing','retry']) {
    await page.locator('#'+project+' .launch').click()
    assert.equal(page.url(),local(project+'.html'))
    const painting=['reach','aava'].includes(project)
    await page.locator(painting?'canvas':'svg').first().waitFor()
    if(painting) {
      const {width,height}=await page.locator('canvas').evaluate(canvas=>({width:canvas.width,height:canvas.height}))
      assert.deepEqual([width,height],project==='reach'?[224,126]:[160,90])
      await page.locator('#toggle').click()
      assert.equal(await page.locator('#toggle').textContent(),'Pause')
      await page.locator('#toggle').click()
    } else if(project==='retry') {
      const inbox=page.locator('#view [data-id="line"]')
      assert.match(await inbox.textContent(),/57/)
      await page.locator('#snapshot').selectOption('valid')
      assert.match(await inbox.textContent(),/0/)
      await page.locator('#snapshot').selectOption('missing')
      assert.match(await inbox.textContent(),/Unavailable/)
      await page.getByRole('button',{name:'First attempt'}).click()
      assert.equal(await page.locator('#view [data-id="return"]').count(),0)
    }
    await page.goto(local('index.html'))
    const restored=call('open',read(project+'.bundle.json'))
    const review=call('review',JSON.stringify({project}))
    assert.equal(review.digest,restored.digest)
    assert.equal(review.revision,project==='timing'?1:2)
    if(['aava','retry'].includes(project)) assert.ok(review.review.verification.ok)
    console.log(project+' opened offline and resumed at r'+restored.revision+' · '+restored.digest)
  }
  assert.deepEqual(errors,[])
}

try {
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try { await checkPages(browser) } finally { await browser.close() }
} finally {
  rmSync(home,{recursive:true,force:true})
}
