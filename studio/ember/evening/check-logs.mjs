import {readFileSync as file} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {gzipSync,gunzipSync} from 'node:zlib'
const [src,out]=process.argv.slice(2).map(p=>resolve(p))
const root=join(out,'site')
const read=name=>file(join(root,name))
const {hearth}=await import(pathToFileURL(join(root,'player.mjs')))
const {crc}=await import(pathToFileURL(join(root,'edition.mjs')))
const hash=b=>createHash('sha256').update(b).digest('hex')
const draw=n=>execFileSync(join(out,'coal'),[src,join(out,'fuel.bin'),String(n)],{maxBuffer:34000000})
const wasm=read('coal.wasm'),wire=read('edition.pt'),fuel=read('fuel.fc.gz'),owners=read('owners.gz')
const open=(data,load=i=>read(i+'.pp'))=>hearth(wasm,wire,fuel,load,data)
const corrupt=gunzipSync(owners)
for(const index of [4,8]){
  const broken=Buffer.from(corrupt)
  broken[index]^=1
  broken.writeUInt32LE(crc(broken.subarray(0,-4)),broken.length-4)
  await assert.rejects(open(gzipSync(broken),()=>assert.fail('Opened tile before validation')),/Owner/)
}
await assert.rejects(open(owners.subarray(0,200)),/Owner/)
await assert.rejects(open(gzipSync(Buffer.alloc(518413))),/Owner/)
const p=await open(owners)
assert(p.hasLogs)
const logs=Array.from({length:3},()=>({drop:100,ember:100,glow:100}))
const n=327000
let opts={logs}
let current=Buffer.from(p.draw(n,opts))
const key=p.bookmark(n,opts)
assert(key.startsWith('#v2.'))
assert(current.equals(draw(key)))
assert.throws(()=>p.restore(key.replace(/v2\.[a-f0-9]+/,'v2.00000000')))
assert.throws(()=>p.restore(key.slice(0,-4)))
assert.throws(()=>p.draw(n,{logs:logs.slice(0,2)}))
assert.throws(()=>p.draw(n,{logs:[...logs.slice(1),{drop:101,glow:0,ember:1}]}))
function apply(t,settings,partial){
  const token=p.bookmark(t,settings)
  const {sample,controls}=p.restore(token)
  assert.equal(p.bookmark(sample,controls),token)
  const pixels=p.draw(sample,controls)
  const full=draw(token)
  assert(full.equals(Buffer.from(pixels.buffer,pixels.byteOffset,pixels.byteLength)),'Blood mismatch '+token)
  if(partial){
    const [x,y,w,h]=p.damage
    assert(x>=0&&y>=0&&x+w<=3840&&y+h<=2160&&w*h<3840*2160)
    const old=hash(current)
    for(let v=y;v<y+h;v++){
      const a=4*(3840*v+x)
      current.set(pixels.subarray(a,a+w*4),a)
    }
    assert(current.equals(full),'Damage missed pixels '+token)
    return {changed:old!==hash(current),box:[x,y,w,h]}
  }
  assert.equal(p.damage,null)
  current=Buffer.from(pixels)
}
for(const [i,age] of [4400,6100,5500].entries()){
  opts={logs,age}
  apply(n,opts,false)
  for(const name of ['drop','glow','ember']){
    logs[i][name]=0
    const result=apply(n,opts,true)
    console.log(i+1,age,name,result)
    assert(result.changed,name+' had no visible effect on log '+(i+1))
    logs[i][name]=100
    apply(n,opts,true)
  }
}
for(let i=0;i<14;i++)p.draw(n+i,{logs})
logs[0].drop=35;logs[2].ember=70
apply(n+60,{logs},false)
apply(n,{age:10200},false)
apply(n,{logs},false)

