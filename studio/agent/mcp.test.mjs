import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { reply, dispatch } from './mcp.mjs'
import { performanceAt } from './performance.mjs'
import { prepare,renderValidated } from '../../experiments/living/render.mjs'

function server(t) {
  const home = mkdtempSync(join(tmpdir(), 'phasepaint-mcp-'))
  const child = spawn(process.execPath, [fileURLToPath(new URL('mcp.mjs', import.meta.url))], {
    env: { ...process.env, PHASEPAINT_HOME:home }, stdio:['pipe','pipe','inherit']
  })
  t.after(() => {
    child.stdin.end()
    rmSync(home, {recursive:true, force:true})
  })
  const replies = createInterface({input:child.stdout})[Symbol.asyncIterator]()
  let id = 0
  async function rpc(method, params) {
    const request = {jsonrpc:'2.0', method, params, id:++id}
    child.stdin.write(method === 'broken' ? '{\n' : JSON.stringify(request)+'\n')
    const response = JSON.parse((await replies.next()).value)
    assert.equal(response.id, method === 'broken' ? null : request.id)
    return response
  }
  const call = async (name, args) => (await rpc('tools/call', {name:'phasepaint_'+name, arguments:args})).result
  return {rpc, call, notify:method => child.stdin.write(JSON.stringify({jsonrpc:'2.0',method})+'\n')}
}

test('stdio session exposes the SDK, rejects other resources and recovers after errors', async t => {
  const {rpc, call, notify} = server(t)
  const hello = await rpc('initialize', {protocolVersion:'2025-11-25'})
  assert.equal(hello.result.protocolVersion, '2025-11-25')
  notify('notifications/initialized')
  const { tools } = (await rpc('tools/list')).result
  assert.deepEqual(tools.map(tool => tool.name).sort(),
    'discover edit export generate history inspect open render review'.split(' ').map(key => 'phasepaint_'+key))
  const uri = tools.find(tool => tool.name === 'phasepaint_render')._meta.ui.resourceUri
  assert.equal((await rpc('resources/list')).result.resources[0].uri, uri)
  assert.equal((await rpc('resources/read', {uri:'file:///etc/hosts'})).error.code, -32002)
  assert.equal((await rpc('broken')).error.code, -32700)
  assert.equal((await rpc('tools/call', {name:'toString'})).error.code, -32602)
  assert.equal((await call('open', {project:'../outside'})).isError, true)
  assert.ok((await call('discover', {})).structuredContent)
  const project = 'demo'
  const opened = await call('open', {project,example:'harbour'})
  const result = await call('render', {project})
  assert.equal(result.structuredContent.digest, opened.structuredContent.digest)
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent)
  assert.deepEqual((await call('render', {project,mode:'ownership'})).structuredContent.legend.map(item => item.id),
    ['water','lamp','post'])
  assert.equal(result.content[1].mimeType, 'image/png')
  assert.equal(Buffer.from(result.content[1].data, 'base64').toString('ascii', 1, 4), 'PNG')
})

