import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {serve} from './http.mjs'
import {run} from './index.mjs'

async function open(t,example,access='edit') {
  const prior=process.env.PHASEPAINT_HOME
  const root=mkdtempSync(join(tmpdir(),'phasepaint-desk-'))
  process.env.PHASEPAINT_HOME=root
  t.after(() => {
    if (prior===undefined) delete process.env.PHASEPAINT_HOME
    else process.env.PHASEPAINT_HOME=prior
    rmSync(root,{recursive:true,force:true})
  })
  const project=example==='mail' ? 'Sorting-office' : example==='platform' ? 'Platform' : 'Harbour'
  const {revision,digest}=await run('open',{project,example})
  const token=randomBytes(32).toString('base64url')
  const server=serve({project,token,access})
  const paths=[]
  server.on('request',req=>paths.push(req.url))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const browser=await chromium.launch({executablePath:process.env.CHROME})

  const page=await browser.newPage({viewport:{width:1280,height:1000}})
  page.setDefaultTimeout(30000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>{
    window.received=[]
    window.addEventListener('message',e=>window.received.push(JSON.stringify(e.data)))
  })
  t.after(async()=>{
    try {
      assert.ok(!paths.some(path=>path.includes(token)))
      assert.ok(!(await page.evaluate(()=>window.received.join(''))).includes(token))
      for(const context of page.frames())
        assert.ok(!(await context.evaluate(()=>window.received.join(''))).includes(token))
      assert.deepEqual(errors,[])
    } finally { await browser.close() }
  })
  await page.goto('http://127.0.0.1:'+server.address().port+'/#'+new URLSearchParams({project,token}))
  const preview=page.frameLocator('iframe')
  await page.locator('#layout:not([inert]) iframe').waitFor()
  assert.equal(new URL(page.url()).hash,'')
  return {project,revision,digest,page,preview}
}

test('painting desk shares a source pixel, stages, reviews, accepts and undoes with an audit trail',async t=>{
  const {project,page,preview}=await open(t,'harbour')
  const frame=preview.locator('#frame')
  await frame.waitFor()
  const box=await frame.boundingBox()
  await frame.click({position:{x:box.width*2.5/16,y:box.height*4.5/12}})
  await preview.locator('#share').click()
  await page.locator('#selection').waitFor()
  assert.equal(await page.locator('#object').inputValue(),'lamp')
  await page.locator('#field').selectOption('clock')
  await page.locator('#value').selectOption('watch')
  await page.locator('#intent').fill('Bind the lamp to the watch')
  await page.locator('#locks').fill('water, post')
  await page.getByText('Stage proposal').click()
  await page.locator('#accept').waitFor()
  assert.ok(await page.locator('#sheet').isVisible())
  assert.match(await page.locator('#description').innerText(),/48 of 64/)
  await preview.locator('#frame').waitFor()
  await checkLayout(page,preview)
  await page.setViewportSize({width:375,height:815})
  await checkLayout(page,preview)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.locator('#reason').fill('Independent clocks verified')
  await page.locator('#accept').click()
  await page.locator('#undo').waitFor()
  assert.equal((await run('open',{project})).revision,2)
  await page.locator('#reason').fill('Restore the starter')
  await page.locator('#undo').click()
  await page.getByText('Revision 3',{exact:false}).first().waitFor()
  const log=await run('history',{project})
  assert.equal(log.versions[1].note.actor,'artist')
  assert.equal(log.versions[1].note.reason,'Independent clocks verified')
  assert.equal(log.versions[2].note.reason,'Restore the starter')
  await page.reload()
  await page.locator('#undo').waitFor()
  await page.locator('#work').selectOption(log.proposals[0].proposal)
  await page.locator('#sheet').waitFor()
  assert.equal(await page.locator('#accept').isVisible(),false)
})

test('external decisions leave the displayed stale proposal uncommitted',async t=>{
  const {project,revision,digest,page}=await open(t,'harbour')
  const candidate={project,revision,digest,intent:'Independent clock',
    operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}]}
  const a=await run('edit',candidate)
  const b=await run('edit',{...candidate,intent:'Another version'})
  await page.locator('#refresh').click()
  await page.locator('#work').selectOption(a.proposal)
  await page.locator('#accept').waitFor()
  await run('history',{project,revision,digest,proposal:b.proposal,action:'accept'})
  await page.locator('#reason').fill('Reviewed locally')
  await page.locator('#accept').click()
  await page.locator('#status.alert').waitFor()
  assert.match(await page.locator('#status').innerText(),/stale/i)
  await page.locator('#refresh').click()
  await page.getByText(/Stale · based/).waitFor()
  assert.equal(await page.locator('#accept').isVisible(),false)
  assert.equal((await run('history',{project})).proposals[0].decision,null)
})

