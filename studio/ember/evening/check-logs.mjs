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
const legacy=await open()
assert.throws(()=>legacy.restore(key))
assert.throws(()=>legacy.draw(n,{logs}))
assert.deepEqual(hash(legacy.draw(n)),hash(p.draw(n)))
console.log({bytes:p.bytes,key})
