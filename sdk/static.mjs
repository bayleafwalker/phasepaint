// Compile a set of fixed-profile players for an ordinary static origin.
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,statSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {gzipSync} from 'node:zlib'
import {openEdition} from './request.mjs'
import {openMedia,packMedia} from './media/index.mjs'
import {applyRevision} from './revision.mjs'
import {offline} from './offline.mjs'

const host=readFileSync(new URL('static-reader.js',import.meta.url),'utf8')
function input(path,limit){
  const stat=statSync(path)
  if(!stat.isFile()||stat.size>limit)throw Error('Invalid input '+path)
  return readFileSync(path)
}
function asset(bytes,ext){
  const hash=createHash('sha256').update(bytes).digest()
  return {name:hash.toString('hex')+'.'+ext,size:bytes.length,digest:hash.toString('base64')}
}
async function validateUpgrade(base,record,detail,patch,put){
  const life=readFileSync(new URL('../experiments/living/lifeblood/life.wasm',import.meta.url))
  const first=await openEdition(base,{life})
  let last
  try{
    if(first.info.profile!=='layers')throw Error('Detail requires layered media')
    last=await openEdition(detail,{life})
    const initial=record??first.save({sample:0n,outputWidth:1,outputHeight:1})
    last.transferView(first,initial)
  }finally{first.close();last?.close()}
  const upgrade={full:put(detail,'pp')}
  if(patch){
    const {bytes,title,clocks}=await openMedia(base)
    const pin=createHash('sha256').update(patch).digest('hex')
    const result=await applyRevision(bytes,patch,pin).catch(cause=>{throw Error('Invalid LFR1 upgrade',{cause})})
    if(!detail.equals(await packMedia(result,{title,clocks})))throw Error('Patch does not reproduce detail')
    const decoder=gzipSync(readFileSync(new URL('../blood-native/transport/revision.mjs',import.meta.url)),{level:9})
    const proposed={...upgrade,patch:asset(patch,'lfr'),decoder:asset(decoder,'pprevision'),expanded:result.length}
    const extra=JSON.stringify(proposed).length-JSON.stringify(upgrade).length
    // Compare a cold patch, including its extra HTML, with the smaller
    // of the raw target and a gzip response. Request headers vary by host.
    if(patch.length+decoder.length+extra<Math.min(detail.length,gzipSync(detail,{level:9}).length)){
      upgrade.patch=put(patch,'lfr')
      upgrade.decoder=put(decoder,'pprevision')
      upgrade.expanded=result.length
    }
  }
  return upgrade
}
export async function buildStatic(list,out){
  const entries=JSON.parse(input(list,1048576))
  if(!Array.isArray(entries)||!entries.length||entries.length>128)throw Error('Expected 1–128 entries')
  const keys=new Set(),assets=new Set(),pages=[]
  for(const {key} of entries){
    if(typeof key!=='string'||!/^[a-z0-9][a-z0-9-]{0,62}$/.test(key)||keys.has(key))throw Error('Invalid or duplicate page name')
    keys.add(key)
  }
  mkdirSync(out)
  const created=[]
  function write(name,data){
    writeFileSync(join(out,name),data,{flag:'wx'})
    created.push(name)
  }
  function put(bytes,ext){
    const spec=asset(bytes,ext)
    const {name}=spec
    if(!assets.has(name))write(name,bytes)
    assets.add(name)
    return spec
  }
  async function build({key,src,view,detail,patch}){
    const read=(name,n)=>input(resolve(dirname(list),name),n)
    const bytes=read(src,36*1024*1024)
    const record=view==null?null:read(view,3632)
    const template=await offline(bytes,record,{compact:'template'})
    const reader=put(gzipSync(template,{level:9}),'ppreader')
    const painting=put(bytes,'pp')
    if(patch!=null&&detail==null)throw Error('Patch requires a full detail edition')
    const upgrade=detail==null?undefined:await validateUpgrade(bytes,record,read(detail,36*1024*1024),
      patch==null?null:read(patch,32*1024*1024+65536),put)
    const extra=upgrade?readFileSync(new URL('static-detail.js',import.meta.url),'utf8'):''
    const config={reader,painting,upgrade,view:record?.toString('base64')??null}
    const html=`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' data:; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Phasepaint · ${key}</title>
<style>body{background:#121c22;color:#e6e5d8;font:1rem/1.5 system-ui}</style>
<p role="status" id="message">Opening painting…</p><button id="retry" hidden>Retry</button>
<script>${extra}${host.replace('@@assets@@',JSON.stringify(config))}</script></html>`
    write(key+'.html',html)
    pages.push({key,reader,painting,upgrade,html:Buffer.byteLength(html)})
  }
  try{
    for(const entry of entries)await build(entry)
    return pages
  }catch(error){
    for(const name of created)unlinkSync(join(out,name))
    rmdirSync(out)
    throw error
  }
}
if(import.meta.main){
  const [list,out,...extra]=process.argv.slice(2)
  if(!list||!out||extra.length)throw Error('Usage: node sdk/static.mjs list.json new-directory')
  console.log(JSON.stringify(await buildStatic(list,out),null,2))
}
