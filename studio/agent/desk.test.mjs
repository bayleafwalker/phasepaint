import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright'
import {serve} from './http.mjs'
import {run} from './index.mjs'

// Chromium drops clicks on a sandboxed frame that has just moved. Tests act sooner than people.
const keepInput=['--disable-features=DiscardInputEventsToRecentlyMovedFrames']
// The preview ignores input until its picture has pixels.
const loaded=frame=>frame.evaluate(async img=>{
  while (!img.naturalWidth) await new Promise(requestAnimationFrame)
  // Newer Chromium drops input to a frame for half a second after it moves.
  await new Promise(done => setTimeout(done, 600))
})

async function open(t,example,access='edit') {
  const prior=process.env.PHASEPAINT_HOME
  const root=mkdtempSync(join(tmpdir(),'phasepaint-desk-'))
  process.env.PHASEPAINT_HOME=root
  t.after(() => {
    if (prior===undefined) delete process.env.PHASEPAINT_HOME
    else process.env.PHASEPAINT_HOME=prior
    rmSync(root,{recursive:true,force:true})
  })
  const project=example==='mail' ? 'Sorting-office' : example[0].toUpperCase()+example.slice(1)
  const {revision,digest}=await run('open',{project,example})
  const token=randomBytes(32).toString('base64url')
  const server=serve({project,token,access})
  const paths=[]
  server.on('request',req=>paths.push(req.url))
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:keepInput})

  const page=await browser.newPage({viewport:{width:1280,height:1000}})
  page.setDefaultTimeout(30000)
  const errors=[]
  const calls=[]
  page.on('request',req=>{
    if(req.url().endsWith('/mcp') && req.method()==='POST') {
      const {method,params}=req.postDataJSON()
      if(method==='tools/call') calls.push(params.name)
    }
  })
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
  // Newer Chromium drops input to a frame for half a second after it moves.
  await preview.locator('#report:not(:empty)').waitFor()
  await page.waitForTimeout(600)
  return {project,revision,digest,page,preview,calls}
}

