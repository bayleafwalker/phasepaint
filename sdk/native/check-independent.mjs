// Feed the same edition to the standalone Python reader, Wasm and native.
// The Python side generates requests from the public fields independently.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {gzipSync,crc32} from 'node:zlib'
import {openEdition} from '../request.mjs'
import {open} from '../core.mjs'
import {packMedia} from '../media/index.mjs'

const bin=process.env.PP_CHECK_DIR??'out'
const python=`
import sys,json,base64
sys.path.insert(0,'../independent')
import request
e=request.decode(request.read(sys.argv[1],request.WIRE))
for case in json.loads(sys.argv[2]):
    if isinstance(case,str):
        try:
            e.restore(bytes.fromhex(case))
        except ValueError:
            print("null")
            continue
        raise AssertionError("accepted wrong request")
    sample,crop,size,holds,hidden,wire=case
    generated=e.save(int(sample),crop=crop,size=size,holds=holds)
    pixels,events=e.evaluate(bytes.fromhex(wire),hidden=hidden)
    print(json.dumps([generated.hex(),base64.b64encode(pixels).decode(),events]))
`
const life=readFileSync('../../experiments/living/lifeblood/life.wasm')
const file=process.argv[2]+'/edition.pp',moment=process.argv[2]+'/saved.pr'
const plain=readFileSync(bin+'/north-mole.lfb'),delta=readFileSync(bin+'/north-mole.lfd')
// Relocate the two clock records and every numeric reference to them.
// An old PR01 must fail against the resulting edition, even with the same names.
function swap(input){
  const words=new Uint32Array(Uint8Array.from(input).buffer)
  assert.equal(words[4],2)
  for(let i=8;i<11;i++)[words[i],words[i+3]]=[words[i+3],words[i]]
  let pos=14
  for(let i=0;i<words[6];i++,pos+=54)words[pos]^=1
  for(let i=0;i<words[5];i++){
    if(words[pos+1]!==64)words[pos+1]^=1
    pos=words[pos+3+words[pos+2]]
  }
  assert.equal(pos,words.length)
  return Buffer.from(words.buffer)
}
function malformed(b,change){
  const bad=Buffer.from(b)
  change(bad)
  bad.writeUInt32LE(crc32(bad.subarray(0,-4)),bad.length-4)
  return bad
}
let cases=0,invalid=0,filtered=0,prior
const frames=[]
const corpus=[{version:1,profile:'layered-pr01'}]
for(const [program,names,gzip] of [[plain,['turn','swell'],true],[swap(plain),['swell','turn'],false],
  [delta,['turn','swell'],false],[swap(delta),['swell','turn'],true]]){
  const wire=await packMedia(gzip?gzipSync(program):program,{title:'Môle',clocks:names})
  writeFileSync(file,wire)
  corpus.push({edition:Buffer.from(wire).toString('base64')})
  const scene=await openEdition(wire,{life}),normal=await scene.createRenderer()
  const ink=plain.readUInt32LE(28)
  const ground=new Uint8Array(new Uint32Array(scene.info.width*scene.info.height).fill(ink).buffer)
  const overlay=await open(wire,{life,ground}),masked=await overlay.createRenderer()
  const queries=[]
  for(const sample of [0n,287n,288n,299n,300n,9007199254740993n,2n**64n-1n]){
    for(const [holds,hidden] of [[{},[]],[{turn:[4,10]},[]],[{swell:[1,3]},[]],
      [{turn:[5,12],swell:[1,3]},[]],[{turn:[2,5]},['turn']],[{},['swell']],[{},names]]){
      const crop=hidden.length?[13,4,52,36]:[0,0,96,48]
      const [x,y,width,height]=crop
      const size=hidden.length?[31,27]:[96,48]
      const record=scene.save({sample,viewport:{x,y,width,height},outputWidth:size[0],outputHeight:size[1],phases:holds})
      queries.push([String(sample),crop,size,holds,hidden,Buffer.from(record).toString('hex')])
    }
  }
  const both=scene.save({phases:{turn:[1,3],swell:[3,7]}})
  const wrong=[malformed(both,b=>b.writeUInt32LE(0,4)),malformed(both,b=>b[91]=1),
    malformed(both,b=>b.writeUInt32LE(0,96)),malformed(both,b=>b.writeUInt32LE(0xffffffff,20)),
    malformed(both,b=>b.copy(b,100,44,100)),malformed(both,b=>b.set(Buffer.concat([b.subarray(100,156),b.subarray(44,100)]),44))]
  if(prior)wrong.push(prior)
  prior=Buffer.from(both)
  const rows=[...queries,...wrong.map(b=>b.toString('hex'))]
  const p=spawnSync('python3',['-B','-c',python,file,JSON.stringify(rows)],
    {encoding:'utf8',timeout:15000,maxBuffer:4<<20})
  assert.equal(p.status,0,p.stderr)
  const results=p.stdout.trim().split('\n').map(line=>JSON.parse(line))
  assert.equal(results.length,rows.length)
  for(const [i,row] of rows.entries()){
    if(typeof row==='string'){
      const bad=Buffer.from(row,'hex')
      assert.equal(results[i],null)
      assert.throws(()=>scene.restore(bad))
      writeFileSync(moment,bad)
      assert.equal(spawnSync(bin+'/check-request',[file,moment]).status,2)
      corpus.push({request:row,reject:true})
      invalid++
      continue
    }
    const [record,frame,events]=results[i]
    const hidden=row[4],pixels=Buffer.from(frame,'base64')
    assert.equal(record,row[5])
    const saved=Buffer.from(record,'hex')
    const q=scene.restore(saved)
    const args=[file,moment]
    const r=hidden.length?masked:normal
    if(hidden.length){
      q.hidden=hidden
      args.push(String(hidden.reduce((mask,k)=>mask|1<<names.indexOf(k),0)),String(ink))
      filtered++
    }
    writeFileSync(moment,saved)
    const n=spawnSync(bin+'/check-request',args)
    assert.equal(n.status,0,n.stderr.toString())
    assert.ok(n.stdout.subarray(0,saved.length).equals(saved))
    if(process.env.INJECT_REQUEST==='1'&&i===5)pixels[0]^=1
    assert.ok(pixels.equals(n.stdout.subarray(saved.length)),'independent/native pixels '+i)
    assert.ok(pixels.equals(Buffer.from(r.draw(q))),'independent/Wasm pixels '+i)
    assert.deepEqual(r.events(q),events)
    const dt=flag=>(r.nextChange(q,flag)??q.sample)-q.sample
    assert.equal(n.stderr.toString().trim(),[dt(true)+' '+dt(false),...events].join('\n'))
    if(!frames[i])frames[i]=frame
    else assert.equal(frames[i],frame,'clock relocation changed pixels')
    corpus.push({request:record,hidden,rgba:frame,events})
    cases++
  }
  normal.close();masked.close();overlay.close()
  scene.close()
}
const output=process.env.PP_REQUEST_CORPUS??process.argv[2]+'/requests.jsonl'
writeFileSync(output,corpus.map(row=>JSON.stringify(row)+'\n').join(''),{flag:'wx'})
const replay=spawnSync('python3',['-B','../independent/replay.py',output],{encoding:'utf8'})
assert.equal(replay.status,0,replay.stderr)
assert.equal(replay.stdout.trim(),cases+' accepted, '+invalid+' rejected')
console.log({cases,invalid,filtered})
