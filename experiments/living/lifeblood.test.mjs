import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync,gzipSync} from 'node:zlib'
import {exportNative} from './native.mjs'
import {sample} from './drivers.mjs'
import {render} from './render.mjs'

const scene={
  version:2,id:'classic',width:8,height:1,clocks:[{id:'current'}],events:[],
  layers:[
    {kind:'plate',id:'sea',rect:[0,0,8,1],color:'#163c60'},
    {kind:'pose',id:'crest',clock:'current',rect:[0,0,1,1],color:'#fce593',
      path:Array.from({length:8},(_,x)=>[x,0])}
  ]
}
const classic=[{id:'current',seconds:[160,351],offset:[0,1]}]
const player=process.env.PLAYER
const frameBytes=1720*720*4
const late=Number.MAX_SAFE_INTEGER

function fixture(t,pack){
  const dir=mkdtempSync(join(tmpdir(),'lifeblood-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const install=bytes=>writeFileSync(join(dir,'demo.qfp.gz'),bytes)
  install(pack)
  function run(action,tick,expected=0){
    const r=spawnSync(player,[action,'demo',String(tick)],{
      env:{...process.env,PP_PACK_DIR:dir},maxBuffer:frameBytes+1024,timeout:15000})
    assert.ifError(r.error)
    assert.equal(r.signal,null)
    assert.equal(r.status,expected,action+' '+tick+' '+r.stderr)
    return r
  }
  return {install,run}
}

function compare(run,drivers,hz,tick){
  const wanted=Buffer.alloc(frameBytes,Buffer.from([0x16,0x3c,0x60,255]))
  wanted.set(render(scene,sample(scene,tick,drivers,hz)))
  const {stdout}=run('--seek',tick)
  assert.equal(stdout.length,frameBytes)
  assert.ok(stdout.equals(wanted),hz+' Hz at '+tick+' expected '+wanted.subarray(0,32).toString('hex')+
    ', got '+stdout.subarray(0,32).toString('hex'))
}

for(const [hz,loop] of [[12,640],[144,2560]]){
  test('LF01 carries every exact classic pose at '+hz+' Hz',()=>{
    const options={drivers:classic,hz,exact:true}
    const {pack,profile}=exportNative(scene,options)
    assert.equal(profile.exact,true)
    assert.equal(profile.loop,String(loop))
    assert.deepEqual(profile.errors[0].speedError,['0','1'])
    const trailer=gunzipSync(pack).subarray(-24)
    assert.equal(trailer.toString('ascii',0,4),'LF01')
    assert.equal(trailer.readUInt32LE(4),hz)
    const [modulus,step,offset,slots]=[8,12,16,20].map(i=>BigInt(trailer.readUInt32LE(i)))
    assert.equal(slots,8n)
    for(let i=0n;i<BigInt(loop);i++){
      const expected=(i*351n%BigInt(160*hz))*8n/BigInt(160*hz)
      assert.equal((i*step+offset)%modulus*slots/modulus,expected,'sample '+i)
    }
    const legacy=exportNative(scene,{drivers:classic,hz})
    assert.notEqual(legacy.profile.errors[0].speedError[0],'0')
    // The rounded 12 Hz clock misses three poses entirely. Compare size
    // against a reference pack carrying all eight poses to isolate LF01.
    const all=exportNative(scene,{drivers:[{...classic[0],seconds:[8,1]}],hz:1})
    assert.equal(gunzipSync(all.pack).length+24,gunzipSync(pack).length)
  })

  test('Blood seeks and sequential damage agree with exact poses at '+hz+' Hz',{skip:!player},t=>{
    const {pack}=exportNative(scene,{drivers:classic,hz,exact:true})
    const {run}=fixture(t,pack)
    for(const tick of [0,1,5,8,9,65,66,loop-1,loop,loop+1,1_000_000_000_000,late]){
      compare(run,classic,hz,tick)
    }
    for(const tick of [1,9,loop,late]){
      const before=render(scene,sample(scene,tick-1,classic,hz))
      const after=render(scene,sample(scene,tick,classic,hz))
      const changed=Buffer.from(before).equals(Buffer.from(after))?0:2
      assert.match(run('--check',tick).stderr.toString(),new RegExp('changed '+changed+' tiles '))
    }
  })
}

test('Blood preserves a fractional offset on a slow seven-day turn',{skip:!player},t=>{
  const drivers=[{id:'current',seconds:[604800,1],offset:[1,7]}]
  const hz=144
  const {run}=fixture(t,exportNative(scene,{drivers,hz,exact:true}).pack)
  const boundary=604800*hz*3/28
  for(const tick of [0,boundary-1,boundary,late])compare(run,drivers,hz,tick)
})

test('LF01 rejects bad records without writing pixels or crashing',{skip:!player},t=>{
  const {pack}=exportNative(scene,{drivers:classic,hz:12,exact:true})
  const {run,install}=fixture(t,pack)
  compare(run,classic,12,1)
  const raw=gunzipSync(pack)
  const start=raw.length-24,modulus=raw.readUInt32LE(start+8)
  const bad=[raw.subarray(0,-4),Buffer.concat([raw,Buffer.alloc(4)])]
  for(const [field,value] of [[0,0],[4,0],[4,1001],[8,0],[12,modulus],[16,modulus],[20,0],[20,385]]){
    const invalid=Buffer.from(raw)
    invalid.writeUInt32LE(value,start+field)
    bad.push(invalid)
  }
  for(const invalid of bad){
    install(gzipSync(invalid,{level:1}))
    assert.equal(run('--seek',1,1).stdout.length,0)
  }
})

// Construct the record independently to exercise the largest legal u32
// product, a fixed phase, and the final authored pose at a huge seek.
test('LF01 bounds intermediate products and permits zero steps',{skip:!player},t=>{
  const base=exportNative(scene,{drivers:[{...classic[0],seconds:[8,1]}],hz:1})
  const modulus=0xffffffff
  const {install,run}=fixture(t,base.pack)
  for(const step of [modulus-1,0]){
    const trailer=Buffer.alloc(24)
    trailer.write('LF01')
    const offset=modulus-1
    const fields=[1,modulus,step,offset,8]
    fields.forEach((value,i)=>trailer.writeUInt32LE(value,4+4*i))
    install(gzipSync(Buffer.concat([gunzipSync(base.pack),trailer])))
    const drivers=[{id:'current',seconds:step?[modulus,step]:[1,1],offset:[offset,modulus]}]
    for(const tick of [0,modulus-1,late])compare(run,drivers,1,tick)
  }
})

test('LF01 rejects oversized moduli unless a common factor preserves phase',()=>{
  const seconds=[0x100000001,1]
  assert.throws(()=>exportNative(scene,{exact:true,hz:1,drivers:[{...classic[0],seconds}]}),/modulus/)
  const {profile}=exportNative(scene,{exact:true,hz:1,
    drivers:[{...classic[0],seconds:[0x100000000,2]}]})
  assert.equal(profile.loop,'2147483648')
  assert.throws(()=>exportNative(scene,{exact:true,hz:0,drivers:classic}),/rate/)
})

test('LF01 preserves occlusion where independent clocks cross',{skip:!player},t=>{
  const crossing={...scene,clocks:[...scene.clocks,{id:'sail'}],layers:[...scene.layers,
    {...scene.layers[1],id:'boat',color:'#c06249',clock:'sail',path:[[1,0],[2,0],[5,0]]}]}
  const drivers=[{...classic[0],seconds:[5,9],offset:[1,8]},
    {id:'sail',seconds:[7,6],offset:[1,3]}]
  const {pack,profile}=exportNative(crossing,{drivers,hz:12,exact:true})
  assert.equal(profile.loop,'140')
  const {run}=fixture(t,pack)
  for(const tick of [0,1,2,7,30,139,140,late]){
    const wanted=Buffer.from(render(crossing,sample(crossing,tick,drivers,12)))
    assert.deepEqual(run('--seek',tick).stdout.subarray(0,32),wanted)
  }
  assert.throws(()=>exportNative(crossing,{drivers:[classic[0],drivers[1]],hz:12,exact:true}),
    /LCM|unsupported native clock/)
})

test('one slow clock composes three and eight poses at their shared boundaries',{skip:!player},t=>{
  const joined={...scene,layers:[...scene.layers,
    {...scene.layers[1],id:'foam',path:[[1,0],[4,0],[6,0]],color:'#ddeeff'}]}
  const drivers=[{...classic[0],seconds:[3600,1]}]
  const hz=12
  const {pack}=exportNative(joined,{drivers,exact:true,hz})
  const {run}=fixture(t,pack)
  assert.equal(gunzipSync(pack).subarray(-4).readUInt32LE(0),24)
  for(const tick of [0,5399,5400,14399,14400,28799,28800,43199,43200,late]){
    const wanted=Buffer.from(render(joined,sample(joined,tick,drivers,hz)))
    assert.deepEqual(run('--seek',tick).stdout.subarray(0,32),wanted)
  }
})

test('both downloadable 144 Hz packs rebuild exactly', async()=>{
  const {readFileSync}=await import('node:fs')
  const {readCollection}=await import('./collection.mjs')
  const scenes=await readCollection(readFileSync(new URL('collection.living',import.meta.url)))
  for(const s of scenes){
    const shipped=readFileSync(new URL('lifeblood/packs/'+s.id+'.qfp.gz',import.meta.url))
    const {pack}=exportNative(s,{exact:true,hz:144}),program=gunzipSync(shipped)
    assert.ok(gunzipSync(pack).equals(program),s.id+' decodes to a different program')
    // Node builds link different zlibs. Hold the compressed bytes too wherever
    // this one reproduces the shipped stream from the shipped program.
    if(gzipSync(program,{level:9}).equals(shipped))assert.ok(pack.equals(shipped),s.id+' compresses differently')
  }
})