test('painting desk shares a source pixel, stages, reviews, accepts and undoes with an audit trail',async t=>{
  const {project,page,preview}=await open(t,'harbour')
  const frame=preview.locator('#frame')
  await frame.waitFor()
  await loaded(frame)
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
  assert.ok(await page.locator('#verification').isHidden())
  assert.ok(await page.locator('#accept').isEnabled())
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

async function selectProposal(page,id) {
  await page.locator('#work').selectOption(id)
  await page.locator('#layout:not([inert]) iframe').waitFor()
}

test('playback in a read-only desk shares the held time and uses a single pinned source',async t=>{
  const {page,preview,calls}=await open(t,'harbour','read')
  const tide=preview.getByLabel('Exact turn for tide')
  await tide.fill('5/13')
  await tide.press('Enter')
  await preview.locator('input[aria-valuetext="5/13"]').waitFor()
  await preview.getByLabel('Hold tide').check()
  const count=()=>calls.filter(name=>name==='phasepaint_render').length
  const prior=count()
  await preview.locator('#play').click()
  const canvas=preview.locator('#motion')
  await canvas.waitFor()
  assert.equal(await preview.locator('#frame').evaluate(node=>getComputedStyle(node).opacity),'0')
  await preview.locator('input[type="range"]#clock-1:not([aria-valuetext^="0/"])').waitFor()
  await preview.locator('#play').click()
  assert.equal(await tide.inputValue(),'5/13')
  await preview.locator('#play').click()
  await preview.locator('#frame').press('ArrowRight')
  await preview.locator('#share').click()
  await page.locator('#selection').waitFor()
  assert.equal(await preview.locator('#play').innerText(),'Play')
  assert.equal(await tide.inputValue(),'5/13')
  assert.equal(calls.filter(n=>n==='phasepaint_export').length,1)
  assert.equal(count(),prior)
  await preview.locator('#step').click()
  await canvas.waitFor({state:'hidden'})
  assert.equal(await tide.inputValue(),'5/13')
  assert.equal(await preview.locator('#frame').evaluate(node=>getComputedStyle(node).opacity),'1')
})

test('painting checks block acceptance, permit rejection and stay visible on past proposals',async t=>{
  const {project,revision,digest,page}=await open(t,'harbour')
  const edit={project,revision,digest,operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}]}
  const driver={kind:'driver',target:'lamp',clock:'watch'}
  const owner={kind:'owner',pixel:[8,4],phases:{tide:[0,8],watch:[6,8]},visible:'post',includes:['lamp']}
  const stale=await run('edit',{...edit,intent:'Earlier attempt',checks:[driver]})
  const pass=await run('edit',{...edit,intent:'Keep the post in front',checks:[driver,owner]})
  const fail=await run('edit',{...edit,intent:'Keep the old clock',checks:[{...driver,clock:'tide'},owner]})
  await page.reload()
  await page.locator('#reject').waitFor()
  assert.equal(await page.locator('#work').inputValue(),fail.proposal)
  assert.equal(await page.locator('#check-summary').innerText(),'1 of 2 checks failed')
  const failed=page.locator('#checks .failed')
  assert.ok(await failed.isVisible())
  assert.match(await failed.innerText(),/Failed · lamp clock\s+Expected tide, observed watch/)
  assert.match(await page.locator('#checks').innerText(),/post → lamp → water.*\s+tide 0\/8 · watch 6\/8/)
  assert.ok(await page.locator('#accept').isDisabled())
  assert.ok(await page.locator('#reject').isEnabled())
  await page.setViewportSize({width:375,height:815})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.locator('#reason').fill('The proposed clock contradicts the request')
  await page.locator('#reject').click()
  await page.locator('#edit').waitFor()
  assert.ok(await page.locator('#verification').isHidden())
  await selectProposal(page,pass.proposal)
  assert.equal(await page.locator('#check-summary').innerText(),'2 checks passed')
  assert.ok(await page.locator('#accept').isEnabled())
  await page.locator('#reason').fill('Clock and occlusion verified')
  await page.locator('#accept').click()
  await page.locator('#undo').waitFor()
  assert.equal((await run('open',{project})).revision,2)
  for (const [id,label,summary] of [[pass.proposal,'Accepted','2 checks passed'],
    [fail.proposal,'Rejected','1 of 2 checks failed'],[stale.proposal,'Stale','1 check passed']]) {
    await selectProposal(page,id)
    assert.equal(await page.locator('#badge').innerText(),label+' · based on r1')
    assert.equal(await page.locator('#check-summary').innerText(),summary)
    assert.equal(await failed.isVisible(),label==='Rejected')
    assert.ok(await page.locator('#decision').isHidden())
  }
})

test('diagram checks show timing inputs, expected and observed signals, and object fields',async t=>{
  const {project,revision,digest,page,preview}=await open(t,'timing')
  const edit={project,revision,digest,operations:[{id:'path',set:{delay:3}}]}
  const signal={kind:'signal',cue:'recover',state:{delay:3},ms:0,field:'recovery',value:'Retry'}
  const pass=await run('edit',{...edit,intent:'Demonstrate recovery',checks:[signal]})
  const fail=await run('edit',{...edit,intent:'Check the deadline',checks:[{...signal,value:'Idle'},
    {kind:'object',target:'path',field:'text',value:'Critical path'}]})
  await page.locator('#refresh').click()
  await selectProposal(page,fail.proposal)
  assert.match(await page.locator('#checks .failed').innerText(),/recovery\s+Expected Idle, observed Retry\.\s+recover · 0 ms · delay 3/)
  assert.match(await page.locator('#checks').innerText(),/Passed · path · text\s+Expected Critical path, observed Critical path/)
  await page.locator('#checks .failed button').click()
  await preview.locator('#cue option[value="recover"]:checked').waitFor({state:'attached'})
  assert.equal(await preview.locator('#time').inputValue(),'0')
  await page.locator('#checks li').nth(1).locator('button').click()
  await preview.locator('#share').waitFor()
  assert.equal(await preview.locator('#component').inputValue(),'path')
  assert.ok(await page.locator('#accept').isDisabled())
  assert.ok(await page.locator('#reject').isEnabled())
  await selectProposal(page,pass.proposal)
  assert.equal(await page.locator('#check-summary').innerText(),'1 check passed')
  assert.ok(await page.locator('#accept').isEnabled())
  assert.equal((await run('history',{project})).revision,1)
})

