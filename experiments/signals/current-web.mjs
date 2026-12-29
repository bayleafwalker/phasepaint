// Export only the reviewed player inputs. No source footage, paths or saved edits.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {makeDesk} from './current-desk.mjs'
const [folder,out,witness]=process.argv.slice(2)
if(!folder||!out)throw Error('current-web.mjs MAPS NEW_DIRECTORY [WITNESS]')
const {assets}=await makeDesk(folder,witness)
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const write=(name,data)=>writeFileSync(join(out,name),data,{flag:'wx'})
const template=read('current-desk.html')
const [before,rest]=template.split('<style>')
const [css,body]=rest.split('</style>')
const [html,script]=body.split('<script type="module">')
mkdirSync(out)
const files=assets.bytes.map((data,i)=>{
  const raw=Buffer.from(data,'base64')
  const hash=createHash('sha256').update(raw).digest('hex')
  const name=['water.lfd','life.wasm','owners.bin','current.wasm'][i].replace('.', '-'+hash.slice(0,16)+'.')
  write(name,raw)
  return {name,hash}
})
delete assets.bytes
write('index.html',before+'<link rel="stylesheet" href="./brush.css">'+html.replace(' style="margin-top:14px"','')+'<script type="module" src="./brush.mjs"></script></html>')
write('brush.css',css+'\n#tools{margin-top:14px} a{color:var(--foam)} footer{margin-top:2rem}')
write('brush.mjs',`/* global WebAssembly, URL, Blob, Response, DecompressionStream, CompressionStream, fetch, crypto, document, setTimeout, cancelAnimationFrame, performance, requestAnimationFrame, ImageData */
async function asset({name,hash}){
  const response=await fetch(new URL(name,import.meta.url))
  if(!response.ok)throw Error("Painting unavailable")
  const data=new Uint8Array(await response.arrayBuffer())
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('')
  if(actual!==hash)throw Error("Painting revision mismatch")
  return data
}
`+script.split('</script>')[0]
  .replace('/*READER*/',()=>read('../living/lifeblood/program.mjs'))
  .replace('/*EDIT*/',()=>read('current-edit.mjs'))
  .replace('/*SEAMS*/',()=>read('seam.mjs'))
  .replace('/*ASSETS*/',()=>JSON.stringify({...assets,files}))
  .replace(/assets\.bytes\.map\(t=>.+/,'await Promise.all(assets.files.map(asset))'))
