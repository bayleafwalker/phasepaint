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
import {clipRecording,readProject,writeProject} from './project.mjs'
import {recordings} from './post/bind.mjs'
import {makeCapture} from '../../experiments/materials/host/capture.mjs'
import {record} from '../../experiments/materials/recording/trace.mjs'

const read=path=>readFile(new URL(path,import.meta.url))
const wasm=await read('../../experiments/living/lifeblood/life.wasm')
const tmp=await mkdtemp(join(tmpdir(),'phasepaint-tests-'))
const generated=await publish(tmp)
const book=JSON.parse((await readFile(join(tmp,'index.html'),'utf8')).match(/id="book">(.+?)<\/script>/)[1])
const load=async file=>readFile(join(tmp,file))
const talkPage=await load('index.html'),wallPage=await load('painting/index.html')
test('reading view shares the first caption, escapes later ones and keeps a cover with its work',()=>{
  const [first,second]=book.slides
  const model={...book,poster:undefined,slides:[{...first,title:'First heading',body:'Only once'},
    {...second,title:'<i>Later</i>',body:'<script>run()</script>'}]}
  const still={work:first.work,webp:'AA==',alt:'A "held" moment'}
  const text=page(model,{offline:true,still})
  assert.equal(text.match(/Only once/g).length,2) // visible text and the book
  assert.match(text,/class="transcript"/)
  assert.match(text,/<h2 dir="auto">&lt;i&gt;Later&lt;\/i&gt;<\/h2>/)
  assert.doesNotMatch(text,/<script>run\(\)<\/script>/)
  assert.match(text,/alt="A &quot;held&quot; moment"/)
  assert.equal(text.match(/data:image\/webp;base64,AA==/g).length,1)
  assert.doesNotMatch(page(model,{still:{...still,work:'other'}}),/data:image\/webp/)
  assert.throws(()=>page(model,{still:{...still,webp:'" onerror="bad'}}),/Invalid cover/)
  assert.throws(()=>page(model,{still:{...still,webp:'A'.repeat(65540)}}),/Invalid cover/)
})

test('Present and Player use public names while the media identifiers remain unchanged',()=>{
  assert.ok(talkPage.includes('Phasepaint Present'),'Missing Present title')
  assert.ok(wallPage.includes('Phasepaint Player'),'Missing Player title')
  for(const s of book.slides)assert.doesNotMatch(s.body,/\b(?:Blood|Lifeblood|Phaseblood)\b/i)
  assert.match(book.engine.path,/^assets\/life-[0-9a-f]{16}\.wasm$/)
  for(const file of book.works)assert.ok(file.program.path.endsWith('.qfp.gz'))
})
const original=await Promise.all(works.map(work=>read(work.src)))
const players=await Promise.all(original.map(bytes=>openProgram(wasm,gunzipSync(bytes))))
const inline=structuredClone(book)
for(const file of [inline.engine,...inline.works.map(w=>w.program)])file.data=(await load(file.path)).toString('base64')
await rm(tmp,{recursive:true})

test('the same frame describes the selected crop, ink, recording and independent events',()=>{
  const [boat,office,sorting]=book.works.map((w,i)=>playback(w,players[i]))
  boat.set(0,[0],287,false)
  assert.doesNotMatch(boat.frame(0).alt,/eastern turn/)
  boat.set(0,[0],288,false)
  assert.match(boat.frame(0).alt,/traveller.*lights are on.*eastern turn/)
  boat.apply(0,{ink:1})
  const detail=boat.frame(0,undefined,book.slides[1].alt)
  assert.match(detail.alt,/windows.*lights are off.*eastern turn/)
  assert.doesNotMatch(detail.alt,/traveller|lights are on/)
  boat.set(0,[0],360,false)
  assert.doesNotMatch(boat.frame(0).alt,/eastern turn/)
  office.apply(0,book.works[1].start)
  assert.match(office.frame(0).alt,/57 waiting\.$/)
  const replacement=Array(111).fill(0)
  assert.match(office.frame(0,replacement).alt,/0 waiting\.$/)
  assert.match(office.frame(0).alt,/57 waiting\.$/)
  sorting.set(0,[0,1],20,false)
  const original=sorting.frame(0).alt
  assert.equal(original,book.works[2].alt)
  sorting.set(0,[1],21,false)
  assert.match(sorting.frame(0).alt,/lower run/)
  assert.doesNotMatch(sorting.frame(0).alt,/upper run/)
  sorting.set(0,[0],21,false)
  assert.match(sorting.frame(0).alt,/upper run.*lower run/)
  sorting.set(0,[0,1],20,false)
  assert.equal(sorting.frame(0).alt,original)
})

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

