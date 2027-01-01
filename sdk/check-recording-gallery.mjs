import {chromium} from 'playwright'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {crc32} from 'node:zlib'
import assert from 'node:assert/strict'
import {build} from './build.mjs'
import {fixtures} from './portable-check.mjs'
import {openEdition} from './request.mjs'
import {compileTake} from './take.mjs'
import {advanceGalleryMark,saveGalleryMark,restoreGalleryMark} from './recording-gallery.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-gallery-take-'))
const path=name=>join(root,name)
const native=process.env.PLAYER??'sdk/native/out/mole'
const names=['pn','lfb','qfp1','lfd','qfp2']
const entries=[]
const mark=path('resume.tg')
let checks=0
function run(key,recording=key,painting=key){
  return spawnSync(native,[path(painting+'.pp'),'--resume-gallery',path(recording+'.tk'),mark,key])
}
async function visit(keys,position,play,partial=false){
  const browser=await chromium.launch({executablePath:process.env.CHROME})
  try{
    const page=await browser.newPage()
    const errors=[]
    page.on('pageerror',e=>errors.push(String(e)))
    await page.route('**/*',route=>{
      const name=new URL(route.request().url()).pathname.slice(1)
      return name?route.fulfill({path:path(name)}):route.fulfill({contentType:'text/html',body:'<!doctype html><body>'})
    })
    await page.goto('https://gallery.test/')
    const output=await page.evaluate(async({keys,position,play,partial})=>{
      const {recordingGallery}=await import('./recording-gallery.mjs')
      const {playbackPool}=await import('./playback.mjs')
      const workers=[],failures=[]
      window.Worker=class extends Worker{
        constructor(...args){super(...args);workers.push(this)}
      }
      const budget={workers:2,maxDecodedBytes:80*1048576,responseTimeoutMs:5000}
      const pool=playbackPool(budget)
      const read=async name=>new Uint8Array(await (await fetch(name)).arrayBuffer())
      const entries=await Promise.all(keys.map(async key=>({
        key,source:await read(key+'.pp'),take:await read(key+'.tk'),
        canvas:document.body.appendChild(document.createElement('canvas')),
        options:{limits:{maxPixels:2048,maxBytes:2*1048576,maxDecodedBytes:16*1048576}}
      })))
      const options={position:Uint8Array.from(position),pool,allowMissing:partial,
        onError:(e,b)=>failures.push([e.message,b])}
      const fresh=()=>entries.map(e=>({...e,canvas:document.createElement('canvas')}))
      const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
      const empty=p=>{
        if(Object.values(p.stats()).some(Boolean))throw Error('Leaked reservations')
      }
      try{
        const invalid=entries.map(e=>({...e}))
        invalid.at(-1).take=invalid.at(-1).take.slice()
        invalid.at(-1).take[9]^=1
        await recordingGallery(invalid,options).then(()=>{throw Error('accepted revision')},e=>{
          if(!e.message.includes('changed'))throw e
        })
        let gallery=await recordingGallery(entries,options)
        try{
          if(play){
            await gallery.play()
            await new Promise(done=>setTimeout(done,150))
          }
          if(play){
            const before=gallery.checkpoint()
            let stopped
            if(!partial){
              // A terminated Worker sends no error. Lose the response to
              // a pause and check that timeout latency is never added.
              workers[0].terminate()
              const pending=gallery.save()
              stopped=gallery.checkpoint()
              await pending.then(()=>{throw Error('lost worker replied')},error=>{
                if(!/timed out/.test(error.message))throw error
              })
            }else{
              // The remaining rows include an absent recording.
              pool.close()
              stopped=gallery.checkpoint()
            }
            await gallery.close()
            empty(pool)
            if(failures.length!==1||!same(stopped,failures[0][1]))throw Error('Lost failure position')
            failures[0][1].fill(0)
            if(!same(gallery.checkpoint(),stopped))throw Error('Mutable checkpoint')
            const short=playbackPool({...budget,maxViews:1})
            try{
              await gallery.reopen(fresh(),{pool:short}).then(()=>{throw Error('overcommitted')},e=>{
                if(!/view limit/.test(e.message))throw e
              })
              empty(short)
            }finally{short.close()}
            if(!same(gallery.checkpoint(),stopped))throw Error('Failed admission changed time')
            const replacement=partial?null:pool
            const next=fresh()
            if(!replacement)for(const e of next)e.options={...e.options,thread:'main'}
            gallery=await gallery.reopen(next,{pool:replacement})
            if(!same(await gallery.save(),stopped))throw Error('Recovery changed time')
            const {restoreGalleryMark}=await import('./recording-gallery.mjs')
            const time=async b=>(await restoreGalleryMark(entries,b,{allowMissing:partial})).times.get(keys[0])
            if(await time(stopped)<await time(before))throw Error('Clock reversed')
            if(failures.length!==1)throw Error('Duplicate failure')
          }
          const saved=await gallery.save()
          const views=[]
          for(const key of keys){
            const state=await gallery.snapshot(key,{pixels:true})
            views.push({key,us:String(state.timeUs),pixels:[...state.pixels],events:state.events})
          }
          return {position:[...saved],missing:gallery.missing,views}
        }finally{await gallery.close()}
      }finally{pool.close()}
    },{keys,position:[...position],play,partial})
    assert.deepEqual(errors,[])
    const saved=Buffer.from(output.position)
    writeFileSync(mark,saved)
    const {times}=await restoreGalleryMark(entries.map(({timeUs,...rest})=>rest),saved)
    assert.deepEqual(output.missing.sort(),names.filter(k=>!keys.includes(k)).sort())
    for(const {key,us,pixels,events} of output.views){
      assert.equal(times.get(key),BigInt(us))
      const result=run(key)
      assert.equal(result.status,0,result.stderr.toString())
      assert.ok(result.stdout.equals(Buffer.from(pixels)),key)
      assert.deepEqual(result.stderr.toString().split('\n').filter(Boolean),events)
      const py=spawnSync('python3',['-B','sdk/independent/take.py',path(key+'.pp'),path(key+'.tk'),'--gallery',mark,key])
      assert.equal(py.status,0,py.stderr.toString())
      assert.ok(result.stdout.equals(py.stdout))
      assert.ok(result.stderr.equals(py.stderr))
      checks++
    }
    return saved
  }finally{await browser.close()}
}
try{
  await build(root)
  fixtures(root)
  for(const [i,key] of names.entries()){
    const source=readFileSync(path(key+'.pp'))
    const scene=await openEdition(source,{life:readFileSync(path('life.wasm')),indexed:readFileSync(path('pack.wasm'))})
    const base={outputWidth:64,outputHeight:32}
    const take=compileTake(scene,[{us:0,request:base},{us:50000,request:{...base,outputWidth:48,sample:10n}},
      {us:110000,request:{...base,sample:288n}}])
    scene.close()
    writeFileSync(path(key+'.tk'),take)
    entries.push({key,source,take,timeUs:BigInt(i*101)})
  }
  const initial=await saveGalleryMark(entries)
  assert.deepEqual(await saveGalleryMark([...entries].reverse()),initial)
  const members=entries.map(({timeUs,...rest})=>rest)
  const decode=(b,subset=members)=>restoreGalleryMark(subset,b)
  await assert.rejects(decode(initial,members.slice(1)),/Missing/)
  await assert.rejects(saveGalleryMark(entries,{maxBytes:1}),/budget/)
  writeFileSync(mark,initial)
  assert.equal(run('absent','lfb','lfb').status,2)
  assert.equal(run('lfb','lfd').status,2)
  assert.equal(run('lfb','lfb','lfd').status,2)
  for(const mutate of [
    b=>b.writeUInt32LE(128,4),b=>b[0]^=1,b=>b.fill(0,8,72),
    b=>b[8]=47,b=>b[71]=70,b=>b.copy(b,8+144,8,72),
    b=>b[8+144*4+100]^=1,b=>b[8+144*4]=65
  ]){
    const b=Buffer.from(initial)
    mutate(b)
    b.writeUInt32LE(crc32(b.subarray(0,-4)),b.length-4)
    await assert.rejects(decode(b))
    writeFileSync(mark,b)
    assert.equal(run('lfb').status,2)
    const bad=spawnSync(native,['--advance-gallery',mark,'1'])
    assert.equal(bad.status,2)
    assert.equal(bad.stdout.length,0)
  }
  const advance=(b,elapsed)=>{
    writeFileSync(mark,b)
    const result=spawnSync(native,['--advance-gallery',mark,String(elapsed)])
    assert.equal(result.status,0,result.stderr.toString())
    assert.ok(result.stdout.equals(advanceGalleryMark(b,elapsed)))
    return result.stdout
  }
  const ceiling=2n**64n-1n
  const many=Array.from({length:128},(_,i)=>({...entries[1],key:String(i).padStart(64,'0'),timeUs:ceiling-BigInt(i)}))
  const full=await saveGalleryMark(many)
  assert.equal(full.length,18444)
  const saturated=advance(full,64)
  const {times:ends}=await restoreGalleryMark(many.map(({timeUs,...m})=>m),saturated)
  for(const [key,t] of ends)assert.equal(t,ceiling-BigInt(Math.max(0,Number(key)-64)))
  assert.equal(run(many[127].key,'lfb','lfb').status,0)
  assert.throws(()=>advanceGalleryMark(initial,-1))
  assert.throws(()=>advanceGalleryMark(initial,ceiling+1n))
  const first=await visit(names,initial,true)
  const partial=await visit(names.slice(1),first,true,true)
  const continued=advance(partial,1234567n)
  const last=await visit([...names].reverse(),continued,false)
  assert.deepEqual(last,continued)
  const {times}=await decode(last)
  const elapsed=times.get(names[0])
  assert.ok(elapsed>=1484567n)
  for(const {key,timeUs} of entries)assert.equal(times.get(key),timeUs+elapsed)
  console.log({checks,bytes:last.length,elapsed,processes:3})
}finally{rmSync(root,{recursive:true,force:true})}