test('a reader can inspect light, event and missing layer observations without deciding',async t=>{
  const {project,revision,digest,page,preview}=await open(t,'platform','read')
  const phases={train:[0,8],weather:[0,8]}
  const {proposal}=await run('edit',{project,revision,digest,intent:'Review the waiting room before the train arrives',
    operations:[{op:'set',id:'window-14',field:'intensity',value:0.5}],checks:[
      {kind:'light',target:'window-14',pixel:[14,34],phases,reason:'responds',contributor:'reflection-14'},
      {kind:'event',id:'passing',phases,active:true},
      {kind:'driver',target:'gone',clock:null}
    ]})
  await page.locator('#refresh').click()
  await selectProposal(page,proposal)
  const rows=page.locator('#checks li')
  assert.match(await rows.nth(0).innerText(),/window-14 at 14, 34[\s\S]*reflection-14[\s\S]*off #[a-f\d]+ · on #[a-f\d]+/)
  assert.match(await rows.nth(1).innerText(),/Failed · passing event\s+Expected active, observed inactive/)
  assert.match(await rows.nth(2).innerText(),/gone clock\s+Expected no clock, observed no matching target/)
  await rows.nth(0).locator('button').click()
  await preview.locator('#share').click()
  await page.locator('#selection').waitFor()
  assert.match(await page.locator('#picked').innerText(),/pixel 14, 34 · train 0\/8 · weather 0\/8/)
  assert.match(await page.locator('#evidence').innerText(),/window-14 changes this pixel/)
  await rows.nth(1).locator('button').click()
  await page.locator('#selection').waitFor({state:'hidden'})
  assert.equal(await rows.nth(2).locator('button').count(),0)
  assert.ok(await page.locator('#decision').isHidden())
})

test('a newer check kind in a review remains bounded and inert in the desk',async t=>{
  const {project,revision,digest,page}=await open(t,'harbour')
  const {proposal}=await run('edit',{project,revision,digest,intent:'Check the lamp',
    operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}]})
  await page.route('**/mcp',async route=>{
    if(route.request().postDataJSON().params?.name!=='phasepaint_review') return route.continue()
    const response=await route.fetch(),json=await response.json()
    json.result.structuredContent.review.verification={ok:false,checks:[{ok:false,
      expect:{kind:'future',pixel:'centre',value:'<img src=x>'},actual:{value:'x'.repeat(2048)}}]}
    await route.fulfill({response,json})
  })
  await page.locator('#refresh').click()
  await selectProposal(page,proposal)
  const data=page.locator('#checks details pre')
  assert.ok(await data.isVisible())
  assert.match(await data.innerText(),/Expected[\s\S]*<img src=x>[\s\S]*Observed[\s\S]*…$/)
  assert.ok((await data.innerText()).length<1100)
  assert.equal(await data.locator('img').count(),0)
  assert.ok(await page.locator('#accept').isDisabled())
  assert.ok(await page.locator('#reject').isEnabled())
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
  const {project,page,preview,calls}=await open(t,'mail')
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
  assert.ok(calls.includes('phasepaint_export'))
  assert.ok(!calls.includes('phasepaint_render'),'the embedded diagram should render in the local browser')
})