test('sandboxed preview inspects source pixels, shares a selection and scrubs independent clocks', async t => {
  const {rpc, call} = server(t)
  await rpc('initialize', {protocolVersion:'2025-11-25'})
  const {uri} = (await rpc('resources/list')).result.resources[0]
  const html = (await rpc('resources/read', {uri})).result.contents[0].text
  const project = 'demo'
  const {revision,digest} = (await call('open', {project,example:'harbour'})).structuredContent
  const {proposal} = (await call('edit', {
    project,revision,digest,intent:'Separate lamp from tide',
    operations:[{op:'set',id:'lamp',field:'clock',value:'watch'},
      {op:'set',id:'lamp',field:'path',value:[[0,0],[4,0],[6,0]]}]
  })).structuredContent
  const phases = {watch:[0,8], tide:[0,8]}
  const result = await call('render', {project,proposal,scale:2,phases})
  assert.equal(result._meta.preview.scale, 2)
  const {page,view} = await host(t, rpc, html, result)
  await loaded(view.locator('#frame'))
  // On a busy machine the frame can still be dropping input, so press until it answers.
  for (let tries = 0; tries < 8 && !await view.locator('#share').isVisible(); tries++) {
    await view.locator('#frame').press('ArrowRight')
    await view.locator('#share').waitFor({timeout:1500}).catch(() => {})
  }
  assert.equal(await view.locator('#controls').isVisible(),false)
  assert.equal(await view.getByRole('slider',{name:'watch'}).getAttribute('max'),'2')
  await view.locator('#share').click()
  await page.waitForFunction(() => window.shared)
  const shared = await page.evaluate(() => window.shared)
  assert.deepEqual(shared.structuredContent.pixel, [1,0])
  assert.equal(shared.structuredContent.digest, result.structuredContent.digest)
  assert.equal(shared.content[1].mimeType, 'image/png')
  assert.equal(shared.structuredContent.proposal, proposal)
  assert.equal(shared.structuredContent.candidateDigest, result.structuredContent.candidateDigest)
  await view.getByText('View base').click()
  await view.getByText('Return').click()
  await view.getByText('View base').waitFor()
  assert.deepEqual(shared.structuredContent.phases, phases)
  await view.locator('#frame').press('Escape')
  assert.equal(await view.locator('#mark').isVisible(),false)
  const turn = view.getByLabel('Exact turn for tide')
  await turn.fill('1/0')
  await turn.press('Enter')
  await view.getByText(/positive denominator/).waitFor()
  assert.equal(await turn.inputValue(),'0/8')
  await turn.fill('5/13')
  await turn.press('Enter')
  await view.locator('input[aria-valuetext="5/13"]').waitFor()
  await view.getByLabel('Hold tide').check()
  await view.locator('#step').click()
  await page.waitForFunction(() => window.advanced)
  assert.deepEqual(await page.evaluate(() => window.advanced), {watch:[1,3], tide:[5,13]})
})

test('play the directed train visit locally, hold an exact turn and share pixels from the displayed sample',async t=>{
  const {rpc,call}=server(t)
  const {uri}=(await rpc('resources/list')).result.resources[0]
  const html=(await rpc('resources/read',{uri})).result.contents[0].text
  const project='visit'
  const {revision,digest}=(await call('open',{project,example:'night-train'})).structuredContent
  const {proposal}=(await call('edit',{project,revision,digest,intent:'Lower the room light',
    operations:[{op:'set',id:'waiting-room',field:'intensity',value:0.4}]})).structuredContent
  const result=await call('render',{project,proposal})
  assert.equal(result.structuredContent.timedPreview,true)
  assert.ok(!JSON.stringify(result._meta).includes('layers'))
  const scene=prepare((await call('export',{project,proposal,format:'living'})).structuredContent.source)
  const {page,view}=await host(t,rpc,html,result)
  await view.locator('#play').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.exports),[])
  const app=page.frames()[1]
  // Drive the browser's real controller with known rAF timestamps so a busy
  // machine can neither stretch the visit nor manufacture a passing check.
  await app.evaluate(()=>{
    let id=0
    const callbacks=new Map()
    window.requestAnimationFrame=callback=>{callbacks.set(++id,callback); return id}
    window.cancelAnimationFrame=key=>callbacks.delete(key)
    window.paintAt=stamp=>{
      const current=[...callbacks.values()]
      callbacks.clear()
      for(const draw of current) draw(stamp)
    }
    document.getElementById('play').click()
  })
  await app.waitForFunction(()=>!document.getElementById('motion').hidden,null,{polling:25,timeout:15000})
  const at=async (stamp,phases)=>{
    const sample=await app.evaluate(ms=>{
      window.paintAt(ms)
      const canvas=document.getElementById('motion')
      return {image:canvas.toDataURL(),turns:Object.fromEntries([...document.querySelectorAll('.dial')].map(row=>
        [row.firstElementChild.textContent,row.querySelector('.turn').value.split('/').map(Number)]))}
    },stamp)
    for (const [id,[n,d]] of Object.entries(phases)) {
      const [x,y]=sample.turns[id]
      assert.equal(x*d,n*y,id+' at '+stamp)
    }
    const raw=await sharp(Buffer.from(sample.image.split(',')[1],'base64')).ensureAlpha().raw().toBuffer()
    assert.deepEqual(raw,Buffer.from(renderValidated(scene,phases)))
    return {raw,turns:sample.turns}
  }
  const first=await at(100,performanceAt(scene,0))
  await at(4850,performanceAt(scene,4750))
  await at(5100,performanceAt(scene,5000))
  await app.evaluate(()=>document.querySelector('[aria-label="Hold train"]').click())
  const frozen={...performanceAt(scene,5750),train:[5,12]}
  const last=await at(5850,frozen)
  assert.deepEqual(last.turns.train,[5,12])
  const point=last.raw.findIndex((byte,i)=>first.raw[i]!==byte)>>2
  assert.ok(point>=0)
  const pixel=[point%scene.width,Math.floor(point/scene.width)]
  await app.evaluate(([x,y,w,h])=>{
    const frame=document.getElementById('frame')
    const rect=frame.getBoundingClientRect()
    frame.dispatchEvent(new MouseEvent('click',{clientX:rect.left+(x+.5)/w*rect.width,clientY:rect.top+(y+.5)/h*rect.height}))
  },[...pixel,scene.width,scene.height])
  await app.waitForFunction(()=>!document.getElementById('share').hidden,null,{polling:25,timeout:15000})
  await app.evaluate(()=>document.getElementById('share').click())
  await page.waitForFunction(()=>window.shared)
  const {structuredContent:selection,content}=await page.evaluate(()=>window.shared)
  assert.deepEqual(selection.pixel,pixel)
  assert.deepEqual(selection.phases,last.turns)
  assert.equal(selection.candidateDigest,result.structuredContent.candidateDigest)
  const thumb=await sharp(Buffer.from(content[1].data,'base64')).ensureAlpha().raw().toBuffer()
  assert.equal(thumb.readUInt32BE((32*64+32)*4),last.raw.readUInt32BE(point*4))
  assert.equal(await app.evaluate(()=>document.getElementById('play').textContent),'Play')
  assert.deepEqual(await page.evaluate(()=>window.exports),[{project,proposal,format:'living'}])
  assert.equal(await page.evaluate(()=>window.renders),0)
})

