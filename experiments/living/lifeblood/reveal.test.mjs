import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync,gzipSync} from 'node:zlib'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openProgram} from './program.mjs'
import {reveals,scheduledReveals,takeReveals,compareTake} from './reveal.mjs'
import reed from '../scene.json' with {type:'json'}
import {prepare,renderValidated} from '../render.mjs'

const file=name=>readFileSync(new URL(name,import.meta.url))
const wasm=file('life.wasm'), player=process.env.PLAYER
const program=bytes=>openProgram(wasm,bytes)
const pack=file('programs/reed-light.qfp.gz')

// Opaque same-colour layers. A pose covers pixel zero iff its bit is set.
function fixture(layers,clocks){
  const words=[0x3142464c,2,1,12,clocks,layers.length,0,0xff123456]
  for(let i=0;i<clocks;i++)words.push(3,1,0)
  for(const [clock,poses] of layers){
    words.push(0xff123456,clock,poses.length)
    let at=words.length+poses.length+1
    words.push(at)
    for(const v of poses)words.push(at+=2*v)
    for(const v of poses)if(v)words.push(0,1)
  }
  return new Uint8Array(new Uint32Array(words).buffer)
}
test('same colour, bit 63, hidden layers, interval right edge and fallback paint',async()=>{
  const p=await program(fixture(Array.from({length:64},()=>[64,[1]]),0))
  assert.equal(p.stackAtPhases([],0,0),(1n<<64n)-1n)
  assert.equal(p.stackAtPhases([],1,0),0n)
  assert.deepEqual(p.drawPhases([]).slice(0,4),p.drawPhases([]).slice(4))
  assert.deepEqual(reveals(p,0,0).pairs,[{visible:63,under:62,share:['1','1'],ratios:[]}])
  assert.equal(reveals(p,1,0).pairs[0].visible,-1)
  for(const x of [-1,2,1.1,2**32,NaN])assert.throws(()=>reveals(p,x,0),/outside/)
  assert.throws(()=>p.stackAtPhases([[0,1]],0,0),/phase pairs/)
  assert.throws(()=>{p.layers[0].poses=8})
})
test('overlapping unequal cadences on one clock retain exact correlations',async()=>{
  const p=await program(fixture([[64,[1]],[0,[1,0]],[1,[0,1]],[0,[1,0,0]]],2))
  const r=reveals(p,0,0)
  assert.equal(r.cells,'8') // 0, 1/3, 1/2 and 2/3 crossed with two halves
  const seen=new Map()
  for(let n=0;n<6;n++)for(let m=0;m<2;m++){
    const expected=[0,n<3?1:-1,m?2:-1,n<2?3:-1].filter(i=>i>=0).reverse()
    const pair=[expected[0],expected[1]??-1].join()
    seen.set(pair,(seen.get(pair)??0)+1)
    assert.equal(p.stackAtPhases([[n,6],[m,2]],0,0),expected.reduce((b,i)=>b|1n<<BigInt(i),0n))
  }
  assert.equal(r.pairs.length,seen.size)
  for(const {visible,under,share:[n,d],ratios} of r.pairs){
    assert.equal(12*Number(n),seen.get([visible,under].join())*Number(d))
    const bits=p.stackAtPhases(ratios,0,0)
    assert.equal(bits.toString(2).length-1,visible)
    assert.equal(bits^(1n<<BigInt(visible)),under<0?0n:(bits&((1n<<BigInt(under+1))-1n)))
  }
})
test('sixty-four turns need only 65 probes to explain 2^64 combinations',async()=>{
  const p=await program(fixture(Array.from({length:64},(_,i)=>[i,[0,1]]),64))
  const r=reveals(p,0,0)
  assert.equal(r.cells,String(1n<<64n))
  assert.equal(r.queries,65)
  assert.equal(r.pairs.length,2081)
  assert.equal(r.pairs.reduce((sum,{share:[n,d]})=>sum+(1n<<64n)*BigInt(n)/BigInt(d),0n),1n<<64n)
})
test('all rendered cells of every Reed Light layer match the authored coverage',async()=>{
  const p=await program(gunzipSync(pack))
  prepare(reed)
  const ratios=[[0,1],[0,1]]
  for(const [i,l] of reed.layers.entries()){
    const {clock,poses}=p.layers[i]
    for(let n=0;n<poses;n++){
      if(clock!==null)ratios[clock]=[n,poses]
      const raw=renderValidated(reed,{sway:ratios[0],glow:ratios[1]},l.id)
      for(let y=0;y<p.height;y++)for(let x=0;x<p.width;x++){
        const bits=p.stackAtPhases(ratios,x,y)
        assert.equal(Boolean(bits&(1n<<BigInt(i))),raw[4*(y*p.width+x)+3]===255)
      }
    }
  }
})
test('native binary stack agrees at wrap and rejects malformed requests',{skip:!player},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'life-stack-'))
  try{
    const query=(...args)=>spawnSync(player,['--stack-phases','demo',...args.map(String)],{env:{...process.env,PP_PACK_DIR:dir},timeout:5000})
    writeFileSync(join(dir,'demo.qfp.gz'),pack)
    const p=await program(gunzipSync(pack))
    for(const [x,y,n] of [[0,0,0],[24,12,2],[63,31,-1],[33,27,93]]){
      const r=query(x,y,n,4,n,163)
      assert.equal(r.status,0,String(r.stderr))
      assert.equal(r.stdout.length,8)
      assert.equal(r.stdout.readBigUInt64LE(),p.stackAtPhases([[n,4],[n,163]],x,y))
    }
    for(const args of [[0,0],[64,0,0,1,0,1],[1,32,0,1,0,1],[0,0,0,0,0,1],['x',0,1,1,0,1]]){
      const r=query(...args)
      assert.equal(r.status,2)
      assert.equal(r.stdout.length,0)
    }
    writeFileSync(join(dir,'demo.qfp.gz'),gzipSync(fixture(Array.from({length:64},()=>[64,[1]]),0)))
    assert.equal(query(0,0).stdout.readBigUInt64LE(),(1n<<64n)-1n)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('timed owners agree with brute force including correlated and frozen clocks',async()=>{
  for(let i=0;i<32;i++){
    const raw=fixture([[0,[1,0]],[1,[0,1,1]],[2,[1,0,1]],[0,[0,0,1]],[3,[0,1]]],4)
    new Uint32Array(raw.buffer).set([6,i%6,2,8,i%8,7,9,(i*2)%9,4,12,0,8],8)
    const p=await program(raw),result=scheduledReveals(p,0,0)
    const count=new Map()
    const pair=ratios=>{
      const mask=p.stackAtPhases(ratios,0,0)
      const bits=[4,3,2,1,0].filter(i=>mask&(1n<<BigInt(i)))
      return [bits[0]??-1,bits[1]??-1].join()
    }
    for(let t=0;t<Number(result.period);t++){
      const key=pair(p.schedule.map(([m,s,o])=>[(s*t+o)%m,m]))
      count.set(key,1+(count.get(key)??0))
    }
    assert.equal(count.size,result.pairs.length)
    for(const row of result.pairs){
      const key=[row.visible,row.under].join()
      assert.equal(pair(row.ratios),key)
      assert.equal(count.get(key),Number(row.samples))
    }
  }
})
test('independent periods beyond safe integers and explicit inspection limit',async()=>{
  const moduli=[43,47,53,59,61,67,71,73,79,83]
  const raw=fixture(moduli.map((_,i)=>[i,[0,1]]),moduli.length)
  const words=new Uint32Array(raw.buffer)
  moduli.forEach((v,i)=>{words[8+i*3]=v})
  const p=await program(raw)
  const result=scheduledReveals(p,0,0)
  assert.equal(BigInt(result.period),moduli.reduce((v,n)=>v*BigInt(n),1n))
  assert.equal(result.pairs.reduce((v,r)=>v+BigInt(r.samples),0n),BigInt(result.period))
  assert.ok(result.work<20000)
  words[8]=100001
  const huge=await program(raw)
  assert.throws(()=>scheduledReveals(huge,0,0),/budget/)
})

test('take durations use actual holds, include hidden changes and retain a final instantaneous key',async()=>{
  const p=await program(fixture([[0,[0,1]],[1,[0,1]],[64,[1]]],2))
  const take={clocks:['a','b'],frames:[[0,0,2,0,2],[5,1,2,0,2],[15,1,2,0,2],[20,0,2,0,2],[31,0,2,1,2]]}
  const review=takeReveals(p,0,0,take)
  assert.deepEqual(review.pairs,[
    {visible:2,under:-1,visits:2,ms:16,longest:11,witness:20},
    {visible:2,under:0,visits:1,ms:15,longest:15,witness:5},
    {visible:2,under:1,visits:1,ms:0,longest:0,witness:31}
  ])
  assert.equal(review.runs.length,4)
  assert.equal(review.duration,31)
  assert.throws(()=>takeReveals(p,0,0,{...take,frames:take.frames.slice(1)}),/timeline/)
  assert.throws(()=>takeReveals(p,0,0,{...take,clocks:[]}),/clocks/)
})

test('compare exported crossings to a free performance, including zero duration',async()=>{
  const p=await program(fixture([[0,[0,1]],[1,[0,1]]],2))
  const take={clocks:['a','b'],frames:[[0,0,2,0,2],[9,1,2,0,2]]}
  const {comparison:c}=compareTake(p,0,0,take)
  assert.equal(c.period,'3')
  assert.equal(c.rows.length,2)
  assert.equal(c.extra.length,1)
  assert.equal(c.extra[0].ms,0)
  assert.deepEqual(c.missed,{sample:'2',ratios:[[2,3],[2,3]],earliest:true})
  take.frames.push([10,1,2,1,2])
  assert.equal(compareTake(p,0,0,take).comparison.missed,null)
  const raw=fixture([[0,[0,1]]],1)
  new Uint32Array(raw.buffer)[8]=100001
  const result=compareTake(await program(raw),0,0,{clocks:['x'],frames:[[0,0,1]]})
  assert.equal(result.comparison,null)
  assert.equal(result.runs.length,1)
})

test('scheduled trace covers wraps, event edges, all bits and exact u64 limits',async()=>{
  const p=await program(gunzipSync(pack))
  const frame=p.draw(0),saved=frame.slice(),before=p.copyProgram()
  const t0=(1n<<64n)-4101n
  const samples=p.trace(17,12,t0,4101)
  assert.deepEqual(frame,saved)
  assert.deepEqual(p.copyProgram(),before)
  assert.equal(samples.length,8202)
  for(let i=0;i<4101;i++){
    const t=t0+BigInt(i)
    const turns=p.schedule.map(([m,s,o])=>[(t*BigInt(s)+BigInt(o))%BigInt(m),m])
    assert.equal(samples[2*i],p.stackAtPhases(turns,17,12))
    assert.deepEqual(p.eventNames.filter((_,k)=>samples[2*i+1]&(1n<<BigInt(k))),p.eventsAtPhases(turns))
  }
  for(const args of [[64,0,0,1],[0,32,0,1],[0,0,0,0],[0,0,0,1000001],[0,0,0,.5],
    [0,0,-1,1],[0,0,2**53,1],[0,0,(1n<<64n)-1n,2]])assert.throws(()=>p.trace(...args),RangeError)
  const q=await program(fixture(Array.from({length:64},()=>[64,[1]]),0))
  assert.deepEqual([...q.trace(0,0,0,1)],[(1n<<64n)-1n,0n])
  assert.deepEqual([...q.trace(1,0,0,1)],[0n,0n])
})
test('trace scratch space preserves the retained ground across calls',async()=>{
  for(const [w,h] of [[1,1],[2,1],[128,64],[128,65],[128,128]]){
    const raw=fixture([[64,[0]]],0)
    const words=new Uint32Array(raw.buffer)
    words[1]=w
    words[2]=h
    const ground=new Uint8Array(words[1]*words[2]*4).fill(255)
    const p=await openProgram(wasm,raw,ground)
    p.trace(0,0,0,4101)
    assert.deepEqual(p.draw(0),new Uint8ClampedArray(ground))
  }
})

// Verify the matching native and Wasm kernels from the repository root.
// out=$(nix build .#blood --offline --no-link --print-out-paths)
// PLAYER="$out/bin/phasepaint" node experiments/living/lifeblood/reveal.test.mjs
// Each --trace demo X Y START COUNT record holds a little-endian layer mask
// and event mask, both u64, for successive samples beginning at START.
test('native trace is identical to Wasm through block boundaries and rejects before writing',{skip:!player},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'life-trace-'))
  try{
    const p=await program(gunzipSync(pack))
    writeFileSync(join(dir,'demo.qfp.gz'),pack)
    const run=(...args)=>spawnSync(player,['--trace','demo',...args.map(String)],{
      env:{...process.env,PP_PACK_DIR:dir,PP_EVENT_LOG:''},timeout:5000})
    for(const start of [0n,123456789123456789n,(1n<<64n)-4101n]){
      const r=run(17,12,start,4101)
      assert.equal(r.status,0,String(r.stderr))
      assert.deepEqual(r.stdout,Buffer.from(p.trace(17,12,start,4101).buffer))
    }
    // Preflight even a range that only overflows in the second output block.
    for(const args of [[0,0,(1n<<64n)-4096n,4097],['bad',0,0,1],[0,'bad',0,1],[0,0,0,1,2],
      [64,0,0,1],[0,32,0,1],[0,0,'bad',1],[0,0,1n<<64n,1],[0,0,(1n<<64n)-1n,2],
      [0,0,0,0],[0,0,0,1000001],[0,0,-1,1],[0,0,0]]){
      const r=run(...args)
      assert.equal(r.status,2,String(args))
      assert.equal(r.stdout.length,0)
    }
    // Alternate all events on and off while the static stack stays full.
    // Check both 64-bit masks directly, independently of Wasm.
    const words=[0x3142464c,1,1,12,1,64,64,0xff123456,2,1,0]
    for(let i=0;i<64;i++){
      const name='event'+i
      words.push(0,0,1,1,2,name.length,...Buffer.from(name),...Array(48-name.length).fill(0))
    }
    for(let i=0;i<64;i++)words.push(0xff123456,64,1,words.length+5,words.length+7,0,1)
    writeFileSync(join(dir,'demo.qfp.gz'),gzipSync(new Uint32Array(words)))
    const last=run(0,0,(1n<<64n)-2n,2)
    assert.equal(last.status,0,String(last.stderr))
    assert.deepEqual(last.stdout,Buffer.concat([Buffer.alloc(24,255),Buffer.alloc(8)]))
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('Blood exposure batches agree with independent stack toggles at both layer limits',async()=>{
  const p=await program(fixture(Array.from({length:64},()=>[64,[1]]),0))
  const points=Uint32Array.of(0,0,0,0,0,62,0,0,63,1,0,63,1,0,0)
  assert.deepEqual([...p.exposureAtPhases([],points)],[0,0,1,1,1])
  const out=new Uint8Array(4096).fill(77)
  for(const bad of [[2,0,0],[0,1,0],[0,0,64],[0,0,0,0,0,0xffffffff],[0,0]]){
    assert.throws(()=>p.exposureAtPhases([],new Uint32Array(bad),out),RangeError)
    assert.ok(out.every(v=>v===77))
  }
  assert.throws(()=>p.exposureAtPhases([],new Uint32Array(4097*3)),RangeError)
  assert.throws(()=>p.exposureAtPhases([],points,new Uint8Array(4)),RangeError)
  const q=await program(gunzipSync(pack))
  const triples=new Uint32Array(4096*3)
  for(let i=0;i<4096;i++)triples.set([i%q.width,Math.floor(i/q.width)%q.height,i%q.layers.length],3*i)
  const phases=[[3,7],[1,8]]
  const image=q.drawPhases(phases).slice()
  assert.equal(q.exposureAtPhases(phases,triples,out),out)
  const color=stack=>q.palette[stack===0n?0:stack.toString(2).length]
  for(let i=0;i<4096;i++){
    const [x,y,j]=triples.subarray(i*3,i*3+3)
    const bits=q.stackAtPhases(phases,x,y)
    assert.equal(out[i],bits>>BigInt(j+1)?0:color(bits)===color(bits^(1n<<BigInt(j)))?1:2)
  }
  assert.deepEqual(q.drawPhases(phases),image)
})
