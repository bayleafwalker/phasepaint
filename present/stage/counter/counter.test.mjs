import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,openSync,closeSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {observations} from '../../../experiments/materials/event/posix/study.mjs'
import {openProgram} from '../../../experiments/living/lifeblood/program.mjs'
import {prepare,renderValidated} from '../../../experiments/living/render.mjs'
import {compilePainting,transport} from '../compile.mjs'
import {page} from '../shell.mjs'
import {playback} from '../time.mjs'
import {bind} from './bind.mjs'
import {painting,poses,dock,stride,hz} from './scene.mjs'
import * as score from './score.mjs'

const read=path=>readFileSync(new URL(path,import.meta.url))
const pack=read('which-letter.qfp.gz')
const source=painting(bind())
const scene=prepare(source.scene)
const p=await openProgram(read('../../../experiments/living/lifeblood/life.wasm'),gunzipSync(pack))
const turns=(a,b)=>[[a,poses],[b,poses]]
const order=[[1,2,3,4,5,6,7,8],[8,1,2,3,4,5,6,7]]
const event=(row,i)=>i%stride<dock?[]:[(row?'priority':'ordinary')+'-b'+order[row][Math.floor(i/stride)]]
const expected=(a,b)=>[...event(0,a),...event(1,b)]
// Traverse every position on both clocks with different partners. Also
// include the synchronized presentation and all stopped pickup pairs.
const pairs=Array.from({length:poses},(_,i)=>[i,poses-1-i])
for(let i=0;i<poses;i++)pairs.push([i,i])
for(let a=dock;a<poses;a+=stride)for(let b=dock;b<poses;b+=stride)pairs.push([a,b])

test('bind only the measured pair with matching counters and different first letters',()=>{
  const {early,priority,late}=observations()
  assert.deepEqual(bind().map(r=>r.order),order)
  assert.throws(()=>bind({early,priority:late}),/counter files/)
  assert.throws(()=>bind({early,priority:early}),assert.AssertionError)
  assert.throws(()=>painting([{clock:'priority',order:[1,2,3,4,5,6,7,7]}]),/pickup/)
  assert.equal(priority.events[20].ns,10000082011)
})

function pixel(pixels,x,y){
  const k=4*(y*p.width+x)
  return (pixels[k]<<16)+(pixels[k+1]<<8)+pixels[k+2]
}

test('the first and eighth letters actually swap places in the two intake windows',()=>{
  const check=(a,b,upper,lower)=>{
    const view=p.drawPhases(turns(a,b))
    assert.equal(pixel(view,29,42),upper)
    assert.equal(pixel(view,29,106),lower)
  }
  const last=dock+7*stride,dark=0x1c2946,cream=0xfff2ca,orange=0xff754a
  check(0,0,dark,dark)
  check(dock,dock,cream,orange)
  check(last,dock,orange,orange)
  check(last,last,orange,cream)
  assert.throws(()=>check(last,dock,orange,cream),assert.AssertionError)
  assert.equal(pixel(p.drawPhases(turns(7,7)),134,82),orange,'letter flying over the tug')
})

test('independent source painting, active events and Wasm agree at every position',()=>{
  for(const [a,b] of pairs){
    const vector=turns(a,b)
    const actual=p.drawPhases(vector)
    assert.deepEqual(p.eventsAtPhases(vector),expected(a,b))
    const wanted=renderValidated(scene,{ordinary:vector[0],priority:vector[1]})
    assert.ok(Buffer.from(actual).equals(Buffer.from(wanted)),'pixels at '+a+', '+b)
  }
  for(const [a,b] of [[dock,dock],[0,0],[poses-1,poses-1]]){
    assert.deepEqual(p.eventsAtPhases(turns(a-poses,b+poses)),expected(a,b))
    assert.deepEqual(p.drawPhases(turns(a-poses,b+poses)),p.drawPhases(turns(a,b)))
  }
})