test('a mismatched playback export cannot replace the displayed revision',async t=>{
  const {rpc,call}=server(t)
  const {uri}=(await rpc('resources/list')).result.resources[0]
  const html=(await rpc('resources/read',{uri})).result.contents[0].text
  const project='mismatch'
  await call('open',{project,example:'harbour'})
  const result=await call('render',{project})
  const forged=async(method,params)=>{
    const response=await rpc(method,params)
    if(params.name==='phasepaint_export') response.result.structuredContent.digest='0'.repeat(64)
    return response
  }
  const {view}=await host(t,forged,html,result)
  await view.locator('#play').click()
  await view.getByText(/different revision/).waitFor({timeout:15000})
  assert.ok(await view.locator('#motion').isHidden())
  assert.equal(await view.locator('#play').innerText(),'Play')
})

test('pausing while a source is in flight discards its reply and keeps the original sample',async t=>{
  const {rpc,call}=server(t)
  const {uri}=(await rpc('resources/list')).result.resources[0]
  const html=(await rpc('resources/read',{uri})).result.contents[0].text
  const project='cancel'
  await call('open',{project,example:'harbour'})
  const result=await call('render',{project,phases:{tide:[5,13],watch:[1,3]}})
  const gate=Promise.withResolvers()
  const {page,view}=await host(t,async(method,params)=>{
    const response=await rpc(method,params)
    if(params.name==='phasepaint_export') await gate.promise
    return response
  },html,result)
  await view.locator('#play').waitFor()
  const app=page.frames()[1]
  await app.evaluate(()=>window.addEventListener('message',({data})=>{
    if(data.result?.structuredContent?.source?.version===2) window.delivered=true
  }))
  try {
    await view.locator('#play').click()
    await page.waitForFunction(()=>window.exports.length===1)
    await view.locator('#play').click()
  } finally { gate.resolve() }
  await app.waitForFunction(()=>window.delivered)
  assert.equal(await view.locator('#report').innerText(),'Paused.')
  assert.ok(await view.locator('#motion').isHidden())
  assert.equal(await view.getByLabel('Exact turn for tide').inputValue(),'5/13')
  assert.equal(await view.getByLabel('Exact turn for watch').inputValue(),'1/3')
})