// Keep a second arena on the full path. Switching to a cold, unowned bed
// with a different global grade invalidates both staged and current lighting.
const reference=await open(owners)
const view=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
function same(actual,expected,label){
  if(actual.equals(expected))return
  let i=0
  while(i<actual.length&&actual[i]===expected[i])i++
  assert.fail(label+' at ('+(i>>2)%3840+','+Math.floor(i/15360)+') channel '+(i%4)+
    ' got '+actual[i]+' expected '+expected[i])
}
let frames=0,partialFrames=0
function check(t,controls,partial=false,repeats=1){
  reference.draw(0,{age:10800,glow:controls.glow===0?1:0})
  const expected=view(reference.draw(t,controls))
  assert.equal(reference.damage,null)
  const token=p.bookmark(t,controls)
  for(let k=0;k<repeats;k++){
    const actual=view(p.draw(t,controls))
    const label='frame '+(++frames)+' '+token
    same(actual,expected,'Incremental output '+label)
    if(partial&&k===0)assert(p.damage,'Expected damage '+label)
    if(p.damage){
      partialFrames++
      const [x,y,w,h]=p.damage
      assert(p.damage.every(Number.isInteger)&&x>=0&&y>=0&&w>0&&h>0&&
        x+w<=3840&&y+h<=2160&&w*h<3840*2160,label)
      for(let v=y;v<y+h;v++){
        const start=4*(3840*v+x)
        actual.copy(current,start,start,start+w*4)
      }
    }else current.set(actual)
    same(current,expected,'Damage reconstruction '+label)
  }
  return p.damage
}

// Partly blended sparks on both sides of the clip catch a second blend
// outside the damage rectangle even if the displayed patch looks right.
check(617,{age:4400,logs,sparks:0})
const dark=Buffer.from(current)
const held={age:4400,logs,sparks:43}
check(617,held)
logs[0].glow=1
const [x,y,w,h]=check(617,held,true)
assert(x<1280&&x+w>1280&&y<1440&&y+h>1440,'Expected horizontal and vertical tile crossings')
logs[0].glow=100
check(617,held,true)
let inside=0,outside=0
for(let i=0;i<current.length;i+=4)if(dark[i]!==current[i]){
  const u=(i>>2)%3840,v=Math.floor(i/15360)
  if(u>=x&&u<x+w&&v>=y&&v<y+h)inside++
  else outside++
}
assert(inside&&outside,'Missing partial spark witness')

// Interrupt both unfinished and fully staged next-second beds. Rewind
// across the flame loop, then change two distant logs while time is held.
for(const t of [3599,3600,3599,0,648000,0])check(t,held)
const follow={logs,sparks:57}
for(const count of [1,13,24]){
  const t=4400*60+59
  check(t-60,follow)
  check(t,follow,false,count+1)
  logs[0].drop=100-logs[0].drop
  logs[2].ember=100-logs[2].ember
  check(t,follow,true)
  check(t+1,follow)
  check(t,follow)
}
for(const log of logs)Object.assign(log,{drop:0,glow:0,ember:0})
check(617,held)
check(617,{age:4400,sparks:43})
logs[1].glow=100
check(617,held)
logs[1].ember=100
check(617,held,true)

// Deterministic edits include the extinction boundary, random global
// grades, simultaneous ownership changes, fast seeks and reverse playback.
let seed=0x5eed617
function random(limit){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  return seed%limit
}
for(const age of [0,4149,4150,5749,5750,6599,6600,10800]){
  const t=random(647999)+1
  const settings={logs,age,sparks:random(99)+1,drop:random(101),glow:random(101),ember:random(101)}
  check(t,settings)
  for(let round=0;round<4;round++){
    const mask=random(7)+1
    for(const [i,log] of logs.entries())if(mask&(1<<i)){
      const name=['drop','ember','glow'][random(3)]
      log[name]=(log[name]+1+random(100))%101
    }
    check(t,settings,true)
  }
  logs[1].drop=(logs[1].drop+1)%101
  check(t+(random(2)?1:-1),settings)
}
console.log({frames,partialFrames,inside,outside})
const legacy=await open()
assert.throws(()=>legacy.restore(key))
assert.throws(()=>legacy.draw(n,{logs}))
assert.deepEqual(hash(legacy.draw(n)),hash(p.draw(n)))
console.log({bytes:p.bytes,key})
