// Local preview of the browser editors. Serve tracked runtime assets and optional local exports.
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {realpath,readFile,lstat} from 'node:fs/promises'
import {extname,join} from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript',
  '.json':'application/json','.wasm':'application/wasm','.gz':'application/gzip',
  '.living':'application/octet-stream','.png':'image/png'}
const routes=[
  ['/camera/','Camera','PP_CAMERA_HTML','camera/index.html'],
  ['/gallery/','Gallery','PP_GALLERY_HTML','edition/index.html'],
  ['/loops/','Loop desk','PP_LOOP_HTML','loop.html'],
  ['/reveal/','Glasswater','PP_REVEAL_HTML','glasswater.html'],
  ['/pin-guide/','Pin guide','PP_PIN_HTML'],
  ['/revisions/','Crossing review','PP_REVISIONS_HTML'],
  ['/return/','Repeat visits','PP_RETURN_HTML'],
  ['/collar/','Waterfall · contact strip','PP_COLLAR_HTML'],
  ['/patch/','Waterfall · local contact','PP_PATCH_HTML'],
  ['/delivery/','Delivery costs','PP_COST_HTML'],
  ['/current/','River hours','PP_CURRENT_HTML'],
  ['/compact/','Short currents','PP_COMPACT_HTML'],
  ['/brush/','Current brush','PP_BRUSH_HTML'],
  ['/island-brush/','Island brush','PP_ISLAND_BRUSH_HTML'],
  ['/compare/','Compare editions','PP_COMPARE_HTML'],
  ['/drift/','Compare duration repair','PP_DRIFT_HTML'],
  ['/revised-brush/','Revised brush','PP_REVISED_BRUSH_HTML'],
  ['/islands/','Islands','PP_ISLANDS_HTML'],
  ['/islands-day/','Islands in daylight','PP_ISLANDS_DAY_HTML']
]

// Load only the known viewer files. The workshop can also contain
// personal takes, source artwork and recovery archives.
export async function localExports(env){
  const pages=new Map()
  for(const [route,,key,asset] of routes){
    const path=env[key]||(env.PP_WORKSHOP&&asset&&join(env.PP_WORKSHOP,asset))
    if(!path)continue
    const stat=await lstat(path)
    if(!stat.isFile()||stat.size>64*1024*1024||!path.endsWith('.html'))throw Error('Expected local HTML export under 64 MiB')
    pages.set(route,await readFile(path))
  }
  return pages
}

export function studio(exports=new Map()){
  const files=new Set(execFileSync('git',['ls-files','-z','--','experiments/living/','studio/light/','studio/remix/','studio/ambient/','web/index.html','web/runtime.js','web/runtime.wasm','blood-native/packs/demo.qfp.gz','experiments/applications/hosts/','experiments/applications/tasks/','experiments/applications/game/gate/','experiments/applications/change/results.json','blood.wasm'],
    {cwd:root,encoding:'utf8'}).split('\0').filter(f=>Object.hasOwn(types,extname(f))&&!f.endsWith('.test.mjs')))
  return createServer(async (req,res)=>{
    const end=status=>{res.writeHead(status);res.end()}
    if(req.headers.host!=='127.0.0.1:'+req.socket.localPort)return end(403)
    if(!['GET','HEAD'].includes(req.method))return end(405)
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Cache-Control','no-store')
    const url=req.url.split('?')[0]
    if(url==='/favicon.ico')return end(204)
    if(url==='/'){
      res.setHeader('Location','/experiments/living/?scene=last-ferry')
      return end(302)
    }
    if(exports.has(url)){
      const bytes=exports.get(url)
      res.writeHead(200,{'Content-Type':types['.html'],'Content-Length':bytes.length,
        'Content-Security-Policy':"sandbox allow-scripts allow-downloads; default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src blob: data:"})
      return res.end(bytes)
    }
    const file=url.slice(1)+(url.endsWith('/')?'index.html':'')
    if(!files.has(file))return end(404)
    try{
      const path=join(root,file)
      if(await realpath(path)!==path)return end(404)
      let bytes=await readFile(path)
      if(file==='experiments/living/index.html'){
        const links=routes
          .filter(([route])=>exports.has(route))
          .map(([route,name])=>'<a href="'+route+'">'+name+'</a> · ').join('')
        bytes=Buffer.from(bytes.toString().replace('<!--local-exports-->',links+
          (files.has('experiments/applications/game/gate/index.html')?'<a href="/experiments/applications/game/gate/">Gate Watch</a> · ':'')))
      }
      res.writeHead(200,{'Content-Type':types[extname(file)],'Content-Length':bytes.length})
      res.end(bytes)
    }catch{end(404)}
  })
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const port=Number(process.argv[2]??8765)
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Usage: node studio/serve.mjs [port]')
  const exports=await localExports(process.env)
  studio(exports).listen(port,'127.0.0.1',()=>console.log('Phasepaint at http://127.0.0.1:'+port+'/'))
}
