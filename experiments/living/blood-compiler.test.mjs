import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gunzipSync,gzipSync} from 'node:zlib'
import {activeEvents,sample} from './drivers.mjs'
import {prepare,render,renderValidated} from './render.mjs'
import {phasesAt} from './phases.mjs'
import {validate} from './validate.mjs'
import {beacon} from './beacon.mjs'
import {collect} from './collection.mjs'

const player=process.env.PLAYER
const raw=readFileSync(new URL('scene.json',import.meta.url))
const reed=JSON.parse(raw)
const collection=readFileSync(new URL('collection.living',import.meta.url))
const native={skip:!player}
const width=1720, height=720

function invoke(args,input,dir){
  const env=dir?{...process.env,PP_PACK_DIR:dir}:process.env
  let r
  if(input===undefined){
    r=spawnSync(player,args,{env,stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024,timeout:30000})
  }else{
    const source=mkdtempSync(join(tmpdir(),'blood-input-'))
    try{
      const file=join(source,'scene.json')
      writeFileSync(file,input)
      // The C input bridge checks EOF after fread. A file-backed stdin keeps
      // this test deterministic on runners whose child pipes do not close.
      r=spawnSync('bash',['-c','input=$1; shift; exec "$@" < "$input"',
        'blood-test',file,player,...args],{env,stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024,timeout:30000})
    }finally{rmSync(source,{recursive:true,force:true})}
  }
  assert.ifError(r.error)
  assert.equal(r.signal,null,args.join(' '))
  return r
}

function success(args,input,dir){
  const r=invoke(args,input,dir)
  assert.equal(r.status,0,args.join(' ')+' '+r.stderr)
  return r
}

function reject(label,bytes,options=[]){
  const r=invoke(['--compile','144',...options],bytes)
  assert.notEqual(r.status,0,label+' accepted')
  assert.equal(r.stdout.length,0,label+' emitted part of a pack')
}

