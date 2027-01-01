// Run from the repository root with a freshly built native SDK.
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {crc32} from 'node:zlib'
import assert from 'node:assert/strict'
import {fixtures} from './portable-check.mjs'
import {openEdition} from './request.mjs'
import {performanceSource} from '../experiments/living/performance.mjs'
import {compilePerformance,compileTake,openTake} from './take.mjs'

const root=mkdtempSync(join(tmpdir(),'pp-take-'))
const file=name=>join(root,name)
const native=process.env.PLAYER??'sdk/native/out/mole'
const max=(1n<<64n)-1n
try{
  fixtures(root)
  for(const name of ['lfb','lfd','pn','qfp1','qfp2']){
    const path=file(name+'.pp'),side=file('views.tk')
    const scene=await openEdition(readFileSync(path),{
      life:readFileSync('experiments/living/lifeblood/life.wasm'),indexed:readFileSync('web/runtime.wasm')})
    const {hz,width,height,clocks}=scene.info
    const render=await scene.createRenderer()
    const first={sample:287n,outputWidth:63,outputHeight:32}
    const crop={outputWidth:39,outputHeight:21,viewport:name==='pn'?
      {x:26941,y:18619,width:127,height:83}:{x:1,y:1,width:width-2,height:height-2}}
    const held=clocks.length?{[clocks[0]]:[2,5]}:{}
    const keys=[{us:0,request:first},{us:1,request:{...crop,phases:held}},
      {us:3001,request:crop},{us:1000001,request:{...first,sample:max-2n}},
      {us:2000001,request:{...crop,sample:10n}}]
    const wire=compileTake(scene,keys)
    const take=openTake(scene,wire)
    assert.deepEqual(compileTake(scene,keys.map((_,i)=>take.key(i))),wire)
    const run=us=>spawnSync(native,[path,'--take',side,String(us)])
    function verify(wire,take,dense=false){
      writeFileSync(side,wire)
      const times=[max,0n,1n,...(dense?[2999n,3000n]:[3000n,3001n]),BigInt(Math.ceil(1e6/hz)),1000000n,1000001n,
        1999999n,2000001n,1n]
      const probe=spawnSync(join(dirname(native),'check-take'),[path,side,...times.map(String)])
      assert.equal(probe.status,0,probe.error?.message??probe.stderr?.toString())
      const deadlines=probe.stdout.toString().trim().split('\n')
      assert.equal(deadlines.length,times.length)
      const expected=[]
      for(const us of times){
        const q=take.at(us)
        assert.equal(deadlines[expected.length],[q.sample,take.nextChange(render,us)??0n,
          take.nextChange(render,us,false)??0n].join(' '),name+' time '+us)
        const n=run(us)
        assert.equal(n.status,0,name+' '+n.stderr.toString())
        const rgba=Buffer.from(render.draw(q))
        assert.ok(n.stdout.equals(rgba),name+' pixels at '+us)
        const events=render.events(q)
        assert.equal(n.stderr.toString(),events.map(e=>e+'\n').join(''))
        expected.push({record:[...take.recordAt(us)],events,crc:crc32(rgba)})
      }
      const invalid=[]
      const start=16+new DataView(wire.buffer,wire.byteOffset).getUint32(12,true)
      for(const edit of dense?[
        v=>v.writeUInt32LE(0,4),v=>v.writeUInt32LE(hz+1,8),
        v=>v.writeUInt32LE(0xffffffff,12),v=>v.writeUInt32LE(1,4),
        v=>v.writeBigUInt64LE(0n,start),v=>v.writeUInt32LE(0,start+12),
        v=>v.writeUInt32LE(0xffffffff,start+8),v=>v.writeUInt32LE(0,v.length-8),
        v=>v.writeBigUInt64LE(max,start),v=>{v[20]^=1}
      ]:[v=>v.writeUInt32LE(0,4),v=>v.writeUInt32LE(hz+1,8),
        v=>v.writeUInt32LE(1,12),v=>v.writeUInt32LE(0,28),v=>v.writeUInt32LE(0xffffffff,36),
        v=>v.writeUInt32LE(1,24),v=>v.writeUInt32LE(0,88),
        v=>{v[v.readUInt32LE(84)+4]^=1},
        v=>{const start=v.readUInt32LE(52),end=v.readUInt32LE(68)
          v[start+12]^=1
          v.writeUInt32LE(crc32(v.subarray(start,end-4)),end-4)}]){
        const bad=Buffer.from(wire)
        edit(bad)
        bad.writeUInt32LE(crc32(bad.subarray(0,-4)),bad.length-4)
        invalid.push(bad)
      }
      invalid.push(wire.subarray(0,-1),Uint8Array.of(...wire,0))
      for(const bad of invalid){
        assert.throws(()=>openTake(scene,bad))
        writeFileSync(side,bad)
        assert.equal(run(0n).status,2)
      }
      writeFileSync(side,wire)
      const py=spawnSync('python3',['-B','-c',`
import json,sys,zlib
sys.path.insert(0,'sdk/independent')
from take import Take,request
with open(sys.argv[1],'rb') as f: edition=request.decode(f.read())
with open(sys.argv[2],'rb') as f: take=Take(edition,f.read())
cases=json.load(sys.stdin)
for bad in cases['invalid']:
    try: Take(edition,bytes(bad))
    except ValueError: continue
    raise AssertionError('accepted invalid take')
for us,expected in zip(cases['times'],cases['expected']):
    record=take.record(int(us))
    assert record==bytes(expected['record'])
    pixels,events=edition.evaluate(record)
    assert list(events)==expected['events'] and zlib.crc32(pixels)==expected['crc']
  `,path,side],{input:JSON.stringify({times:times.map(String),expected,invalid:invalid.map(b=>[...b])})})
      assert.equal(py.status,0,py.stderr.toString())
      console.log(name,dense?'TD01':'TK01',wire.length,'bytes',times.length,'seeks',invalid.length,'rejections')
    }
    verify(wire,take)
    if(clocks.length){
      const ids=name==='lfd'?clocks.slice(-1):clocks.slice(0,2)
      const source={channels:ids,frames:[0,3,1000,2000].map((ms,i)=>({ms,
        value:id=>id===ids[0]?[i,5]:[10-i,11]}))}
      const track=compilePerformance(scene,source,Object.fromEntries(ids.map(id=>[id,id])),
        {...crop,sample:27},'TD01')
      verify(track,openTake(scene,track),true)
    }
    if(name==='lfb'||name==='lfd'){
      const source=performanceSource(JSON.stringify({version:1,scene:'stage',hash:'a'.repeat(64),
        clocks:['voice'],frames:[[0,1,3],[7,1,3],[11,2,5],[3600000,2,5]]}))
      const track=compilePerformance(scene,source,{[clocks[0]]:'voice'},{sample:8})
      assert.equal(track.length,256)
      writeFileSync(side,track)
      for(const us of [3600000000,11000,10999,13889,0]){
        const q={sample:8n+BigInt(us)*BigInt(hz)/1000000n,
          phases:{[clocks[0]]:us<11000?[1,3]:[2,5]}}
        const n=run(us)
        assert.equal(n.status,0)
        assert.ok(n.stdout.equals(Buffer.from(render.draw(q))))
        assert.equal(n.stderr.toString(),render.events(q).map(e=>e+'\n').join(''))
      }
    }
    render.close()
    scene.close()
  }
}finally{rmSync(root,{recursive:true,force:true})}