test('reject empty, malformed and unbounded event, palette and crop descriptions',()=>{
  const b=structuredClone(book),boat=b.works[0],track=boat.tracks[0]
  for(const text of ['  ',17,'X'.repeat(421)]){
    track.eventText={'east-turn':text}
    assert.throws(()=>checkSlides(b),/event description/)
  }
  delete track.eventText
  boat.ink.alt=['only the first state']
  assert.throws(()=>checkSlides(b),/ink description/)
  delete boat.ink.alt
  b.slides[1].alt=''
  assert.throws(()=>checkSlides(b),/view description/)
  delete b.slides[1].alt
  checkSlides(b)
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

test('one project can keep two readings of the same painting without altering either program',()=>{
  const {once,retries}=recordings(),station=book.works[1],rack=station.tracks[0]
  const original=clipRecording(retries,rack),empty=clipRecording(once,rack)
  assert.deepEqual(original,rack.values)
  assert.deepEqual([...new Set(empty)],[0])
  const slide=book.slides[3]
  const next={...slide,id:'view-1',view:'post',title:'One attempt',waiting:empty,
    vector:[[100,false],[17,true],[5,false]]}
  const working={...book,slides:[slide,next]}
  const bytes=new TextEncoder().encode(writeProject(working))
  assert.ok(bytes.length<1800)
  assert.ok(!writeProject(working).includes('assets/'))
  const restored=readProject(bytes,book.slides,book.works)
  assert.deepEqual(restored[1],next)
  assert.equal(writeProject({...working,slides:restored}),writeProject(working))
  const session=playback(station,players[1])
  session.apply(0,next)
  const first=session.frame(0).pixels.slice()
  const second=session.frame(0,restored[1].waiting).pixels.slice()
  assert.notDeepEqual(first,second)
  assert.deepEqual(second,players[1].drawPhases([[0,61],[17,576],[5,288]]))
  assert.deepEqual(first,session.frame(0).pixels)
  for(const [length,n] of [[110,0],[111,61]]){
    const bytes=makeCapture('Test',0,record(length,8,100,()=>[n,n,0,0,0,0,0,0]))
    assert.throws(()=>clipRecording(bytes,rack),/eleven seconds|sixty slots/)
  }
})

test('the multilingual harbour project preserves the text and the two recorded handout views',async()=>{
  const project=await read('cross/Harbour.phasepaint.json')
  const slides=readProject(project,book.slides,book.works)
  assert.deepEqual(JSON.parse(writeProject({...book,slides})),JSON.parse(project))
  assert.deepEqual(slides.map(s=>s.work),['ferry','ferry','station','station'])
  assert.match(slides[0].body,/\?\nKatso/)
  assert.match(slides[1].title,/船室/)
  assert.match(slides[2].body,/٥٧/)
  const ferry=playback(book.works[0],players[0])
  for(const s of slides.slice(0,2)){
    ferry.apply(0,s)
    assert.deepEqual(ferry.current(0).vector,[[288,false],[0,true],[0,true]])
  }
  for(const [i,n] of [57,49].entries()){
    const station=playback(book.works[1],players[1])
    station.apply(0,slides[i+2])
    const pixels=station.frame(0).pixels.slice()
    assert.deepEqual(pixels,players[1].drawPhases([[n,61],[0,1],[0,1]]))
  }
})

test('a project may change content but cannot replace programs, select files or overrun clocks',()=>{
  const original=JSON.parse(writeProject(book))
  const decode=project=>readProject(new TextEncoder().encode(JSON.stringify(project)),book.slides,book.works)
  for(const invalid of [{id:'post'},{id:'../test'},{view:'https://example.org'},{program:'script.js'},
    {title:[]},{body:'a'.repeat(421)},{ink:2},{vector:[[0,1]]},{vector:[[1152,false]]},
    {controls:[{tracks:[1]}]},{waiting:[1]}]){
    const data=structuredClone(original)
    Object.assign(data.slides[0],invalid)
    assert.throws(()=>decode(data),/Invalid/)
  }
  for(const waiting of [Array(111).fill(61),Array(110).fill(1),[null],{},'raw']){
    const data=structuredClone(original)
    data.slides[3].waiting=waiting
    assert.throws(()=>decode(data),/Invalid/)
  }
  assert.throws(()=>decode({...original,art:{}}),/edition/)
  assert.throws(()=>decode({...original,format:'phasepaint.slides/9'}),/Invalid/)
  assert.throws(()=>decode({...original,slides:[]}),/Invalid/)
  assert.throws(()=>readProject(new Uint8Array(256*1024+1),book.slides,book.works),/Invalid/)
})
