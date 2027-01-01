// Chrome 113 on an Xperia XZ failed here: ReadableStream had no async iterator.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import {gzipSync} from 'node:zlib'

delete ReadableStream.prototype[Symbol.asyncIterator]
delete ReadableStream.prototype.values
const root=new URL('../',import.meta.url)
const source=Buffer.from(Array.from({length:300000},(_,i)=>i*i%251))
const same=bytes=>assert.ok(source.equals(Buffer.from(bytes)))

test('the fixture really lacks stream iteration',async()=>{
  await assert.rejects(async()=>{for await(const _ of new Blob(['x']).stream());},TypeError)
})
test('SDK downloads keep their bytes and limit',async()=>{
  const {get}=await import('../sdk/host.mjs')
  const url='data:application/octet-stream;base64,'+source.toString('base64')
  same(await get(url))
  await assert.rejects(get(url,undefined,1000),/Oversized asset/)
})
test('the light desk unpacks plain and gzip files',async()=>{
  const {unpack}=await import('../studio/light/light.mjs')
  same(await unpack(new Blob([source])))
  same(await unpack(new Blob([gzipSync(source)])))
  await assert.rejects(unpack(new Blob([gzipSync(Buffer.alloc(33*1024**2))])),/exceeds 32 MiB/)
  await assert.rejects(unpack(new Blob([gzipSync(source).subarray(0,-20)])))
})
test('the web player inflates a pack',async()=>{
  const context=vm.createContext({Blob,DecompressionStream,Uint8Array,Error})
  vm.runInContext(readFileSync(new URL('web/runtime.js',root),'utf8')+'\nglobalThis.inflate=inflatePack',context)
  same(await context.inflate(new Blob([gzipSync(source)])))
  await assert.rejects(context.inflate(new Blob([gzipSync(source).subarray(0,-20)])))
})
test('browser code does not iterate streams directly',()=>{
  // These loops run in Node over process streams or readline.
  const node=/^(blood-native\/transport\/delivery-check|experiments\/living\/native-stream|sdk\/limits\/uhd|sdk\/panorama\/bench-portable|sdk\/study\/power|studio\/agent\/(http|mcp)|studio\/maps\/check)\.mjs$|\.test\.mjs$/
  const files=execFileSync('git',['ls-files','*.mjs','*.js','*.html'],{cwd:root,encoding:'utf8'}).trim().split('\n')
  const found=[]
  for(const file of files){
    if(node.test(file))continue
    for(const [,subject] of readFileSync(new URL(file,root),'utf8').matchAll(/for await\s*\(\s*(?:const|let|var)\s+[^;]*?\s+of\s+([^\n]{0,60})/g))
      if(!subject.startsWith('chunksOf('))found.push(file+': '+subject)
  }
  assert.deepEqual(found,[])
})
test('browser code has a fallback for recent built-ins',()=>{
  // Chrome 118 lacks withResolvers. The base64 methods are newer still.
  const files=execFileSync('git',['ls-files','web','sdk','studio','present','experiments'],{cwd:root,encoding:'utf8'}).trim().split('\n')
  const found=[]
  for(const file of files){
    if(!/\.(mjs|js|html)$/.test(file)||/\.test\.mjs$|(^|[/-])(check|bench|journey)[^/]*$/.test(file))continue
    for(const line of readFileSync(new URL(file,root),'utf8').split('\n'))
      if(/Promise\.withResolvers\(|Uint8Array\.fromBase64\(|\.toBase64\(/.test(line)&&
        !/typeof Uint8Array\.fromBase64|if\(bytes\.toBase64\)/.test(line))found.push(file+': '+line.trim().slice(0,80))
  }
  assert.deepEqual(found,[])
})