test('diagram desk shares a route, stages a bounded edit and rejects it',async t=>{
  const {project,page,preview}=await open(t,'mail')
  await preview.locator('#cue').selectOption('retry')
  await preview.locator('#component').selectOption('hold')
  await preview.locator('#share').click()
  await page.locator('#selection').waitFor()
  assert.equal(await page.locator('#object').inputValue(),'hold')
  await page.locator('#field').selectOption('reverse')
  await page.locator('#value').selectOption('true')
  await page.locator('#intent').fill('Return to the worker')
  await page.getByText('Stage proposal').click()
  await page.locator('#reject').waitFor()
  await preview.locator('[data-id="hold"]').waitFor()

  assert.match(await page.locator('#description').innerText(),/hold.*retry/)
  await page.locator('#reason').fill('Keep the original direction')
  await page.locator('#reject').click()
  await page.locator('#edit').waitFor()
  const log=await run('history',{project})
  assert.equal(log.revision,1)
  assert.equal(log.proposals[0].decision.action,'reject')
  assert.equal(log.proposals[0].decision.reason,'Keep the original direction')
})

test('read-only desk exposes no edit or decision controls',async t=>{
  const {page,preview}=await open(t,'harbour','read')
  await preview.locator('#frame').waitFor()
  assert.equal(await page.locator('#edit').isVisible(),false)
  assert.equal(await page.locator('#decision').isVisible(),false)
})

async function checkLayout(page,preview) {
  const panel=preview.locator('main')
  await panel.evaluate(async node=>{
    await node.querySelector('#frame').decode()
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  })
  const content=await panel.boundingBox()
  const frame=await page.locator('iframe').boundingBox()
  assert.ok(Math.abs(frame.height-content.height)<2, JSON.stringify({frame,content}))
  const sheet=await page.locator('#sheet').boundingBox()
  assert.ok(sheet.y>=frame.y+frame.height && sheet.y-frame.y-frame.height<90)
  assert.ok(await page.locator('#sheet').evaluate(img=>img.complete && img.naturalWidth>0))
}

test('inspect a linked reflection, test an unrelated light and edit the emitter',async t=>{
  const {project,page,preview}=await open(t,'platform')
  const frame=preview.locator('#frame')
  await frame.waitFor()
  const box=await frame.boundingBox()
  await frame.click({position:{x:box.width*14.5/96,y:box.height*34.5/54}})
  await preview.locator('#cause').waitFor()
  assert.match(await preview.locator('#links').textContent(),/window-14.*reflection-14.*ground.*0.65/)
  assert.match(await preview.locator('#reading').textContent(),/changes the pixel/)
  await preview.locator('#light').selectOption('window-22')
  await preview.getByText(/No pixel change/).waitFor()
  assert.match(await preview.locator('#reading').textContent(),/does not reach this point/)
  await preview.locator('#light').selectOption('window-14')
  await preview.getByText(/changes the pixel/).waitFor()
  await preview.locator('#share').click()
  await page.locator('#selection').waitFor()
  await preview.locator('#clear').click()
  assert.equal(await preview.locator('#cause').isVisible(),false)
  assert.equal(await page.locator('#field').inputValue(),'attenuation')
  assert.equal(await page.locator('#value').inputValue(),'0.65')
  assert.match(await page.locator('#evidence').innerText(),/window-14 changes this pixel/)
  await page.getByText('Edit source window-14').click()
  assert.equal(await page.locator('#field').inputValue(),'intensity')
  await page.locator('#field').selectOption('unlit')
  assert.equal(await page.locator('#value').inputValue(),'#352c40')
  await page.locator('#field').selectOption('intensity')
  await page.locator('#value').fill('0.4')
  await page.locator('#intent').fill('Dim the window and its reflection')
  await page.getByText('Stage proposal').click()
  await page.locator('#accept').waitFor()
  await frame.waitFor()
  await checkLayout(page,preview)
  await page.setViewportSize({width:375,height:815})
  await checkLayout(page,preview)
  const {proposals}=await run('history',{project})
  assert.deepEqual(proposals[0].details.operations,[{op:'set',id:'window-14',field:'intensity',value:0.4}])
})
