import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {request} from 'node:http'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {serve,projectRunner} from './http.mjs'
import {run} from './index.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-http-'))
after(()=>rmSync(home,{force:true,recursive:true}))

test('a project editor can request a mask but cannot act as the local worker',async t=>{
  const project='masks'
  const {revision,digest}=await run('open',{project,example:'station'})
  const editor=await client(t,project,'edit')
  const {tools}=await editor.rpc('tools/list')
  const {properties}=tools.find(t=>t.name==='phasepaint_generate').inputSchema
  assert.deepEqual(properties.action.enum,['queue','status','cancel','retry'])
  assert.ok(!Object.hasOwn(properties,'result'))
  const edit=projectRunner({project,access:'edit'})
  const request={project,recipe:'mask',action:'queue',revision,digest,brief:'Find the front window',
    mask:{provider:'connected',layer:'pane',color:'#ffffff',points:[[14,23]],box:[14,23,18,29],
      phases:{train:[0,1],weather:[0,1]}}}
  const {job}=await edit('generate',request)
  for(const action of ['pull','finish'])
    await assert.rejects(edit('generate',{project,recipe:'mask',action,job}),/local worker/)
  assert.equal((await edit('generate',{project,recipe:'mask',action:'status',job})).state,'queued')
  await assert.rejects(edit('generate',{...request,recipe:'station'}),/only light/)
  await assert.rejects(edit('generate',{project:'unrelated',recipe:'mask',job,action:'status'}),/assigned/)
})

async function client(t,project,access) {
  const token=randomBytes(32).toString('base64url')
  const server=serve({project,token,access})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const port=server.address().port
  const headers={'Authorization':'Bearer '+token,'Accept':'application/json, text/event-stream',
    'Content-Type':'application/json','MCP-Protocol-Version':'2025-11-25'}
  const send=(line,extra={},method='POST',path='/mcp')=>new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port,path,method,headers:{...headers,...extra}},res=>{
      const buffers=[]
      res.on('data',chunk=>buffers.push(chunk))
      res.on('end',()=>{
        const body=Buffer.concat(buffers).toString('utf8')
        assert.ok(!body.includes(token))
        resolve({code:res.statusCode,body})
      })
    })
    req.on('error',reject)
    req.end(line)
  })
  let id=0
  async function rpc(method,params) {
    const {code,body}=await send(JSON.stringify({jsonrpc:'2.0',id:++id,method,params}))
    assert.equal(code,200)
    const result=JSON.parse(body)
    assert.equal(result.id,id)
    return result.result
  }
  const call=(name,args)=>rpc('tools/call',{name:'phasepaint_'+name,arguments:args})
  return {send,rpc,call}
}

test('loopback transport rejects foreign origins, expired protocol, non-JSON, malformed requests and wrong bearer',async t=>{
  assert.throws(()=>serve({project:'test'}),/token/)
  const {send,rpc}=await client(t,'dock','read')
  const body=JSON.stringify({jsonrpc:'2.0',id:1,method:'ping'})
  for(const [headers,status] of [
    [{Origin:'https://example.org'},403],[{Origin:'null'},403],[{Host:'localhost'},403],
    [{Authorization:''},401],[{Authorization:'Bearer '+'0'.repeat(43)},401],
    [{'Content-Type':'text/plain'},415],[{'MCP-Protocol-Version':'unknown'},400],
    [{Accept:'application/json'},406]
  ]) assert.equal((await send(body,headers)).code,status)
  assert.equal((await send('',{},'GET')).code,405)
  assert.equal((await send('{')).code,400)
  assert.equal((await send('[]')).code,400)
  assert.equal((await send(Buffer.from([0xff]))).code,400)
  assert.equal((await send(body,{},'POST','/mcp?other=1')).code,404)
  const {protocolVersion}=await rpc('initialize',{protocolVersion:'2025-11-25'})
  assert.equal(protocolVersion,'2025-11-25')
  assert.deepEqual(await send('{"jsonrpc":"2.0","method":"notifications/initialized"}'),{code:202,body:''})
})

