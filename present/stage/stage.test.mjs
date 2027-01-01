import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {gunzipSync} from 'node:zlib'
import {openProgram} from '../../experiments/living/lifeblood/program.mjs'
import {publish,checkSlides} from './build.mjs'
import {works} from './talk.mjs'
import {decodeView,encodeView,playback,watch} from './time.mjs'
import {library,readAsset} from './media.mjs'
import {page} from './shell.mjs'

const read=path=>readFile(new URL(path,import.meta.url))
const wasm=await read('../../experiments/living/lifeblood/life.wasm')
const tmp=await mkdtemp(join(tmpdir(),'phasepaint-tests-'))
const generated=await publish(tmp)
const book=JSON.parse((await readFile(join(tmp,'index.html'),'utf8')).match(/id="book">(.+?)<\/script>/)[1])
const load=async file=>readFile(join(tmp,file))
const original=await Promise.all(works.map(work=>read(work.src)))
const players=await Promise.all(original.map(bytes=>openProgram(wasm,gunzipSync(bytes))))
const inline=structuredClone(book)
for(const file of [inline.engine,...inline.works.map(w=>w.program)])file.data=(await load(file.path)).toString('base64')
await rm(tmp,{recursive:true})

test('the publisher copies every program and engine byte for byte',async()=>{
  const credit=book.slides.at(-1).body
  for(const size of [wasm.length,original[0].length])assert.ok(credit.includes(size.toLocaleString('en-US')))
  assert.deepEqual(Buffer.from(await readAsset(inline.engine)),wasm)
  const media=library(inline)
  for(const [i,w] of inline.works.entries()){
    const p=await media.open(w.id)
    assert.equal(p,await media.open(w.id))
    assert.deepEqual(Buffer.from(await readAsset(w.program)),original[i])
    assert.deepEqual(p.draw(301),players[i].draw(301))
  }
  assert.throws(()=>media.open('../source'))
  assert.ok(!JSON.stringify(generated).includes('/projects/'))
})

test('media failures are recoverable and a corrupted file or expanded size cannot silently play',async()=>{
  const config=structuredClone(inline)
  const media=library(config)
  const asset=config.works[0].program
  const good=asset.data
  asset.data=good.slice(0,40)+(good[40]==='a'?'b':'a')+good.slice(41)
  await assert.rejects(media.open('ferry'),/Wrong revision/)
  asset.data=good
  asset.raw--
  await assert.rejects(media.open('ferry'),/Oversize/)
  asset.raw+=2
  await assert.rejects(media.open('ferry'),/Incomplete/)
  asset.raw--
  assert.deepEqual((await media.open('ferry')).draw(100),players[0].draw(100))
})

test('reject dangling slides, out-of-bounds views and invalid clock controls before publishing',()=>{
  for(const patch of [{id:'post'},{work:'unknown'},{crop:[0,0,161,80]},
    {vector:[[1152,true]]},{controls:[{tracks:[4]}]},
    {controls:[{tracks:[0,1]}]},{controls:[{tracks:[0],cue:-1}]}]){
    const b=structuredClone(book)
    Object.assign(b.slides[0],patch)
    assert.throws(()=>checkSlides(b),/Invalid/)
  }
  const b=structuredClone(book)
  b.slides[0].title='</h1><script>alert(1)</script>'
  b.slides[2].body='</script><img src=x onerror=alert(1)>'
  const html=page(b,{offline:true})
  assert.ok(!html.includes('<script>alert')&&!html.includes('<img src=x'))
  assert.equal(JSON.parse(html.match(/id="book">(.+?)<\/script>/)[1]).slides[0].title,b.slides[0].title)
})

test('a pinned sample survives five minutes, a cold link, an independently moving lamp and a pause',()=>{
  const work=book.works[1],p=players[1],session=playback(work,p)
  const time=watch(0)
  time.stop(600,false)
  session.apply(0,{vector:[[100,false],[0,true],[0,true]]})
  const a=session.frame(0),led=a.pixels.slice(),now=time.read(301100),b=session.frame(now)
  assert.deepEqual(a.phases[0],[57,61])
  assert.deepEqual(b.phases[0],[57,61])
  assert.notDeepEqual(led,b.pixels)
  const expected=b.pixels.slice(),link=encodeView(session.current(now))
  const copy=playback(work,p)
  copy.apply(44,decodeView(work,link))
  assert.deepEqual(copy.frame(44).phases,b.phases)
  assert.deepEqual(copy.frame(44).pixels,expected)
  time.stop(301100,true)
  assert.equal(time.read(401100),now)
  time.stop(401100,false)
  assert.equal(time.read(401103),now+3)
  copy.set(44,[0],100,true)
  assert.deepEqual(copy.frame(144).phases[0],[49,61])
  assert.deepEqual(copy.frame(744).phases[0],[0,61])
  assert.equal(copy.frame(5000).state[0][1],false)
  for(const bad of ['0.1.1','0.111.0.0','1.2.0.0','0.01.1.1','a.2.0.0','0.1.0.0.0','0.0.0.-1','0.1.0.1/9'])
    assert.equal(decodeView(work,bad),null)
})

test('both letter histories can be inspected at their first divergent pose',()=>{
  const p=players[2],session=playback(book.works[2],p)
  session.apply(0,{vector:[[20,false],[20,false]]})
  assert.deepEqual(session.frame(0).events,[])
  assert.equal(session.frame(0).delay,Infinity)
  session.set(0,[0,1],null,true)
  assert.deepEqual(session.frame(249).events,[])
  assert.deepEqual(session.frame(250).events,['ack','dead'])
  session.set(300,[1],20,false)
  assert.deepEqual(session.frame(9000).events,['ack'])
  assert.deepEqual(session.frame(9000).state.map(s=>s[0]),[31,20])
})

test('a host may sleep only across genuinely identical native poses',()=>{
  for(const i of [0,1]){
    const work=book.works[i],p=players[i],session=playback(work,p)
    session.apply(0,{vector:work.tracks.map((t,j)=>i===1&&!j?[100,false]:[0,true])})
    let now=0,draws=0
    while(now<16000){
      const f=session.frame(now),pixels=f.pixels.slice()
      assert.ok(f.delay>0&&Number.isFinite(f.delay))
      for(let ms=1;ms<f.delay-1e-6;ms+=1000/p.hz){
        const full=session.frame(now+ms)
        assert.deepEqual(full.pixels,pixels)
        assert.deepEqual(full.events,f.events)
      }
      now+=f.delay+.0001
      draws++
    }
    assert.ok(draws>100&&draws<800,draws+' draws')
  }
})
