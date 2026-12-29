// Inputs chosen outside the specification-only decoder session. Keep sample
// values as decimal strings across JSON, including those above 2^53.
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {open} from './core.mjs'
import assert from 'node:assert/strict'

const life=readFileSync('experiments/living/lifeblood/life.wasm')
const python=`
import sys,json,base64
sys.path.insert(0,'sdk/independent')
import lfb1
p=lfb1.load(sys.argv[1])
for row in json.loads(sys.argv[2]):
    t,crop,size,turns=row
    t=int(t)
    b=p.draw(t,crop=crop,size=size,phases=turns)
    print(json.dumps([base64.b64encode(b).decode(),p.events_at(t,phases=turns)]))
`
let state=0x5da08203
function pick(n){
  state=(Math.imul(1664525,state)+1013904223)>>>0
  return state%n
}
const files=['experiments/living/lifeblood/programs/north-mole.qfp.gz',
  'experiments/living/lifeblood/programs/reed-light.qfp.gz',
  'experiments/living/ferry/last-ferry.qfp.gz']
for(const file of files){
  const scene=await open(readFileSync(file),{life})
  const {width,height,clocks}=scene.info
  const r=await scene.createRenderer()
  const cases=Array.from({length:128},(_,i)=>{
    const t=[0n,288n,300n,2n**64n-1n][i]??(BigInt(pick(2**32))<<32n)+BigInt(pick(2**32))
    const x=pick(width),y=pick(height)
    const turns=i%2?clocks.map(()=>{const d=1+pick(0xfffffffe);return [pick(d),d]}):null
    return [String(t),[x,y,1+pick(width-x),1+pick(height-y)],[1+pick(92),1+pick(61)],turns]
  })
  const p=spawnSync('python3',['-B','-c',python,file,JSON.stringify(cases)],{timeout:10000,encoding:'utf8',maxBuffer:16<<20})
  assert.equal(p.status,0,p.stderr)
  const rows=p.stdout.trim().split('\n')
  assert.equal(rows.length,cases.length)
  cases.forEach(([t,[x,y,width,height],[outputWidth,outputHeight],turns],i)=>{
    const req={sample:BigInt(t),viewport:{x,y,width,height},outputWidth,outputHeight}
    if(turns)req.phases=Object.fromEntries(clocks.map((key,j)=>[key,turns[j]]))
    const [frame,events]=JSON.parse(rows[i])
    const bytes=Buffer.from(frame,'base64')
    if(process.argv.includes('--inject')&&i===57)bytes[0]^=1
    assert(bytes.equals(Buffer.from(r.draw(req))),file+' frame '+i)
    assert.deepEqual(r.events(req),events)
  })
  console.log(file,rows.length,'views and events matched')
}