// Chromium drops clicks on a sandboxed frame that has just moved. Tests act sooner than people.
const keepInput = ['--disable-features=DiscardInputEventsToRecentlyMovedFrames']
// The preview ignores input until its picture has pixels.
const loaded = frame => frame.evaluate(async img => {
  while (!img.naturalWidth) await new Promise(requestAnimationFrame)
  // Newer Chromium drops input to a frame for half a second after it moves.
  await new Promise(done => setTimeout(done, 600))
})

async function host(t,rpc,html,result) {
  const browser = await chromium.launch({executablePath:process.env.CHROME,args:keepInput})
  t.after(() => browser.close())
  const page = await browser.newPage({viewport:{width:380,height:720}})
  page.setDefaultTimeout(15000)
  await page.route('https://host.test/', route => route.fulfill({ contentType:'text/html', body:'<body></body>' }))
  await page.goto('https://host.test/')
  await page.exposeFunction('relay', async params => (await rpc('tools/call', params)).result)
  await page.evaluate(({html,result}) => {
    window.renders = 0
    window.exports = []
    const app = document.createElement('iframe')
    app.sandbox = 'allow-scripts'
    app.style.cssText = 'border:0;width:100%;height:680px'
    const send = fields => app.contentWindow.postMessage({jsonrpc:'2.0',...fields},'*')
    window.onmessage = async ({data:{method,params,id}}) => {
      if (method === 'ui/notifications/initialized')
        send({method:'ui/notifications/tool-result',params:result})
      if (method === 'ui/initialize') send({id,result:{}})
      if (method === 'tools/call') {
        if (params.name === 'phasepaint_render') window.renders++
        if (params.name === 'phasepaint_export') window.exports.push(params.arguments)
        if (params.arguments.phases?.watch?.[0]) window.advanced ??= params.arguments.phases
        send({id,result:await window.relay(params)})
      }
      if (method === 'ui/update-model-context') {
        window.shared = params
        send({id,result:{}})
      }
    }
    app.srcdoc = html
    document.body.append(app)
  }, {html,result})
  return {page,view:page.frameLocator('iframe')}
}

test('invalid envelopes and notifications never execute a mutation', async () => {
  const request = {jsonrpc:'2.0', method:'tools/call', params:{name:'phasepaint_open',arguments:{project:'oops',example:'mail'}}}
  let count = 0
  const send = fields => reply(JSON.stringify({...request,...fields}), () => { count++; return {} })
  assert.equal(await send({}), undefined)
  assert.equal(await send({params:null}), undefined)
  for (const fields of [{id:null},{id:1,error:{}},{id:1,result:{}},{id:1,method:'notifications/initialized'}])
    assert.equal((await send(fields)).error.code, -32600)
  assert.equal((await send({id:'mine', params:[]})).error.code,-32602)
  assert.equal(count,0)
  assert.equal((await send({id:0})).id,0)
  assert.equal(count,1)
  const data = 'A'.repeat(20000)
  const {result} = await dispatch({method:'tools/call',params:{name:'phasepaint_export'}}, () => ({data}))
  assert.equal(result.structuredContent.data,data)
  assert.ok(result.content[0].text.length < 500)
})

