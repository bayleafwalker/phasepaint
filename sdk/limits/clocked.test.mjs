import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {open} from '../core.mjs'
import {splitClocked,openClocked} from './clocked.mjs'

const read=name=>readFileSync(new URL('../../experiments/living/lifeblood/'+name,import.meta.url))
const life=read('life.wasm'),mole=gunzipSync(read('programs/north-mole.qfp.gz'))
const max=(1n<<64n)-1n
// Two clocks with a short sampled orbit, held phase and wrapping event.
// Some of the original poses are reachable only via an external ratio.
function small(){
  const data=[0x3142464c,5,1,60,3,3,1,0xff000000,6,4,1,7,0,3,11,3,8]
  data.push(2,3,4,1,3,4,116,105,100,101,...Array(44).fill(0))
  function layer(c,n){
    const base=data.length+4+n
    data.push(0xff000004+c,c,n)
    for(let i=0;i<=n;i++)data.push(base+2*i)
    for(let i=0;i<n;i++)data.push(i%5,i%5+1)
  }
  layer(0,5);layer(1,3);layer(64,1)
  return new Uint8Array(Uint32Array.from(data).buffer)
}
function wide(){
  const data=small(),words=new Uint32Array(data.buffer)
  const u=0xffffffff
  words.set([u,u-1,u-2,u,1,u-1,u,1,u-3],8)
  words.set([u-1,u,u-2,u],18)
  return data
}
const commands=[
  {sample:0},{sample:1},{sample:9},{sample:max},{sample:3,phases:{'clock-0':[-1,5]}},
  {sample:42,phases:{'clock-1':[1n<<48n,3n<<48n]}},
  {sample:15,phases:{'clock-0':[2,5],'clock-1':[0,1]}},
]
test('all sampled and external phases preserve pixels, names and safe wake times',async()=>{
  for(const src of [small(),wide(),mole]){
    const wire=await splitClocked(src,life)
    const s=await openClocked(wire,life,{pageKeys:2})
    const original=await open(src,{life}),ref=await original.createRenderer()
    const r=s.renderer()
    const requests=[...commands,...Array.from({length:200},(_,sample)=>({sample}))]
    if(src!==mole)for(const n of [0,1,3,4])requests.push({phases:{'clock-2':[n,4]}})
    for(const q of requests){
      const o=s.inspect(q)
      assert.deepEqual(o.events,ref.events(q))
      assert.deepEqual(await r.draw(q),ref.draw(q))
      if(o.next!==null)assert(o.next>BigInt(q.sample??0))
      if(src!==mole&&q.sample!==max){
        for(let i=1n;i<=33n;i++){
          const sample=BigInt(q.sample??0)+i
          if(o.next!==null&&sample>=o.next)break
          const later={...q,sample}
          assert.deepEqual(o.events,ref.events(later))
          assert.deepEqual(await r.draw(q),ref.draw(later))
        }
      }
    }
    await assert.rejects(r.draw({phases:{bad:[1,3]}}))
    await assert.rejects(r.draw({phases:{'clock-0':[0,0]}}))
    await assert.rejects(r.draw({sample:max+1n}))
    r.close();ref.close();original.close()
  }
})
test('reject inconsistent clock controls, geometry and budgets',async()=>{
  const wire=await splitClocked(small(),life)
  await assert.rejects(openClocked(wire,life,{maxBytes:wire.control.length+wire.group.length-1}))
  for(const [name,index] of [['control',1],['control',3],['control',71],['group',4],['group',7],
    ['group',16],['group',18],['group',24]]){
    const changed=wire[name].slice()
    changed[index*4]^=1
    await assert.rejects(openClocked({...wire,[name]:changed},life),name+index)
  }
  wire.group.fill(0)
  await assert.rejects(openClocked(wire,life))
})
test('native clocked draw matches Wasm slots, events and simultaneous wake masks',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'clocked-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const ctl=join(dir,'control.lfb'),body=join(dir,'poses.spg')
  const exe=fileURLToPath(new URL('./out/clocked-check',import.meta.url))
  for(const src of [small(),wide(),mole]){
    const wire=await splitClocked(src,life)
    writeFileSync(ctl,wire.control);writeFileSync(body,wire.group)
    const s=await openClocked(wire,life),r=s.renderer()
    for(const q of [...commands,{sample:288},{sample:300},{sample:max-1n}]){
      const o=s.inspect(q)
      const inputs=s.clocks.flatMap(k=>{
        if(!q.phases?.[k])return [0,0]
        const [x,y]=q.phases[k].map(BigInt)
        if(y>0xffffffffn){
          let a=x,b=y
          while(b)[a,b]=[b,a%b]
          return [x/a,y/a]
        }
        return [(x%y+y)%y,y]
      })
      const run=spawnSync(exe,[ctl,body,q.sample,...inputs].map(String),{stdio:['ignore','pipe','pipe']})
      assert.ifError(run.error)
      assert.equal(run.status,0,run.stderr.toString())
      assert.deepEqual(run.stdout,Buffer.from(await r.draw(q)))
      const mask=s.eventNames.reduce((v,name,i)=>o.events.includes(name)?v|1n<<BigInt(i):v,0n)
      assert.deepEqual(run.stderr.toString().trim().split(/\s+/).map(BigInt),[mask,o.next??0n,o.layers,o.edges])
    }
    r.close()
  }
})

test('delta transport converts the expanded spans, never their compressed word addresses',async()=>{
  const delta=new Uint8Array(small())
  const w=new Uint32Array(delta.buffer)
  w[0]=0x3144464c
  let at=8+3*w[4]+54*w[6]
  for(let i=0;i<w[5];i++){
    const n=w[at+2]
    for(let j=0;j<n;j++){
      const left=w[at+3+j],right=w[at+4+j]
      assert.equal(right-left,2)
      const x=w[left]
      delta.fill(0,4*left,4*right)
      delta.set([x+1,1],4*right-2)
    }
    at=w[at+3+n]
  }
  const expected=await splitClocked(small(),life)
  assert.deepEqual(await splitClocked(delta,life),expected)
  const corrupt=delta.slice()
  corrupt[corrupt.length-1]=0
  await assert.rejects(splitClocked(corrupt,life))
})
