import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {request} from 'node:http'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {serve} from './http.mjs'
import {run} from './index.mjs'

const home=process.env.PHASEPAINT_HOME=mkdtempSync(join(tmpdir(),'studio-http-'))
after(()=>rmSync(home,{force:true,recursive:true}))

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
