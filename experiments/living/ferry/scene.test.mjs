import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {openSync,closeSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {gunzipSync} from 'node:zlib'
import {ferry,ferryDrivers} from './scene.mjs'
import {render} from '../render.mjs'
import {sample,poseCount,activeEvents} from '../drivers.mjs'
import {openProgram} from '../lifeblood/program.mjs'

const scene=ferry()
const file=name=>readFileSync(new URL(name,import.meta.url))
const pack=file('last-ferry.qfp.gz')
const phases=t=>sample(scene,t,ferryDrivers,144)

function checkCrossing(source){
  const bow=[]
  for(let i=0;i<32;i++){
    const turns={crossing:[i,32],wind:[0,1],current:[0,1]}
    const pixels=render(source,turns)
    const lights=[]
    for(let y=50;y<63;y++)for(let x=85;x<109;x++){
      const p=4*(160*y+x)
      if(pixels[p]===255&&pixels[p+1]===242&&pixels[p+2]===172)lights.push([x,y])
    }
    const [x,y]=lights[0]
    assert.deepEqual(lights,[[x,y],[x+1,y],[x+1,y+9],[x+2,y+9]],'bow lamp and reflection')
    assert.deepEqual(activeEvents(source,turns),x===105?['east-turn']:[])
    bow.push(x)
  }
  assert.equal(Math.min(...bow),90)
  assert.equal(Math.max(...bow),105)
  for(let i=0;i<32;i++)assert.ok(Math.abs(bow[i]-bow[(i+1)%32])<=1)
}

test('the lamp and its reflection reach the eastern hold together',()=>{
  const cost=scene.layers.reduce((n,l)=>n+(poseCount(l)??1),0)*scene.width*scene.height
  assert.ok(cost<=4_000_000)
  checkCrossing(scene)
  const frozen=ferry()
  frozen.layers.find(l=>l.id==='lamplight').path.fill([0,0])
  assert.throws(()=>checkCrossing(frozen),assert.AssertionError)
})

test('Last Ferry Wasm matches authored paint through turns and distant seeks',async()=>{
  const p=await openProgram(file('../lifeblood/life.wasm'),gunzipSync(pack))
  assert.equal(p.hz,144)
  for(const t of [0,287,288,359,360,900,1151,1152,2n**64n-1n]){
    assert.deepEqual(p.draw(t),render(scene,phases(t)))
    assert.deepEqual(p.events(t),activeEvents(scene,phases(t)))
  }
})

const player=process.env.PLAYER
test('Blood rebuilds the exact pack and seeks to the east turn',{skip:!player},t=>{
  const dir=mkdtempSync(join(tmpdir(),'last-ferry-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const run=(args,stdin="ignore")=>{
    const r=spawnSync(player,args,{stdio:[stdin,"pipe","pipe"],env:{...process.env,PP_PACK_DIR:dir},maxBuffer:6000000,timeout:15000})
    assert.equal(r.status,0,String(r.stderr))
    return r.stdout
  }
  const path=join(dir,"source.json")
  writeFileSync(path,JSON.stringify({scene,drivers:ferryDrivers}))
  const fd=openSync(path,"r")
  t.after(()=>closeSync(fd))
  const bytes=run(['--compile','144'],fd)
  assert.deepEqual(bytes,pack)
  writeFileSync(join(dir,'demo.qfp.gz'),bytes)
  assert.equal(String(run(['--events','demo','288'])),'east-turn\n')
  const pixels=run(['--seek','demo','288'])
  const expected=Buffer.from(render(scene,phases(288)))
  for(let y=0;y<scene.height;y++){
    const from=y*1720*4,w=scene.width*4
    assert.deepEqual(pixels.subarray(from,from+w),expected.subarray(y*w,y*w+w))
  }
})
