// Serve only the two trusted reading editions and their public reader. One
// unguessable prefix per launch keeps cache histories and receipts separate.
import {createServer} from 'node:http'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {once} from 'node:events'
import {pathToFileURL} from 'node:url'

export async function serveDevice(publicRoot,port=0){
  const prefix='/'+randomUUID()+'/',files=new Map(),receipts=[]
  const names=['reading.mjs','reading-worker.mjs','life.wasm','core.mjs','program.mjs','host.mjs','media/index.mjs']
  function add(name){
    const data=readFileSync(join(publicRoot,'paintings',name))
    files.set(name,{data,sha256:createHash('sha256').update(data).digest('hex')})
  }
  for(const name of names)add('uhd/'+name)
  if(files.get('uhd/reading.mjs').data.includes('footprint.mjs'))add('uhd/footprint.mjs')
  for(const slug of ['after-the-rain','the-cobalt-hour']){
    for(let i=0;i<9;i++)add(slug+'/reading/'+i+'.lfd')
    add(slug+'/poster.webp')
  }
  add('after-the-rain/reading/ground.png')
  files.set('',{data:readFileSync(new URL('./device.html',import.meta.url))})
  files.set('route.mjs',{data:readFileSync(new URL('./route.mjs',import.meta.url))})
  let sealed=false
  const server=createServer((req,res)=>{
    const allowed=req.method==='GET'&&req.headers.host==='127.0.0.1:'+server.address().port&&
      ['none','same-origin'].includes(req.headers['sec-fetch-site']??'none')&&req.url.startsWith(prefix)
    if(!allowed)return res.writeHead(403).end()
    const path=req.url.slice(prefix.length)
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    if(path==='receipts'){
      sealed=true
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(receipts))
    }
    if(sealed){
      receipts.push({path,blocked:true,at:Date.now()})
      return res.writeHead(503).end()
    }
    const entry=files.get(path)
    if(!entry)return res.writeHead(404).end()
    const mime=path.endsWith('.mjs')?'text/javascript':!path?'text/html':
      path.endsWith('.webp')?'image/webp':path.endsWith('.png')?'image/png':
      path.endsWith('.wasm')?'application/wasm':'application/octet-stream'
    const row={path,sha256:entry.sha256,bytes:entry.data.length,at:Date.now(),finished:false}
    receipts.push(row)
    res.once('finish',()=>{row.finished=true})
    res.writeHead(200,{'Content-Type':mime,'Content-Length':row.bytes})
    res.end(entry.data)
  })
  server.listen(port,'127.0.0.1')
  await once(server,'listening')
  return {url:'http://127.0.0.1:'+server.address().port+prefix,close(){server.close();server.closeAllConnections()}}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(!process.argv[2])throw Error('node sdk/tiles/device.mjs KOTONA_PUBLIC [PORT]')
  console.log((await serveDevice(resolve(process.argv[2]),Number(process.argv[3]??0))).url)
}
