// Compile a set of fixed-profile players for an ordinary static origin.
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,statSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {gzipSync} from 'node:zlib'
import {offline} from './offline.mjs'

const host=readFileSync(new URL('static-reader.js',import.meta.url),'utf8')
function input(path,limit){
  const stat=statSync(path)
  if(!stat.isFile()||stat.size>limit)throw Error('Invalid input '+path)
  return readFileSync(path)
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
    const hash=createHash('sha256').update(bytes).digest()
    const name=hash.toString('hex')+'.'+ext
    if(!assets.has(name))write(name,bytes)
    assets.add(name)
    return {name,size:bytes.length,digest:hash.toString('base64')}
  }
  async function build({key,src,view}){
    const read=(name,n)=>input(resolve(dirname(list),name),n)
    const bytes=read(src,36*1024*1024)
    const record=view==null?null:read(view,3632)
    const template=await offline(bytes,record,{compact:'template'})
    const reader=put(gzipSync(template,{level:9}),'ppreader')
    const painting=put(bytes,'pp')
    const config={reader,painting,view:record?.toString('base64')??null}
    const html=`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' data:; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Phasepaint · ${key}</title>
<style>body{background:#121c22;color:#e6e5d8;font:1rem/1.5 system-ui}</style>
<p role="status" id="message">Opening painting…</p><button id="retry" hidden>Retry</button>
<script>${host.replace('@@assets@@',JSON.stringify(config))}</script></html>`
    write(key+'.html',html)
    pages.push({key,reader,painting,html:Buffer.byteLength(html)})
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
