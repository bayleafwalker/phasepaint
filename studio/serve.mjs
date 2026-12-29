// Local preview of the browser editors. Only serve tracked runtime assets.
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {realpath,readFile} from 'node:fs/promises'
import {extname,join} from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.mjs':'text/javascript',
  '.json':'application/json','.wasm':'application/wasm','.gz':'application/gzip',
  '.living':'application/octet-stream','.png':'image/png'}
export function studio(){
  const files=new Set(execFileSync('git',['ls-files','-z','--','experiments/living/','studio/light/','blood.wasm'],
    {cwd:root,encoding:'utf8'}).split('\0').filter(f=>Object.hasOwn(types,extname(f))&&!f.endsWith('.test.mjs')))
  return createServer(async (req,res)=>{
    const end=status=>{res.writeHead(status);res.end()}
    if(req.headers.host!=='127.0.0.1:'+req.socket.localPort)return end(403)
    if(!['GET','HEAD'].includes(req.method))return end(405)
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cache-Control','no-store')
    const url=req.url.split('?')[0]
    if(url==='/'){
      res.setHeader('Location','/experiments/living/?scene=last-ferry')
      return end(302)
    }
    const file=url.slice(1)+(url.endsWith('/')?'index.html':'')
    if(!files.has(file))return end(404)
    try{
      const path=join(root,file)
      if(await realpath(path)!==path)return end(404)
      const bytes=await readFile(path)
      res.writeHead(200,{'Content-Type':types[extname(file)],'Content-Length':bytes.length})
      res.end(bytes)
    }catch{end(404)}
  })
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const port=Number(process.argv[2]??8765)
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Usage: node studio/serve.mjs [port]')
  studio().listen(port,'127.0.0.1',()=>console.log('Phasepaint at http://127.0.0.1:'+port+'/'))
}
