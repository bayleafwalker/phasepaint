// Run the same reader and adversarial corpus in Node or isolated Chromium.
import {readFileSync as file} from 'node:fs'
import {join} from 'node:path'

const root=process.argv[2]
const plan=JSON.parse(file(join(root,'plan.json')))
const assets=new Map()
for(const path of ['program.mjs','life.wasm'])
  assets.set('/'+path,file(new URL('../../experiments/living/lifeblood/'+path,import.meta.url)))
assets.set('/revision.mjs',file(new URL('revision.mjs',import.meta.url)))
for(const {base,patch,target} of plan)for(const path of [base,patch,target]){
  if(path && !assets.has('/'+path))assets.set('/'+path,file(join(root,path)))
}

async function run({plan,node}){
  const read=node?globalThis.loadAsset:async p=>new Uint8Array(await (await fetch('/'+p)).arrayBuffer())
  const {applyRevision}=await import(node?node.revision:'/revision.mjs')
  const {openProgram}=await import(node?node.reader:'/program.mjs')
  const wasm=await read('life.wasm')
  const timings={}
  for(const {name,base,patch,target,sha256} of plan){
    const raw=await read(base), delta=await read(patch)
    if(!target){
      let failed=false
      try{await applyRevision(raw,delta,sha256)}catch{failed=true}
      if(!failed)throw Error('Reader accepted '+name)
      continue
    }
    const original=raw.slice()
    const expected=await read(target)
    const gzip=await read(target+'.gz')
    const same=(a,b)=>a.length===b.length && a.every((v,i)=>v===b[i])
    const full=async()=>new Uint8Array(await new Response(new Blob([gzip]).stream()
      .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
    const restored=await applyRevision(raw,delta,sha256)
    if(!same(original,raw)||!same(expected,restored)||!same(await full(),expected))
      throw Error('Wrong reconstruction '+name)
    const frames=new Uint8Array(24*new DataView(expected.buffer).getUint32(4,true)*new DataView(expected.buffer).getUint32(8,true))
    let cursor=0
    const a=await openProgram(wasm,restored), b=await openProgram(wasm,expected)
    for(const tick of [0,1,71,288,2**53-1,0]){
      const pixels=a.draw(tick)
      if(!same(pixels,b.draw(tick)))throw Error('Wrong frame '+name)
      frames.set(pixels,cursor)
      cursor+=pixels.length
    }
    const samples=[]
    for(let i=0;i<8;i++){
      const row=[]
      for(const mode of i%2?[1,0]:[0,1]){
        const start=performance.now()
        const result=mode?await applyRevision(raw,delta,sha256):await full()
        row[mode]=Number((performance.now()-start).toFixed(4))
        if(!same(result,expected))throw Error('Run changed '+name)
      }
      samples.push(row)
    }
    const id=await crypto.subtle.digest('SHA-256',frames)
    timings[name]={samples,frames:Array.from(new Uint8Array(id),x=>x.toString(16).padStart(2,'0')).join('')}
  }
  return timings
}

for(const {target} of plan)if(target)
  assets.set('/'+target+'.gz',file(join(root,target+'.gz')))
if(process.env.CHROME){
  const {chromium}=await import('playwright')
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']})
  try{
    const page=await browser.newPage()
    const origin='https://revision.test'
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin!==origin)return route.abort()
      if(url.pathname==='/')return route.fulfill({body:'<!doctype html>',contentType:'text/html'})
      const body=assets.get(url.pathname)
      if(!body)return route.abort()
      return route.fulfill({body,contentType:url.pathname.endsWith('.mjs')?'text/javascript':'application/octet-stream'})
    })
    await page.goto(origin)
    console.log(JSON.stringify({version:browser.version(),timings:await page.evaluate(run,{plan})}))
  }finally{await browser.close()}
}else{
  globalThis.loadAsset=p=>new Uint8Array(assets.get('/'+p))
  const node={revision:new URL('revision.mjs',import.meta.url).href,
    reader:new URL('../../experiments/living/lifeblood/program.mjs',import.meta.url).href}
  console.log(JSON.stringify({version:process.version,timings:await run({plan,node})}))
}