test('descriptions follow each active pickup through all pairs and disappear at the boundary',()=>{
  const work=score.works[0],session=playback(work,p)
  for(const [a,b] of pairs){
    session.apply(0,{vector:[[a,false],[b,false]]})
    const frame=session.frame(0)
    const wanted=expected(a,b).map(id=>Number(id.at(-1)))
    assert.deepEqual([...frame.alt.matchAll(/\bB([1-8])\b/g)].map(m=>Number(m[1])),wanted)
    assert.equal(frame.alt.includes('upper window'),a%stride>=dock)
    assert.equal(frame.alt.includes('lower window'),b%stride>=dock)
    assert.equal(frame.alt.includes('orange B8'),wanted.includes(8))
  }
  session.apply(0,score.slides[3])
  assert.match(session.frame(0).alt,/upper window holds orange B8.*lower window holds orange B8/)
  session.set(0,[0],7*stride+dock-1,false)
  const next=session.frame(0)
  assert.doesNotMatch(next.alt,/upper window/)
  assert.match(next.alt,/lower window holds orange B8/)
})

test('the title comes from the work and the presentation holds the requested pickups',()=>{
  const book={...score,engine:{}}
  assert.ok(page(book).includes('<title>Which letter went first? · Phasepaint Present</title>'))
  assert.ok(!page({...book,slides:[{...score.slides[0],title:'</title><b>witness</b>'}]}).includes('</title><b>'))
  const session=playback(score.works[0],p)
  session.apply(0,score.slides[0])
  assert.deepEqual(session.frame(1000*dock/hz).events,['ordinary-b1','priority-b8'])
  const end=session.frame(1000*poses/hz)
  assert.equal(end.delay,Infinity)
  assert.deepEqual(end.events,['ordinary-b8','priority-b7'])
  for(const [i,wanted] of [[1,['ordinary-b1','priority-b8']],[2,['ordinary-b8','priority-b7']],[3,['ordinary-b8','priority-b8']]]){
    session.apply(0,score.slides[i])
    assert.deepEqual(session.frame(1e6).events,wanted)
  }
})

test('native compiler, phase stream and event masks match the public browser edition',
  {skip:!process.env.PLAYER},t=>{
  const plain=compilePainting(source)
  assert.ok(pack.length<plain.length)
  assert.equal(gunzipSync(pack).subarray(0,4).toString(),'LFD1')
  assert.deepEqual(gunzipSync(transport(plain)),gunzipSync(pack))
  assert.deepEqual(gunzipSync(transport(pack,'unpack')),gunzipSync(plain))
  const dir=mkdtempSync(join(tmpdir(),'which-letter-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const input=join(dir,'turns.bin'),stride=p.width*p.height*4
  writeFileSync(join(dir,'demo.qfp.gz'),pack)
  for(let offset=0;offset<pairs.length;offset+=32){
    const batch=pairs.slice(offset,offset+32)
    const words=Buffer.alloc(batch.length*16)
    batch.forEach(([a,b],k)=>turns(a,b).flat().forEach((v,i)=>words.writeUInt32LE(v,16*k+4*i)))
    writeFileSync(input,words)
    function stream(flag){
      const fd=openSync(input,'r')
      try{
        const r=spawnSync(process.env.PLAYER,[flag,'demo',String(batch.length)],{
          env:{...process.env,PP_PACK_DIR:dir},stdio:[fd,'pipe','pipe'],
          timeout:60000,maxBuffer:batch.length*stride+1024})
        assert.ifError(r.error)
        assert.equal(r.status,0,String(r.stderr))
        return r.stdout
      }finally{closeSync(fd)}
    }
    const frames=stream('--phase-stream'),masks=stream('--membership-stream')
    assert.equal(frames.length,batch.length*stride)
    assert.equal(masks.length,batch.length*8)
    batch.forEach(([a,b],k)=>{
      const names=expected(a,b)
      const mask=scene.events.reduce((v,e,i)=>names.includes(e.id)?v|(1n<<BigInt(i)):v,0n)
      assert.equal(masks.readBigUInt64LE(8*k),mask)
      assert.ok(frames.subarray(k*stride,(k+1)*stride).equals(Buffer.from(p.drawPhases(turns(a,b)))),'native at '+a+', '+b)
    })
  }
})