function compile(t,input,hz,id){
  const args=['--compile',String(hz)]
  if(id)args.push(id)
  const {stdout}=success(args,input)
  const decoded=gunzipSync(stdout,{maxOutputLength:32*1024*1024})
  assert.ok(decoded.length>=32)
  assert.equal(decoded.toString('ascii',0,4),'LFB1')
  const dir=mkdtempSync(join(tmpdir(),'blood-scene-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  writeFileSync(join(dir,'demo.qfp.gz'),stdout)
  return (command,tick)=>success([command,'demo',String(tick)],undefined,dir)
}

// The oracle never reads the compiler's clock table, palette or layer list.
function verify(run,scene,hz,ticks,transitions,drivers){
  const inputs=t=>sample(scene,t,drivers,hz)
  const fill=Buffer.from(scene.layers[0].color.slice(1)+'ff','hex')
  const expected=Buffer.alloc(width*height*4,fill)
  for(const tick of ticks){
    const phases=inputs(tick)
    const frame=render(scene,phases)
    for(let y=0;y<scene.height;y++)
      expected.set(frame.subarray(y*scene.width*4,(y+1)*scene.width*4),y*width*4)
    const pixels=run('--seek',tick).stdout
    assert.equal(pixels.length,expected.length)
    if(!pixels.equals(expected)){
      const i=pixels.findIndex((v,i)=>v!==expected[i])
      assert.fail(scene.id+' tick '+tick+' at ('+(i>>2)%width+','+Math.floor(i/(4*width))+
        ') channel '+(i%4)+' expected '+expected[i]+', saw '+pixels[i])
    }
    const ids=activeEvents(scene,phases)
    assert.equal(run('--events',tick).stdout.toString(),ids.map(id=>id+'\n').join(''),
      scene.id+' event membership at '+tick)
  }
  for(const tick of transitions){
    const previous=render(scene,inputs(tick-1))
    const current=render(scene,inputs(tick))
    let changed=0
    for(let i=0;i<current.length;i+=4){
      if(current[i]!==previous[i]||current[i+1]!==previous[i+1]||
         current[i+2]!==previous[i+2]||current[i+3]!==previous[i+3])changed++
    }
    assert.match(run('--check',tick).stderr.toString(),new RegExp('changed '+changed+' tiles '))
  }
}

test('Blood compiles raw Reed Light and preserves a one-pose event at 144 Hz',native,t=>{
  const run=compile(t,raw,144)
  verify(run,reed,144,[0,1,251,252,263,264,291,1824,189732,Number.MAX_SAFE_INTEGER],[1,252,291,1824])
})

test('Blood selects both verified collection entries including articulated North Mole',native,t=>{
  const run=compile(t,collection,144,'north-mole')
  verify(run,beacon(),144,[0,12,239,240,287,288,299,300,599,600,719,720,2880,10**12],
    [1,240,288,600,720])
  verify(compile(t,collection,12,'reed-light'),reed,12,[0,20,21,22,2547,15811],[21,2547])
})

test('Blood honours edited mask, pose, palette, seed and wrapping event intervals',native,async t=>{
  const scene=structuredClone(reed)
  scene.id='painted'
  scene.layers[0].color='#461b59'
  scene.layers[1].seed=322
  scene.layers[1].poses=7
  Object.assign(scene.layers[2],{
    rect:[5,9,3,2],coverage:Buffer.from([255,0,255,0,255,0]).toString('base64'),
    color:'#23ab54',path:[[0,0],[1,2],[-1,0]]
  })
  scene.events=[{id:'across',clock:'sway',start:[3,4],end:[1,4]},
    {id:'early',clock:'glow',start:[0,1],end:[1,6]}]
  const bytes=await collect([scene])
  const run=compile(t,bytes,144,scene.id)
  verify(run,scene,144,[0,23,24,35,36,47,48,96,107,108,143,144],[24,48,96,144])
})

test('Blood rejects malformed scene fields before emitting a pack',native,()=>{
  const cases=[
    ['unknown field',s=>s.extra=1],
    ['clock missing',s=>s.layers[1].clock='absent'],
    ['clock repeated',s=>s.clocks[1].id=s.clocks[0].id],
    ['layer repeated',s=>s.layers[2].id=s.layers[1].id],
    ['invalid colour',s=>s.layers[1].color='#12zz00'],
    ['zero width',s=>s.width=0],
    ['outside canvas',s=>s.layers[1].rect[1]++],
    ['too many poses',s=>s.layers[1].poses=4097],
    ['empty path',s=>s.layers[2].path=[]],
    ['invalid final pose',s=>s.layers[2].path.at(-1)[0]=100],
    ['zero denominator',s=>s.events[0].start=[0,0]],
    ['same event endpoints',s=>s.events[0].start=[66,326]],
    ['unknown event clock',s=>s.events[0].clock='missing']
  ]
  for(const [name,mutate] of cases){
    const scene=structuredClone(reed)
    mutate(scene)
    assert.throws(()=>validate(scene),undefined,name)
    reject(name,JSON.stringify(scene))
  }
})

test('Blood rejects malformed binary masks and joint hierarchies',native,()=>{
  const cases=[
    ['short mask',s=>s.layers.at(-2).coverage='/w=='],
    ['nonbinary mask',s=>s.layers.at(-2).coverage=Buffer.alloc(24,127).toString('base64')],
    ['empty mask',s=>s.layers.at(-2).coverage=Buffer.alloc(24).toString('base64')],
    ['invalid base64',s=>s.layers.at(-2).coverage='!'.repeat(32)],
    ['parent cycle',s=>s.layers.at(-1).joints[1].parent='arm'],
    ['missing joint',s=>s.layers.at(-1).parts[0].joint='ghost'],
    ['unequal paths',s=>s.layers.at(-1).joints[1].path.pop()],
    ['turn out of range',s=>s.layers.at(-1).joints[1].path.at(-1)[2]=4],
    ['part mask missing',s=>delete s.layers.at(-1).parts[0].coverage]
  ]
  for(const [name,mutate] of cases){
    const scene=beacon()
    mutate(scene)
    assert.throws(()=>validate(scene),undefined,name)
    reject(name,JSON.stringify(scene))
  }
})

test('Blood rejects malformed JSON, unknown selection and altered collections',native,()=>{
  for(const bytes of ['',raw.subarray(0,-2),Buffer.concat([raw,Buffer.from([255])]),raw+'{}',
    'null','[]',raw.toString().replace('"version": 2','"version": 02')]){
    reject('malformed scene',bytes)
  }
  reject('unknown selection',collection,['absent'])
  for(const i of [0,1]){
    const bundle=JSON.parse(collection)
    bundle.entries[i].scene.layers[0].color='#ffeebb'
    reject('altered entry '+i,JSON.stringify(bundle),['reed-light'])
  }
  const duplicate=JSON.parse(collection)
  duplicate.entries.push(duplicate.entries[0])
  reject('repeated scene id',JSON.stringify(duplicate),['reed-light'])
})

test('Blood compiles explicit drivers by name and allows independent clocks to overlap',native,t=>{
  const scene=structuredClone(reed)
  scene.layers[2].rect[1]=22
  const drivers=[{id:'glow',seconds:[86400,1],offset:[32,163]},
    {id:'sway',seconds:[160,351],offset:[1,8]}]
  const run=compile(t,JSON.stringify({scene,drivers}),144)
  verify(run,scene,144,[0,1,7,9,65,66,384,12441600,10**12],[1,9,66],drivers)
  reject('missing driver',JSON.stringify({scene,drivers:drivers.slice(1)}))
  const mismatched=structuredClone(drivers)
  mismatched[0].id='unmatched'
  reject('same-count mismatched driver id',JSON.stringify({scene,drivers:mismatched}))
  drivers[0].seconds=[604800,1]
  reject('oversized joint modulus',JSON.stringify({scene,drivers}))
  drivers[0].seconds=[1,0]
  reject('zero period denominator',JSON.stringify({scene,drivers}))
})

test('Blood rejects corrupt LFB1 layer programs before writing pixels',native,t=>{
  const valid=success(['--compile','144'],raw).stdout
  const decoded=gunzipSync(valid)
  const dir=mkdtempSync(join(tmpdir(),'blood-invalid-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const event=8+3*reed.clocks.length
  const layer=event+54*reed.events.length
  const firstRun=decoded.readUInt32LE(4*(layer+3))
  const modulus=decoded.readUInt32LE(8*4)
  const mutations=[[1,0],[1,1721],[2,721],[3,0],[3,1001],[4,65],[5,65],[6,65],[7,0],
    [8,0],[9,modulus],[10,modulus],[event,64],[event+2,0],[event+5,0],[event+5,49],[event+6,32],
    [layer,0],[layer+1,65],[layer+2,0],[layer+2,4097],[layer+3,firstRun+1],[layer+4,firstRun+1],
    [firstRun+1,0],[firstRun+1,reed.width+1],[firstRun+2,0],[decoded.length/4-1,0xffffffff]]
  for(const [index,value] of mutations){
    const altered=Buffer.from(decoded)
    altered.writeUInt32LE(value,4*index)
    writeFileSync(join(dir,'demo.qfp.gz'),gzipSync(altered))
    const result=invoke(['--seek','demo','0'],undefined,dir)
    assert.notEqual(result.status,0,'accepted damaged LFB1 word '+index)
    assert.equal(result.stdout.length,0)
  }
  for(const bytes of [decoded,valid.subarray(0,-1),gzipSync(decoded.subarray(0,-1)),
      gzipSync(decoded.subarray(0,-4)),gzipSync(Buffer.concat([decoded,Buffer.alloc(4)]))]){
    writeFileSync(join(dir,'demo.qfp.gz'),bytes)
    const result=invoke(['--seek','demo','0'],undefined,dir)
    assert.notEqual(result.status,0,'accepted damaged framing')
    assert.equal(result.stdout.length,0)
  }
})

test('Blood JSON reader rejects ambiguous syntax and exhausted budgets',native,()=>{
  const text=raw.toString()
  const cases=[
    ['duplicate root key',text.replace('"width": 64','"width": 32, "width": 64')],
    ['duplicate layer key',text.replace('"id":"sky"','"id":"sky","id":"sky"')],
    ['escaped field',text.replace('"width"',String.raw`"w\u0069dth"`)],
    ['non-ASCII',text.replace('reed-light','reéd-light')],
    ['trailing comma',text.replace('[-1,0]]','[-1,0],]')],
    ['embedded NUL',text.replace('reed-light','reed\0light')],
    ['signed overflow',text.replace('41,"poses"','9223372036854775808,"poses"')],
    ['negative overflow',text.replace('[-1,0]','[-9223372036854775809,0]')],
    ['float spelling',text.replace('"width": 64','"width": 64.0')],
    ['exponent spelling',text.replace('"width": 64','"width": 64e0')],
    ['deep nesting','['.repeat(34)+'0'+']'.repeat(34)],
    ['too many tokens','['+'0,'.repeat(278528)+'0]'],
    ['duplicate key search budget','{'+Array.from({length:3000},(_,i)=>`"k${i}":0`).join()+'}'],
    ['byte budget',text+' '.repeat(33554432)]
  ]
  for(const [name,input] of cases){
    assert.notEqual(input,text,name)
    reject(name,input)
  }
  for(const rate of ['0','1001','-1','1.2']){
    const r=invoke(['--compile',rate],raw)
    assert.notEqual(r.status,0,rate)
    assert.equal(r.stdout.length,0)
  }
})

test('Glasswater named selection preserves the supplied gallery clock defaults',native,()=>{
  const gallery=readFileSync(new URL('paintings.living',import.meta.url))
  const shipped=readFileSync(new URL('crossing/glasswater.qfp.gz',import.meta.url))
  assert.deepEqual(success(['--compile','144','glasswater'],gallery).stdout,shipped)
})

function wideScene(count,joints=1){
  const scene={version:2,id:'long-walk',width:8,height:4,clocks:[{id:'walk'}],events:[],layers:[
    {id:'ground',kind:'plate',rect:[0,0,8,4],color:'#223344'},
    {id:'drops',kind:'ripple',clock:'walk',rect:[0,0,8,1],color:'#ffffff',seed:2147483648,poses:count},
    {id:'lamp',kind:'pose',clock:'walk',rect:[0,1,1,1],color:'#ffbb44',
      path:Array.from({length:count},(_,i)=>[i%8,0])},
    {id:'walker',kind:'articulated',clock:'walk',rect:[0,2,1,1],color:'#cc6611',
      joints:Array.from({length:joints},(_,j)=>({id:'j'+j,parent:j?'j'+(j-1):null,pivot:[0,0],
        path:Array.from({length:count},(_,i)=>[j?0:7-i%8,0,0])})),
      parts:[{id:'body',joint:'j'+(joints-1),rect:[0,0,1,1],coverage:'/w=='}]}
  ]}
  return {scene,drivers:[{id:'walk',seconds:[count,60],offset:[0,1]}]}
}

test('Blood compiles 3600 and 4096 poses across all animated JSON layer types',native,t=>{
  for(const n of [3600,4096]){
    const {scene,drivers}=wideScene(n,16)
    const run=compile(t,JSON.stringify({scene,drivers}),60)
    validate(scene)
    verify(run,scene,60,[0,383,384,n-2,n-1,n,2*n-1],[],drivers)
  }
})

test('long JSON paths still reject over-budget or malformed last poses',native,()=>{
  for(const edit of [
    layers=>layers[1].poses++,
    layers=>layers[2].path.push([0,0]),
    layers=>layers[3].joints[0].path.push([0,0,0]),
    layers=>layers[2].path.at(-1).pop(),
    layers=>layers[3].joints[0].path.at(-1)[2]=4,
  ]){
    const doc=wideScene(4096)
    edit(doc.scene.layers)
    assert.throws(()=>validate(doc.scene))
    reject('damaged long path',JSON.stringify(doc))
  }
})

test('the aggregate node limit still rejects a valid, sub-MiB scene before compilation',native,()=>{
  const doc=wideScene(4096,16)
  doc.scene.layers.push({...doc.scene.layers[2],id:'second-lamp'})
  validate(doc.scene)
  const input=JSON.stringify(doc)
  assert.ok(input.length < 1048576)
  const result=invoke(['--compile','60'],input)
  assert.notEqual(result.status,0)
  assert.equal(result.stdout.length,0)
  assert.match(result.stderr.toString(),/exceeds reader budget/)
})

// The reader admits anything the scene format can hold. Padding and masks are
// scanned once, so neither may run out of a work allowance.
test('Blood reads scenes far beyond one MiB',native,t=>{
  const size=[1720,720], coverage=Buffer.alloc(size[0]*size[1])
  for(let i=0;i<coverage.length;i+=7)coverage[i]=255
  const scene={version:2,id:'large-masks',width:size[0],height:size[1],clocks:[],events:[],layers:[
    {id:'ground',kind:'plate',rect:[0,0,...size],color:'#102030'},
    ...['#aa0000','#00aa00','#0000aa'].map((color,i)=>({id:'mask-'+i,kind:'mask',rect:[0,0,...size],color,
      coverage:(i?Buffer.concat([coverage.subarray(i),Buffer.alloc(i)]):coverage).toString('base64')}))]}
  const input=JSON.stringify({scene,drivers:[]})
  assert.ok(input.length>4*1048576)
  const run=compile(t,input,12)
  verify(run,validate(scene),12,[0],[],[])
  const padded=success(['--compile','144'],Buffer.concat([raw,Buffer.alloc(2_000_000,32)]))
  assert.deepEqual(padded.stdout,success(['--compile','144'],raw).stdout)
})

test('a painting file plays at its own size, including portrait and wide canvases',native,t=>{
  const folder=mkdtempSync(join(tmpdir(),'phasepaint-file-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  for(const [width,height,magic] of [[110,111,0x3142464c],[1720,720,0x3142464c],[900,960,0x3242464c],[2560,1440,0x3242464c],[31,4096,0x3242464c]]){
    const w=Math.min(width,40), h=Math.min(height,60)
    const scene={version:2,id:'canvas',width,height,clocks:[{id:'walk'},{id:'tide'}],events:[],layers:[
      {id:'ground',kind:'plate',rect:[0,0,width,height],color:'#223344'},
      {id:'edge',kind:'plate',rect:[width-1,0,1,height],color:'#ff8800'},
      {id:'walker',kind:'pose',clock:'walk',rect:[0,0,w-9,h-9],color:'#ccddee',
        path:Array.from({length:8},(_,i)=>[Math.floor((width-w+9)*i/7),Math.floor((height-h+9)*i/7)])},
      {id:'foam',kind:'ripple',clock:'tide',rect:[0,height-12,width,12],color:'#ffffff',seed:9,poses:5}]}
    const drivers=[{id:'walk',seconds:[2,1],offset:[0,1]},{id:'tide',seconds:[5,4],offset:[1,5]}]
    validate(scene); prepare(scene)
    const file=join(folder,`canvas ${width}.phasepaint`)
    const pack=success(['--compile','12'],JSON.stringify({scene,drivers})).stdout
    writeFileSync(file,pack)
    assert.equal(gunzipSync(pack).readUInt32LE(0),magic)
    for(const tick of [1,7,13,24,29]){
      // Two presentations: a fresh draw, then a retained one.
      const frames=success([file,'--crop-stream','demo','2',String(tick)]).stdout
      const size=width*height*4
      assert.equal(frames.length,2*size)
      for(const [i,at] of [0,tick].entries()){
        const expected=renderValidated(scene,phasesAt(drivers,at,12))
        assert.equal(Buffer.compare(frames.subarray(i*size,(i+1)*size),Buffer.from(expected.buffer)),0,`${width}x${height} at ${at}`)
      }
    }
    // Every dirty tile must be marked, or a window would keep stale paint.
    success([file,'--check'])
    success([file,'--check','demo','8'])
  }
  const damaged=gunzipSync(readFileSync(join(folder,'canvas 900.phasepaint')))
  for(const [word,value] of [[1,4097],[2,0],[2,4096]]){
    const copy=Buffer.from(damaged); copy.writeUInt32LE(value,word*4)
    if(word===2&&value===4096)copy.writeUInt32LE(4096,4)
    const file=join(folder,'damaged.phasepaint'); writeFileSync(file,gzipSync(copy))
    assert.notEqual(invoke([file,'--crop-stream','demo','1']).status,0)
  }
  assert.notEqual(invoke([join(folder,'missing.phasepaint'),'--check']).status,0)
})