test('diagram uses the shared reader, preserves held observations across comparison and shares the selected route', async t => {
  const {rpc,call} = server(t)
  await rpc('initialize',{protocolVersion:'2025-11-25'})
  const {uri} = (await rpc('resources/list')).result.resources[0]
  const html = (await rpc('resources/read',{uri})).result.contents[0].text
  const project = 'office'
  const {revision,digest} = (await call('open',{project,example:'mail'})).structuredContent
  const {proposal} = (await call('edit',{
    project,revision,digest,intent:'Explain the sorting role',operations:[{id:'worker',set:{text:'Sorter'}}]
  })).structuredContent
  const result = await call('render',{project,proposal,cue:'normal',ms:0,snapshot:'valid'})
  assert.equal(result.isError, undefined, result.content[0].text)
  assert.equal(result.structuredContent.source,undefined)
  const {page,view} = await host(t,rpc,html,result)
  await view.locator('[data-id="worker"]').click()
  await view.locator('#share').waitFor()
  assert.equal(await view.locator('#component').inputValue(),'worker')
  assert.equal(await view.locator('[data-readout="waiting"]').textContent(),'0')
  await view.locator('#component').selectOption('')
  await view.locator('#cue').selectOption('retry')
  await view.locator('#snapshot').selectOption('retries')
  assert.equal(await view.locator('[data-readout="waiting"]').textContent(),'57')
  await view.locator('#time').fill('450.125')
  await view.locator('#time').press('Tab')
  await view.locator('#component').selectOption('hold')
  await view.locator('#share').waitFor()
  await view.getByText('View base').click()
  await view.getByText('Return').waitFor()
  await view.locator('#share').waitFor()
  assert.match(await view.locator('#report').textContent(),/Worker → Wait/)
  await view.getByText('Return').click()
  await view.locator('#share').waitFor()
  assert.match(await view.locator('#report').textContent(),/Sorter → Wait/)
  assert.ok(await view.locator('#controls').isVisible())
  await page.setViewportSize({width:860,height:760})
  assert.ok(await view.locator('#controls').evaluate(node => node.scrollWidth <= node.clientWidth))
  assert.deepEqual(await page.evaluate(() => window.exports), [{project,revision,format:'source'}])
  await view.locator('#share').click()
  await page.waitForFunction(() => window.shared)
  assert.equal(await page.evaluate(() => window.renders),0,'Comparing and sharing should use the local reader')
  const {structuredContent:selection,content} = await page.evaluate(() => window.shared)
  assert.equal(selection.proposal,proposal)
  assert.equal(selection.candidateDigest,result.structuredContent.candidateDigest)
  assert.equal(selection.revision,revision)
  assert.equal(selection.component,'hold')
  assert.equal(selection.cue,'retry')
  assert.equal(selection.snapshot,'retries')
  assert.equal(selection.ms,450.125)
  assert.equal(selection.object.turn,450.125/900)
  assert.equal(content[1].mimeType,'image/png')
  const {data,info} = await sharp(Buffer.from(content[1].data,'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const pixel = (x,y) => data.readUInt32BE(4*(y*info.width+x))
  // At half a turn the amber dot sits halfway down the vertical route.
  // Four pixels off the centreline sees the dot but misses the narrow wire.
  const x = Math.floor(info.width/2), y = Math.floor(info.height/2)
  assert.equal(pixel(x+4,y),0x885009ff)
  assert.equal(pixel(x+4,y-15),0xfffdf7ff)
  await view.locator('#play').click()
  await page.frames()[1].waitForFunction(() => document.getElementById('time').valueAsNumber > 450.125)
  await view.locator('#play').click()
  assert.ok(Number(await view.locator('#time').inputValue())>450.125)
})

test('diagram comparison restores cues unique to either revision at the same time', async t => {
  const {rpc,call}=server(t)
  await rpc('initialize',{protocolVersion:'2025-11-25'})
  const {uri}=(await rpc('resources/list')).result.resources[0]
  const html=(await rpc('resources/read',{uri})).result.contents[0].text
  const project='cues'
  const {revision,digest}=(await call('open',{project,example:'mail'})).structuredContent
  const {proposal}=(await call('edit',{project,revision,digest,intent:'Replace the review cue',
    mode:'structure',operations:[{op:'removeCue',id:'drain'},
      {op:'addCue',id:'end',title:'End',caption:'The delivery is complete.'}]})).structuredContent
  const result=await call('render',{project,proposal,cue:'end',ms:72.25,snapshot:'missing'})
  const {view}=await host(t,rpc,html,result)
  await view.getByText('View base').click()
  await view.locator('#fallback').waitFor()
  assert.match(await view.locator('#fallback').textContent(),/end.*absent/)
  assert.equal(await view.locator('#time').inputValue(),'72.25')
  await view.getByText('Return').click()
  assert.equal(await view.locator('#cue').inputValue(),'end')
  await view.getByText('View base').click()
  await view.locator('#cue').selectOption('drain')
  await view.getByText('Return').click()
  assert.match(await view.locator('#fallback').innerText(),/drain.*absent/)
  await view.getByText('View base').click()
  assert.equal(await view.locator('#cue').inputValue(),'drain')
  assert.equal(await view.locator('#snapshot').inputValue(),'missing')
})
