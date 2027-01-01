import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {digest} from './device/trial.mjs'
import {comparePage,inspect,inspectWebsite,searchHash} from './verify-site.mjs'

const receipt=name=>JSON.parse(readFileSync(new URL(name+'.json',import.meta.url)))
test('the first hosted belt edition preserved the six source files and the two independent positions',()=>{
  const hosted=receipt('counter/hosted'),local=receipt('counter/loopback')
  const {url,hashes,matches,insertions}=hosted.delivery
  assert.equal(url,'https://kotona.app/which-letter/')
  assert.deepEqual(hosted.bytes,local.bytes)
  assert.deepEqual(hosted.frames,local.frames)
  assert.equal(Object.keys(hosted.frames).length,8)
  assert.equal(hashes['index.html'],'54f9a2f0d1b8951be6c0ed6338318b67450068134b6ed0c1487db5925b5ed0fb')
  assert.deepEqual(matches.sort(),Object.keys(local.bytes).filter(x=>x!=='index.html').sort())
  assert.equal(insertions.length,1)
  const [{file,received,extra}]=insertions
  assert.equal(file,'index.html')
  assert.equal(extra.sha256,searchHash)
  assert.equal(received,local.bytes[file]+458)
  for(const [run,total,requests] of [[hosted,37200,6],[local,35878,5]]){
    assert.equal(run.files.length,requests)
    assert.equal(run.files.reduce((sum,row)=>sum+row.body,0),total)
    assert.equal(run.body,total)
    for(const {poster} of Object.values(run.reading))assert.equal(poster,local.frames['site-first'])
  }
  const project=receipt('proof/belts-project')
  assert.deepEqual(project.map(x=>x.width),[320,1400])
  for(const {before,aligned,url,overflow} of project){
    assert.equal(overflow,0)
    assert.equal(before,local.frames['site-first'])
    assert.equal(aligned,local.frames['site-evidence'])
    assert.equal(url,'/which-letter/#first/p0.168h.14h')
    assert.notEqual(before,aligned)
  }
})

test('only an explicitly reviewed insertion can explain a delivered HTML difference',async()=>{
  const text='<head><link rel="icon"></head><script src="play.js"></script>'
  const bytes=Buffer.from(text)
  const tag='<meta name="sample">'
  const hash=digest(Buffer.from(tag))
  const withMeta=Buffer.from(text.replace('<link',tag+'<link'))
  assert.equal(comparePage(bytes,bytes),null)
  assert.deepEqual(comparePage(bytes,withMeta,hash),{offset:6,bytes:tag.length,sha256:hash})
  assert.throws(()=>comparePage(bytes,withMeta),/differs/)
  assert.throws(()=>comparePage(bytes,withMeta,searchHash),/Unrecognized/)
  assert.throws(()=>comparePage(bytes,Buffer.from(text+tag),hash),/Unrecognized/)
  assert.throws(()=>comparePage(bytes,Buffer.from(withMeta.toString().replace('play.js','evil.js')),hash),/Additional/)
  await assert.rejects(inspect('unused','https://example.org/',true),/limited/)
})

test('a portable website keeps the exact files and transport headers on the public host',async t=>{
  const origin='https://kotona.app/which-letter/'
  const wasm='life-1234567890abcdef.wasm',pack='counter-0123456789abcdef.qfp.gz'
  const files=Object.fromEntries(['index.html','stage.css','play.js','license.txt',wasm,pack]
    .map(name=>[name,Buffer.from('local '+name)]))
  let patch={}
  const calls=[]
  t.mock.method(globalThis,'fetch',async(address,options)=>{
    assert.equal(options.redirect,'error')
    assert.ok(address.href.startsWith(origin))
    const name=address.href.slice(origin.length)||'index.html'
    calls.push(name)
    const type={'index.html':'text/html','stage.css':'text/css','play.js':'text/javascript',[wasm]:'application/wasm'}
    const headers={'content-type':type[name]??'application/octet-stream',
      'content-security-policy':"script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data:",
      'cache-control':[wasm,pack].includes(name)?'public, max-age=31536000, immutable':'max-age=0'}
    const change=patch[name]
    return new Response(change?.body??files[name],{headers:{...headers,...change?.headers}})
  })
  await assert.rejects(inspectWebsite(files,origin+'other/',true),/limited/)
  await assert.rejects(inspectWebsite({...files,'../other':Buffer.from('bad')},origin),/filename/)
  assert.deepEqual(calls,[])
  const report=await inspectWebsite(files,origin)
  assert.deepEqual(report.matches.sort(),Object.keys(files).sort())
  assert.deepEqual(report.insertions,[])
  assert.equal(report.hashes[pack],digest(files[pack]))
  for(const [name,change] of [
    [pack,{headers:{'content-encoding':'gzip'}}],
    [pack,{headers:{'cache-control':'max-age=0'}}],
    [wasm,{headers:{'content-type':'application/octet-stream'}}],
    ['stage.css',{headers:{'cache-control':'immutable'}}],
    ['index.html',{headers:{'content-security-policy':"script-src 'unsafe-inline'"}}],
    ['index.html',{body:Buffer.from('different HTML')}],
    ['play.js',{body:Buffer.from('different player')}]
  ]){
    patch={[name]:change}
    await assert.rejects(inspectWebsite(files,origin),{name:'AssertionError'})
  }
})
