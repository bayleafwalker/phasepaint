import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {firefox,webkit} from './drivers.mjs'
import {exercise} from './exercise.mjs'

const [, ,folder,engine='both']=process.argv
if(!folder||!['firefox','webkit','both'].includes(engine))throw Error('Use node present/stage/cross/check.mjs <static-directory> [firefox|webkit|both]')
const source=resolve(folder)
const dir=await mkdtemp(join(tmpdir(),'phasepaint-stage-'))
const server=createServer(async({url},res)=>{
  try{
    let path=new URL(url,'http://127.0.0.1').pathname
    if(path.endsWith('/'))path+='index.html'
    if(!/^\/(?:[a-z]+\/)?[a-zA-Z0-9._-]+$/.test(path)||path.includes('..'))throw Error()
    const bytes=await readFile(join(source,path))
    const types={html:'text/html; charset=utf-8',js:'text/javascript',mjs:'text/javascript',
      css:'text/css',png:'image/png',wasm:'application/wasm',json:'application/json',txt:'text/plain'}
    res.writeHead(200,{'Content-Type':types[path.split('.').pop()]||'application/octet-stream',
      'X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"})
    res.end(bytes)
  }catch{res.writeHead(404);res.end()}
})
try{
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const root='http://127.0.0.1:'+server.address().port+'/'
  const run=async browser=>{
    console.log(browser.name)
    const result=await exercise(browser,root,dir,async (html,id='copy')=>{
      const file=join(dir,id+'.html')
      assert.match(html,/^<!doctype html>/i)
      await writeFile(file,html)
      return pathToFileURL(file).href
    })
    console.log(JSON.stringify(result))
  }
  for(const [name,launch] of Object.entries({firefox,webkit})){
    if(engine==='both'||engine===name)await launch(await mkdtemp(join(dir,name+'-')),run)
  }
}finally{
  server.close()
  await rm(dir,{recursive:true,force:true})
}