test('two sessions can propose and decide on the same project without crossing project or access boundaries',async t=>{
  const project='shared'
  const {revision,digest}=await run('open',{project,example:'harbour'})
  await run('open',{project:'unrelated',example:'mail'})
  const viewer=await client(t,project,'read')
  const author=await client(t,project,'propose')
  const editor=await client(t,project,'edit')
  const list=await viewer.rpc('tools/list')
  assert.equal(list._meta.phasepaint.project,project)
  assert.ok(!list.tools.some(tool=>tool.name==='phasepaint_edit'))
  assert.deepEqual(list.tools.find(x=>x.name==='phasepaint_history').inputSchema.properties.action.enum,['list'])
  assert.ok((await editor.rpc('tools/list')).tools.some(tool=>tool.name==='phasepaint_edit'))
  for(const client of [viewer,author,editor]){
    assert.equal((await client.call('open',{project:'unrelated'})).isError,true)
    assert.equal((await client.call('export',{project:'unrelated',format:'bundle'})).isError,true)
    assert.equal((await client.call('history',{project,revision,digest,action:'branch',destination:'copy'})).isError,true)
  }
  await assert.rejects(run('open',{project:'copy'}),/Unknown/)
  assert.equal((await viewer.call('render',{project})).content[1].mimeType,'image/png')
  assert.equal((await viewer.call('export',{project,format:'corpus'})).isError,true)
  const edit={project,revision,digest,intent:'Correct clock',operations:[{op:'set',id:'lamp',field:'clock',value:'watch'}]}
  assert.equal((await viewer.call('edit',edit)).isError,true)
  const {proposal}= (await author.call('edit',edit)).structuredContent
  const review=await viewer.call('review',{project,proposal})
  assert.equal(review.content[1].mimeType,'image/png')
  assert.equal(review.structuredContent.review.comparisons[0].changedFrames,48)
  assert.ok(review.structuredContent.regions.length>0)
  const accept={project,revision,digest,proposal,action:'accept'}
  assert.equal((await author.call('history',accept)).isError,true)
  assert.equal((await editor.call('history',accept)).structuredContent.revision,2)
  assert.equal((await author.call('edit',edit)).isError,true)
  assert.equal((await viewer.call('open',{project})).structuredContent.revision,2)
  assert.equal((await run('open',{project:'unrelated'})).revision,1)
})

test('a project-only author discovers and connects a queue over MCP without provisioning an example',async t=>{
  const project='counter'
  const {revision,digest}=await run('open',{project,example:'blank'})
  const {call}=await client(t,project,'propose')
  const found=await call('discover',{query:'queue',compatibleWith:['queue-signal']})
  const [entry]=JSON.parse(found.content[0].text).materials
  assert.ok(entry.reference)
  assert.equal(entry.open,undefined)
  assert.deepEqual(entry.signalOptions.waiting,{type:'u32',unit:'messages',
    choices:['arrived','waiting','delayed','done','dead']})
  const operation={op:'useMaterial',material:entry.reference,at:[48,66],
    ids:{inbox:'line',take:'collect',worker:'sorter'},signals:{waiting:'waiting'}}
  const request={project,revision,digest,mode:'structure',intent:'Connect a worker to the inbox',
    operations:[operation],checks:[{kind:'object',target:'line',field:'value',value:57,snapshot:'retries'}]}
  const {structuredContent:change}=await call('edit',request)
  assert.ok(change.evidence.verification.ok)
  assert.deepEqual(change.operations,[operation])
  const result=await call('inspect',{project,proposal:change.proposal,target:'collect'})
  assert.equal(result.structuredContent.inspection.target.description,'Inbox → Worker')
  assert.equal((await call('inspect',{project,proposal:change.proposal,target:'bad'})).isError,true)
  await assert.rejects(run('open',{project:'study-mail-inbox'}),/Unknown project/)
  const donor=await run('open',{project:'unshared',example:'mail'})
  const {saved}=await run('history',{project:donor.project,revision:1,digest:donor.digest,action:'remember',
    name:'pickup',description:'Private pickup',target:'inbox',include:['worker','take']})
  t.after(()=>run('history',{project:donor.project,revision:1,digest:donor.digest,action:'forget',name:'pickup'}))
  const blocked=await call('edit',{...request,operations:[{...operation,material:saved.reference}]})
  assert.ok(blocked.isError)
  assert.match(blocked.content[0].text,/local workspace/)
  assert.equal((await run('history',{project})).proposals.length,1)
})

test('a notification cannot create a project and read-only clients cannot provision their assigned name',async t=>{
  const project='fresh'
  const viewer=await client(t,project,'read')
  const editor=await client(t,project,'edit')
  const args={project,example:'station'}
  const message={jsonrpc:'2.0',method:'tools/call',params:{name:'phasepaint_open',arguments:args}}
  assert.equal((await editor.send(JSON.stringify(message))).code,202)
  assert.equal((await viewer.call('open',args)).isError,true)
  await assert.rejects(run('open',{project}),/Unknown/)
  assert.equal((await editor.call('open',args)).structuredContent.revision,1)
})

test('even an editor can only export a material from the assigned project and discover public examples',async t=>{
  const project='assigned'
  const {revision,digest}=await run('open',{project,example:'harbour'})
  const request={project,revision,digest,action:'remember',target:'lamp',name:'local',description:'Private lamp'}
  await run('history',request)
  const {rpc,call}=await client(t,project,'edit')
  const schemas=Object.fromEntries((await rpc('tools/list')).tools.map(v=>[v.name,v.inputSchema.properties]))
  assert.deepEqual(schemas.phasepaint_discover.scope.enum,['examples'])
  for(const action of ['remember','forget']) {
    assert.ok(!schemas.phasepaint_history.action.enum.includes(action))
    assert.equal((await call('history',{...request,action})).isError,true)
  }
  for(const scope of ['saved','all'])
    assert.equal((await call('discover',{scope})).isError,true)
  assert.ok(!(await call('discover',{})).structuredContent.materials.some(e=>e.key.startsWith('saved/')))
  const arg={project,format:'material',target:'lamp'}
  assert.equal((await call('export',arg)).structuredContent.material.sourceDigest,digest)
  assert.equal((await call('export',{...arg,project:'other'})).isError,true)
  assert.equal((await run('discover',{scope:'saved'})).materials.length,1)
})
