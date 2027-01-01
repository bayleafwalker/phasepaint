import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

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
    operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}]
  })).structuredContent
  const result = await call('render', {project,proposal,scale:2})
  const browser = await chromium.launch({executablePath:process.env.CHROME})
  t.after(() => browser.close())
  const page = await browser.newPage({viewport:{width:380,height:720}})
  page.setDefaultTimeout(5000)
  await page.route('https://host.test/', route => route.fulfill({ contentType:'text/html', body:'<body></body>' }))
  await page.goto('https://host.test/')
  await page.exposeFunction('relay', async params => (await rpc('tools/call', params)).result)
  await page.evaluate(({html,result}) => {
    const app = document.createElement('iframe')
    app.sandbox = 'allow-scripts'
    app.style.cssText = 'border:0;width:100%;height:680px'
    const send = fields => app.contentWindow.postMessage({jsonrpc:'2.0',...fields},'*')
    window.onmessage = async ({data:{method,params,id}}) => {
      if (method === 'ui/notifications/initialized')
        send({method:'ui/notifications/tool-result',params:result})
      if (method === 'ui/initialize') send({id,result:{}})
      if (method === 'tools/call') {
        window.args = params.arguments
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
  const view = page.frameLocator('iframe')
  await view.locator('#frame').press('ArrowRight')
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
  await view.getByLabel('Hold tide').check()
  await view.locator('#play').click()
  await page.waitForFunction(() => window.args?.phases?.watch?.[0] === 1)
  assert.deepEqual(await page.evaluate(() => window.args.phases.tide), [0,8])
  await view.locator('#play').click()
})
