#!/usr/bin/env node
// Project-scoped local transport. An embedding service may use the same
// dispatcher after establishing the project and rights from its own session.
import {createServer} from 'node:http'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {reply} from './mcp.mjs'
import {run} from './index.mjs'
import {check} from './schemas.mjs'
import {isSavedReference} from './library.mjs'

const versions=['2025-11-25','2025-06-18','2025-03-26']
const limit=8*1024*1024
const canRead=new Set(['discover','inspect','render','review'])

export function projectRunner({project,access='read'},execute=run) {
  check('open',{project})
  if(!['read','propose','edit'].includes(access)) throw Error('Expected read, propose or edit access')
  return async (tool,args)=>{
    if(tool!=='discover' && args.project!==project) throw Error('Outside the assigned project')
    if((tool==='discover'&&args.scope!==undefined&&args.scope!=='examples') ||
      (tool==='edit'&&Array.isArray(args.operations)&&args.operations.some(op=>isSavedReference(op?.material))) ||
      (tool==='history'&&['remember','forget'].includes(args.action)))
      throw Error('Saved materials require a local workspace')
    if(tool==='generate' && args.recipe==='mask' && ['pull','finish'].includes(args.action))
      throw Error('Mask pulls and results require a local worker')
    if(tool==='history' && (args.action==='branch'||args.destination!==undefined))
      throw Error('Branching requires a local workspace')
    const readable=canRead.has(tool) ||
      (tool==='open' && Object.keys(args).length===1) ||
      (tool==='history' && (args.action??'list')==='list') ||
      (tool==='export' && ['source','portable','living','player','material'].includes(args.format??'source'))
    if(!readable && access!=='edit' && !(tool==='edit' && access==='propose'))
      throw Error('Unavailable for '+access+' access')
    if(tool==='discover') {
      // These clients can place a public reference directly. Handles for
      // opening a separate donor project would be unusable in this scope.
      const result=await execute(tool,args)
      return {...result,materials:result.materials.map(({open,capture,inspect,preview,...entry})=>entry)}
    }
    return execute(tool,args)
  }
}

function describe(tools,project,access) {
  return tools.filter(({name})=>
    (name!=='phasepaint_generate'||access==='edit') && (name!=='phasepaint_edit'||access!=='read')
  ).map(tool=>{
    const inputSchema=structuredClone(tool.inputSchema)
    const p=inputSchema.properties
    if(p.project) p.project.enum=[project]
    if(tool.name==='phasepaint_discover') p.scope.enum=['examples']
    if(tool.name==='phasepaint_generate') {
      p.action.enum=['queue','status','cancel','retry']
      delete p.result
    }
    if(tool.name==='phasepaint_history') {
      delete p.destination
      delete p.name
      delete p.include
      delete p.target
      delete p.description
      p.action.enum=access==='edit'?p.action.enum.filter(a=>!['branch','remember','forget'].includes(a)):['list']
    }
    if(tool.name==='phasepaint_open' && access!=='edit') inputSchema.properties={project:p.project}
    if(tool.name==='phasepaint_export' && access!=='edit') p.format.enum=['source','portable','living','player','material']
    return {...tool,inputSchema}
  })
}

async function body(req) {
  const buffers=[]
  let length=0
  for await(const chunk of req.iterator({destroyOnReturn:false})) {
    length+=chunk.length
    if(length>limit) return null
    buffers.push(chunk)
  }
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(buffers))
}

export function serve({project,token,access='read'}) {
  if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(token))
    throw Error('Provide a private base64url session token')
  const expected=Buffer.from('Bearer '+token)
  const execute=projectRunner({project,access})
  let active=0
  return createServer({requestTimeout:30000,headersTimeout:10000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    const end=(code,text='',type='text/plain; charset=utf-8')=>{
      res.writeHead(code,{'Content-Type':type})
      res.end(text)
    }
    const host='127.0.0.1:'+req.socket.localPort
    if(req.socket.localAddress!=='127.0.0.1'||req.headers.host!==host ||
      (req.headers.origin!==undefined&&req.headers.origin!=='http://'+host)) return end(403)
    // Only the static shell is public. The fragment holding the token stays
    // in the browser. The preview iframe never receives an access credential.
    if(req.method==='GET' && req.url==='/') {
      res.setHeader('Content-Security-Policy',[
        "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
        "img-src data:", "connect-src 'self'", "frame-src 'self'", "frame-ancestors 'none'",
        "form-action 'none'", "base-uri 'none'"
      ].join('; '))
      try { return end(200,await readFile(new URL('desk.html',import.meta.url)),'text/html; charset=utf-8') }
      catch { return end(500,'Review desk unavailable') }
    }
    if(req.url!=='/mcp') return end(404)
    const auth=Buffer.from(req.headers.authorization??'')
    if(auth.length!==expected.length||!timingSafeEqual(auth,expected)) {
      res.setHeader('WWW-Authenticate','Bearer realm="Phasepaint Studio"')
      return end(401)
    }
    if(req.method!=='POST') {
      res.setHeader('Allow','POST')
      return end(405)
    }
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??'')) return end(415)
    const accepted=(req.headers.accept??'').toLowerCase().split(',').map(s=>s.split(';')[0].trim())
    if(!accepted.includes('application/json')||!accepted.includes('text/event-stream')) return end(406)
    const version=req.headers['mcp-protocol-version']
    if(version!==undefined&&!versions.includes(version)) return end(400,'Unsupported MCP version')
    if(Number(req.headers['content-length'])>limit) return end(413)
    if(active>=4) return end(429,'Busy')
    active++
    try {
      const line=await body(req)
      if(line===null) return end(413)
      const response=await reply(line,execute)
      if(!response) return end(202)
      if(response.result?.tools) {
        response.result.tools=describe(response.result.tools,project,access)
        response.result._meta={phasepaint:{project,access}}
      }
      const invalid=[-32700,-32600].includes(response.error?.code)
      return end(invalid?400:200,JSON.stringify(response),'application/json')
    } catch { if(!res.headersSent) end(400,'Invalid request body') }
    finally { active-- }
  })
}

if(import.meta.main) {
  const [project,access='read',port='0']=process.argv.slice(2)
  if(!project || !/^\d+$/.test(port) || Number(port)>65535)
    throw Error('Usage: node studio/agent/http.mjs PROJECT [read|propose|edit] [PORT]')
  const supplied=process.env.PHASEPAINT_SESSION_TOKEN
  if(!supplied&&!process.stdout.isTTY) throw Error('Use an interactive terminal or supply PHASEPAINT_SESSION_TOKEN')
  const token=supplied??randomBytes(32).toString('base64url')
  delete process.env.PHASEPAINT_SESSION_TOKEN
  const server=serve({project,access,token})
  server.listen(Number(port),'127.0.0.1',()=>{
    const url='http://127.0.0.1:'+server.address().port
    console.log('Phasepaint Studio · '+project+' · '+access+' · '+url+'/mcp')
    if(!supplied) console.log('Private review link · '+url+'/#'+new URLSearchParams({project,token}))
  })
}
