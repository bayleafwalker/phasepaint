// Build a dedicated static directory. The caller supplies trusted host
// files only. No directory scan can accidentally publish nearby media.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

const read=name=>readFileSync(new URL(name,import.meta.url))
const hash=bytes=>createHash('sha256').update(bytes).digest('base64')
const modules=['core','probe','playback','recording-gallery','gallery-store','gallery-backup','playback-pool',
  'playback-worker','playback-session','playback-core','request','take','media/index',
  'media/record','host','indexed','panorama/index']

export function buildWall(out,host={'index.html':read('wall.html'),'wall.css':read('wall.css'),'wall.mjs':read('wall.mjs')}){
  if(!out||!Object.hasOwn(host,'index.html'))throw Error('Expected output directory and index.html')
  const files=new Map()
  for(const name of modules)files.set(name+'.mjs',read(name+'.mjs'))
  for(const name of ['program.mjs','life.wasm'])files.set(name,read('../experiments/living/lifeblood/'+name))
  files.set('pack.wasm',read('../web/runtime-fast.wasm'))
  for(const name of ['LICENSE','BLOOD-LICENSE.txt'])files.set(name,read('../'+name))
  for(const name of Object.keys(host).sort()){
    if(!/^[a-zA-Z0-9_-]+(?:[.][a-zA-Z0-9_-]+)*$/.test(name)||files.has(name)||name==='wall-worker.js')
      throw Error('Invalid or reserved host file '+name)
    files.set(name,Buffer.from(host[name]))
  }
  mkdirSync(join(out,'media'),{recursive:true})
  mkdirSync(join(out,'panorama'),{recursive:true})
  const manifest=[]
  for(const [name,bytes] of files){
    writeFileSync(join(out,name),bytes)
    manifest.push([name,'sha256-'+hash(bytes)])
  }
  const template=read('wall-worker.js').toString()
  const version=hash(JSON.stringify([template,manifest]))
  const worker=template.replace('/*manifest*/null',JSON.stringify(manifest)).replace('/*version*/null',JSON.stringify(version))
  writeFileSync(join(out,'wall-worker.js'),worker)
  const bytes=[...files.values()].reduce((n,b)=>n+b.length,Buffer.byteLength(worker))
  return {version,bytes,files:files.size+1}
}
if(import.meta.main)console.log(buildWall(process.argv[2]))
