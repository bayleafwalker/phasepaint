// Verify a generated or unpacked kit as a recipient, without network access.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {chromium} from 'playwright'
import sharp from 'sharp'
import {compareSkiff,skiffSheet} from './skiff.mjs'

if(!process.argv[2]) throw Error('Supply the directory containing index.html')
const folder=resolve(process.argv[2])
const cli=fileURLToPath(new URL('../cli.mjs',import.meta.url))
const local=name=>pathToFileURL(join(folder,name)).href
const read=name=>readFileSync(join(folder,name),'utf8')
const home=mkdtempSync(join(tmpdir(),'phasepaint-reopen-'))
process.env.PHASEPAINT_HOME=home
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
  const trial=page.locator('#method')
  const caption=()=>page.locator('#status').textContent()
  assert.match(await caption(),/synchronized/)
  await page.locator('#water').press('ArrowRight')
  assert.match(await caption(),/Ninth/)
  await page.locator('#boat').press('End')
  assert.match(await caption(),/Held out/)
  await trial.selectOption('lift')
  assert.match(await caption(),/Still water/)
  assert.ok(await page.locator('#water').isDisabled())
  await trial.selectOption('mask')
  assert.match(await caption(),/White pixels/)
  assert.ok(await page.locator('#boat').isDisabled())
  await trial.selectOption('fit')
  assert.match(await caption(),/Held out/)
  assert.equal(await page.locator('#poses').evaluate(img=>img.style.getPropertyValue('--x')),'-87.5%')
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
  const restored=call('open',read('lamps.bundle.json'))
  assert.equal(restored.revision,1)
  const {candidateViews,review,panels}=JSON.parse(read('lamps.json'))
  const rerun=call('review',JSON.stringify({project:'lamps',target:'lamp',budget:2,
    candidates:candidateViews.slice(1),checks:review.verification.checks.map(v=>v.expect)}))
  assert.deepEqual(rerun.review.observations,review.observations)
  assert.deepEqual(rerun.review.matchingCandidates,[8])
  assert.equal(rerun.review.groups.length,16)
  assert.deepEqual(rerun.panels,panels)
  // Captions can use different system fonts on the recipient's machine.
  // Verify every pixel inside the actual 32 observation panels.
  const decode=bytes=>sharp(bytes).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const recorded=await decode(readFileSync(join(folder,'lamps.png')))
  const recovered=await decode(Buffer.from(rerun.image.data,'base64'))
  const {width,height}=recorded.info
  assert.equal(recovered.info.width,width)
  assert.equal(recovered.info.height,height)
  assert.equal(panels.length,32)
  for(const {rect:[x,y,w,h]} of panels) {
    for(let i=y;i<y+h;i++) {
      const start=(i*width+x)*4
      assert.deepEqual(recovered.data.subarray(start,start+w*4),recorded.data.subarray(start,start+w*4))
    }
  }
  console.log('The 15 pending lamp proposals reopened and regenerated the same two views.')
  for(const project of ['observed','lifted']) {
    const restored=call('open',read(project+'.bundle.json'))
    assert.equal(restored.revision,2)
    const count=await compareSkiff({project},project==='observed')
    console.log(project+' matched all '+count+' complete frames after recovery.')
  }
  const mask=readFileSync(join(folder,'skiff-mask.png'))
  const sheet=await decode(await skiffSheet(mask))
  const stored=await decode(readFileSync(join(folder,'skiff-sheet.png')))
  assert.ok(stored.data.equals(sheet.data),'Reopened skiff observations')
  const requested=call('history',JSON.stringify({project:'lifted'}))
  const {fit,checks,intent,protect}=requested.proposals[0].details
  const original=call('history',JSON.stringify({project:'lifted',action:'branch',
    revision:2,digest:requested.digest,to:1,destination:'still'}))
  const maskCopy=call('generate',JSON.stringify({project:'still',revision:1,digest:original.digest,
    recipe:'lift',brief:intent,lift:{...fit.selection,checks,protect}}))
  assert.equal(maskCopy.requestDigest,fit.requestDigest)
  assert.ok((await decode(mask)).data.equals((await decode(Buffer.from(maskCopy.image.data,'base64'))).data))
  assert.deepEqual(errors,[])
}

try {
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try { await checkPages(browser) } finally { await browser.close() }
} finally {
  rmSync(home,{recursive:true,force:true})
}
