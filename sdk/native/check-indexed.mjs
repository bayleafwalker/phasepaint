import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {gzipSync,gunzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {openEdition} from '../request.mjs'
import {packMedia} from '../media/index.mjs'

const bin=process.env.PP_CHECK_DIR??'out'
const dir=process.argv[2],file=dir+'/demo.qfp.gz',pr=dir+'/q.pr'
const indexed=readFileSync('../../web/runtime.wasm')
const area=1720*720,max=2n**64n-1n
const words=(...values)=>Buffer.from(Uint32Array.from(values).buffer)
const header=words(0x31504651,1720,720,384,0,1)
const plate=Buffer.alloc(area*4,words(0xff332211))
const cmds=Buffer.alloc(384*4)
const sprite=words(2,1,0xffff0000,0xff00ff00)
// Clip a sprite across the left edge, then remove it on sample 1.
const raw=Buffer.concat([header,plate,sprite,words(1,0,-1,0,255),cmds.subarray(4)])
// A reference covers all but 385 plate words and a transposed block
// holds the sprite command. Nonzero rotation exercises the tail wrap.
const compressed=Buffer.concat([words(0x32504651,5,0,6),header,
  words(0,area-385),plate.subarray(385*4),words(6,385,6,137),
  words(0,5),sprite,words(1),words(4,4),words(0,-1,0,255)])
const packed=Buffer.concat([compressed,words(0,383),cmds.subarray(4)])
packed.writeUInt32LE(6,4)
function run(command,args){
  const n=spawnSync(command,args,{maxBuffer:6*1024*1024,env:{...process.env,PP_PACK_DIR:dir}})
  assert.equal(n.status,0,n.stderr?.toString())
  if(command===bin+'/check-request'&&args.length===2){
    assert.equal(n.stderr.toString().trim(),expectedDeadlines)
  }
  return n.stdout
}
// A tinted track supersedes an earlier opaque track. Two translucent
// sprite commands then cross the left edge of the same sampled row.
const track=(ink)=>words(2,16,1,0,1,0,1,...Array.from({length:16},(_,i)=>ink+i),
  ...Array.from({length:384},(_,i)=>i%16))
const overlap=Buffer.concat([words(0x31504651,1720,720,384,2,1),plate,
  track(0xff001100),track(0x88123400),words(2,1,0xaaff3344,0x66009922),
  words(2,0,-1,0,137,0,0,0,199),cmds.subarray(4),words(0x544e4954,0,1)])
const corpus=[{version:1,profile:'indexed-pr01'}]
let accepted=0,rejected=0
let expectedDeadlines
let comparisons=0,desktop=0,invalid=0,views=0,checked=0
function crop(pixels,q){
  const {viewport:{x,y,width,height},outputWidth:w,outputHeight:h}=q
  const out=Buffer.alloc(w*h*4)
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const col=x+Math.floor((i+.5)*width/w)
    const row=y+Math.floor((j+.5)*height/h)
    const at=(row*1720+col)*4
    out.set(pixels.subarray(at,at+4),(j*w+i)*4)
  }
  return out
}
function match(renderer,pixels,request){
  const result=Buffer.from(renderer.draw(request))
  if(process.env.INJECT_VIEW==='1')result[0]^=1
  assert.ok(result.equals(crop(pixels,request)),JSON.stringify(request.viewport))
  views++
}
for(const [id,bytes,hz] of [
  ['sprite',raw,12],['reference',packed,12],['overlap',overlap,12],
  ['demo',gunzipSync(readFileSync('../../blood-native/packs/demo.qfp.gz')),12],
  ['light',gunzipSync(readFileSync('../../experiments/longform/demo.qfp.gz')),12],
  ['mole',gunzipSync(readFileSync('../../experiments/living/lifeblood/packs/north-mole.qfp.gz')),144]
]){
  const gzip=gzipSync(bytes),wire=await packMedia(gzip,{},{indexedHint:id==='light'||id==='reference'})
  corpus.push({edition:Buffer.from(wire).toString('base64')})
  const scene=await openEdition(wire,{indexed})
  const {cost}=scene.info
  assert.equal(scene.info.hz,hz)
  await assert.rejects(openEdition(wire,{indexed,limits:{maxSourceWrites:cost.maxSourceWrites-1}}),/budget/)
  for(const name of ['maxWakeEdges','maxWakeSpans']){
    await assert.rejects(openEdition(wire,{indexed,limits:{[name]:cost[name]-1}}),/wake budget/)
  }
  const a=await scene.createRenderer(),b=await scene.createRenderer()
  const capped=await openEdition(wire,{indexed,limits:{maxPixels:131072}})
  const c=await capped.createRenderer()
  assert.equal(capped.info.memory.surfaceBytes,12*131072)
  assert.ok(capped.info.memory.linearBytes<scene.info.memory.linearBytes)
  assert.equal(scene.info.memory.surfaceBytes,area*8)
  for(const sample of [0n,1n,383n,384n,1000000000n,max,0n]){
    const pixels=a.draw({sample})
    if(process.env.INJECT_INDEXED_PIXEL==='1')pixels[100]^=1
    if(id==='sprite'||id==='reference')
      assert.equal(Buffer.from(pixels).readUInt32LE(),sample%384n===0n?0xff00ff00:0xff332211)
    if(process.env.PLAYER&&sample<=9007199254740991n){
      writeFileSync(file,gzip)
      assert.ok(run(process.env.PLAYER,['--seek','demo',String(sample)]).equals(Buffer.from(pixels)),id)
      desktop++
    }
    writeFileSync(file,sample===1n?bytes:wire)
    assert.ok(run(bin+'/mole',[file,String(sample)]).equals(Buffer.from(pixels)),id)
    const q={sample,viewport:{x:13,y:2,width:1663,height:715},outputWidth:137,outputHeight:55}
    const record=scene.save(q)
    writeFileSync(pr,record)
    writeFileSync(file,wire)
    const dt=(b.nextChange(q)??sample)-sample
    expectedDeadlines=dt+' '+dt
    const result=run(bin+'/check-request',[file,pr])
    assert.deepEqual(result.subarray(0,48),Buffer.from(record))
    const target=new Uint8Array(137*55*4)
    assert.equal(b.draw(scene.restore(record),target),target)
    assert.ok(result.subarray(48).equals(target))
    assert.ok(crop(pixels,q).equals(target))
    const {x,y,width,height}=q.viewport
    const args=[sample,x,y,width,height,q.outputWidth,q.outputHeight].map(String)
    assert.ok(run(bin+'/mole',[file,...args]).equals(target),'compact host '+id)
    const witness=Buffer.from(target)
    if(process.env.INJECT_REPLAY_PIXEL==='1'&&!accepted)witness[0]^=1
    corpus.push({request:Buffer.from(record).toString('hex'),hidden:[],events:[],rgba:witness.toString('base64')})
    accepted++
    if(sample===1n){
      const damaged=Buffer.from(record)
      damaged[12]^=1
      corpus.push({request:damaged.toString('hex'),reject:true})
      rejected++
    }
    assert.deepEqual(c.draw(capped.restore(record),new Uint8Array(target.length)),target)
    assert.equal(c.nextChange(q),b.nextChange(q))
    const wake=a.nextChange({sample})
    if(sample===max)assert.equal(wake,null)
    if(id==='sprite'||id==='reference'){
      const offset=sample%384n
      const next=sample+(offset===0n?1n:384n-offset)
      assert.equal(wake,next>max?null:next)
      assert.equal(b.nextChange({sample,viewport:{x:40,y:20,width:1,height:1}}),null)
    }
    for(const [x,y,width,height,outputWidth,outputHeight] of [
      [0,0,2,1,7,5],[0,0,1720,720,171,87],[22,91,661,174,661,174],
      [1702,703,18,17,5,50],[1,1,1719,719,71,41],[200,0,512,256,512,256],
      [0,0,513,256,513,256],[0,0,21,32,1,1]
    ]){
      const request={sample,viewport:{x,y,width,height},outputWidth,outputHeight}
      match(b,pixels,request)
      if(outputWidth*outputHeight<=131072)match(c,pixels,request)
      else {
        const sentinel=new Uint8Array(outputWidth*outputHeight*4).fill(42)
        assert.throws(()=>c.draw(request,sentinel),RangeError)
        assert.ok(sentinel.every(n=>n===42))
        assert.throws(()=>c.nextChange(request),RangeError)
      }
    }
    comparisons+=2
  }
  if(id==='sprite'){
    const view={viewport:{x:0,y:0,width:1,height:1},outputWidth:1,outputHeight:1}
    const current=Buffer.from(b.draw({...view,sample:1n}))
    for(let i=2n;i<=384n;i++){
      const expected=crop(a.draw({sample:i}),view)
      assert.equal(expected.equals(current),i<384n)
      checked++
    }
  }
  // The compact renderer keeps its history across both pan directions.
  // Compare warm results with whole-plate crops and a separate Python replay.
  for(const [x,y,scale] of [[333,205,1],[334,206,1],[333,205,1],[333,205,3],[330,205,3],[331,205,3]]){
    const sample=BigInt(x*y+scale)
    const request={sample,viewport:{x,y,width:137*scale,height:55*scale},outputWidth:137,outputHeight:55}
    const frame=Buffer.from(c.draw(request))
    assert.ok(frame.equals(crop(a.draw({sample}),request)),id+' pan '+x)
    corpus.push({request:Buffer.from(scene.save(request)).toString('hex'),hidden:[],events:[],rgba:frame.toString('base64')})
    accepted++
  }
  c.close();capped.close();a.close();b.close();scene.close()
}
const huge=Buffer.concat([header,plate,words(1720,720),plate,words(54),Buffer.alloc(54*16,words(0,0,0,255)),cmds.subarray(4)])
async function reject(bytes){
  await assert.rejects(openEdition(bytes,{indexed}))
  writeFileSync(file,bytes)
  const n=spawnSync(bin+'/mole',[file,'0'])
  assert.equal(n.status,1,n.stderr?.toString())
  const probe=spawnSync('python3',['-B','-c',`
import sys
sys.path.insert(0,'../independent')
import request
try:
    request.decode(request.read(sys.argv[1],request.WIRE))
except ValueError:
    sys.exit(0)
sys.exit(1)
`,file])
  assert.equal(probe.status,0,probe.stderr.toString())
  invalid++
}
await reject(huge)
await reject(raw.subarray(0,-4))
await reject(Buffer.concat([packed,words(0)]))
for(const [i,v] of [[4,2049],[8,7],[12,0],[12,8388609],[packed.length-383*4-4,382]]){
  const bad=Buffer.from(packed)
  bad.writeUInt32LE(v,i)
  await reject(bad)
}
for(const [i,v] of [[6+area,0],[6+area+4,2049],[6+area+5,1],[6+area+8,256]]){
  const bad=Buffer.from(raw)
  bad.writeUInt32LE(v,i*4)
  await reject(bad)
}
for(const gap of [0,0xffffffff])
  await reject(Buffer.concat([words(0x32504651,2,0,raw.length/4-2),raw.subarray(0,-8),words(5,2,1,gap)]))
console.log({comparisons,desktop,invalid,views,checked})
const output=process.env.PP_INDEXED_CORPUS??dir+'/indexed.jsonl'
writeFileSync(output,corpus.map(row=>JSON.stringify(row)+'\n').join(''),{flag:'wx'})
const replay=spawnSync('python3',['-B','../independent/replay.py',output],{encoding:'utf8'})
assert.equal(replay.status,0,replay.stderr)
assert.equal(replay.stdout.trim(),accepted+' accepted, '+rejected+' rejected')
console.log({accepted,rejected})