test('a reader compares alternatives and opens the exact same moment on candidate and base',async t=>{
  const {project,page,preview,revision,digest}=await open(t,'harbour','read')
  const candidates=[]
  const make=async (intent,field,value)=>{
    const {proposal}=await run('edit',{project,revision,digest,intent,operations:[{op:'set',id:'lamp',field,value}],
      checks:[{kind:'driver',target:'lamp',clock:'watch'}]})
    candidates.push({proposal})
  }
  await make('Correct the driver','clock','watch')
  await make('Cool the lamp','color','#fffff0')
  await make('A second watch study','clock','watch')
  const {review}=await run('review',{project,revision,candidates,budget:2})
  await page.locator('#refresh').click()
  await page.locator('#alternatives > summary').click()
  await page.locator('#find-views').click()
  await page.locator('#comparison-map').waitFor()
  assert.match(await page.locator('#comparison-count').innerText(),/3 groups.*4 candidates/)
  assert.match(await page.locator('#comparison-count').innerText(),/#1.*#3/)
  const labels=await page.locator('#comparison-candidate option').allTextContents()
  assert.match(labels[1],/#1.*Correct the driver/)
  assert.match(labels[2],/#2.*Cool the lamp/)
  const tiles=page.locator('#map-wrap button')
  assert.equal(await tiles.count(),4*review.observations.length)
  await tiles.nth(1).click()
  assert.equal(await page.locator('#comparison-candidate').inputValue(),'1')
  assert.equal(await tiles.nth(1).getAttribute('aria-pressed'),'true')
  const {phases}=review.observations[0]
  for(const [index,id] of [[1,candidates[0].proposal],[0,'']]) {
    await page.locator('#comparison-candidate').selectOption(String(index))
    await page.locator('#open-view').click()
    await page.locator('#layout:not([inert]) iframe').waitFor()
    assert.equal(await page.locator('#work').inputValue(),id)
    for (const [clock,p] of Object.entries(phases)) {
      const dial=preview.getByLabel('Exact turn for '+clock)
      await dial.waitFor()
      assert.equal(await dial.inputValue(),p.join('/'))
    }
    assert.ok(await page.locator('#decision').isHidden())
  }
  await page.setViewportSize({width:375,height:815})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const picks=page.locator('#pick-proposals input')
  await picks.nth(1).uncheck()
  assert.ok(await page.locator('#comparison-map').isHidden())
  await page.locator('#find-views').click()
  await page.locator('#comparison-map').waitFor()
  assert.deepEqual(await page.locator('#comparison-candidate option').allTextContents(),
    ['#0 · Current','#1 · Correct the driver','#2 · A second watch study'])
  assert.match(await page.locator('#pick-proposals label').last().textContent(),/^#2/)
  await picks.nth(0).uncheck()
  await picks.nth(2).uncheck()
  assert.ok(await page.locator('#find-views').isDisabled())
  assert.equal((await run('open',{project})).revision,1)
  assert.ok((await run('history',{project})).proposals.every(p=>!p.decision))
})

test('a transferred route shows both endpoints and the receiving cue before a decision',async t=>{
  const {project,page,preview,revision,digest}=await open(t,'mail')
  const {material}=await run('export',{project,target:'hold',format:'material'})
  const {proposal}=await run('edit',{project,revision,digest,mode:'structure',
    intent:'Trace a delivered letter back to review',operations:[{op:'useMaterial',material,
      ids:{hold:'turn'},ports:{worker:'delivered',shelf:'review'},cue:'drain'}]})
  await page.reload()
  await page.locator('#reject').waitFor()
  assert.equal(await page.locator('#work').inputValue(),proposal)
  const changes=await page.locator('#changes').innerText()
  for(const label of ['hold → turn','worker → delivered','shelf → review','drain']) assert.ok(changes.includes(label),changes)
  await preview.locator('[data-id="turn"]').waitFor()
  assert.equal((await run('history',{project})).revision,1)
})

test('trace an occluded lamp from a visible pixel and share the hidden material with the proposal form',async t=>{
  const {project,page,preview}=await open(t,'harbour')
  const frame=preview.locator('#frame')
  await frame.waitFor()
  await loaded(frame)
  const box=await frame.boundingBox()
  await frame.click({position:{x:box.width*2.5/16,y:box.height*4.5/12}})
  await preview.getByText('Find occlusions').click()
  await preview.locator('#visibility').waitFor()
  await preview.locator('#visibility').evaluate(img=>img.decode())
  // The preview has just grown, which also counts as a move.
  await page.waitForTimeout(600)
  assert.match(await preview.locator('#counts').innerText(),/lamp · 8 phase cells/)
  await preview.getByText('View 1 · Behind post').click()
  await preview.getByText(/8, 4 · post over lamp over water/).waitFor()
  await preview.locator('#share').click()
  await page.locator('#selection').waitFor()
  assert.equal(await page.locator('#object').inputValue(),'lamp')
  assert.match(await page.locator('#picked').innerText(),/lamp behind post · r1 · pixel 8, 4 · tide 6\/8/)
  assert.equal(await preview.locator('#layer').inputValue(),'lamp')
  await preview.getByText('View 2 · Visible').click()
  await preview.getByText(/2, 4 · lamp over water/).waitFor()
  await preview.locator('#layer').selectOption('water')
  assert.ok(await preview.locator('#study').isHidden())
  assert.equal((await run('history',{project})).proposals.length,0)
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
  await loaded(frame)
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
