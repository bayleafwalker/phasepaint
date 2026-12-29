// The independent reader draws every frame, even when both SDK hosts sleep.
// Keep the reader itself unchanged and express the measurements here.
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,writeFileSync,openSync,closeSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {gunzipSync} from 'node:zlib'
import {open} from './core.mjs'
const life=readFileSync('experiments/living/lifeblood/life.wasm')
const python=`
import sys,json,struct
sys.path.insert(0,'sdk/independent')
import lfb1
p=lfb1.load(sys.argv[1])
spans=0
writes=p.width*p.height
edges=2*len(p.events)
visits=0
for layer in p.layers:
    slots=[]
    for a,b in zip(layer.offsets,layer.offsets[1:]):
        runs=struct.iter_unpack('<II',p._data[4*a:4*b])
        slots.append(((b-a)//2,sum(y-x for x,y in runs)))
    spans+=max(n for n,_ in slots)
    writes+=max(n for _,n in slots)
    if len(slots)>1:
        edges+=len(slots)
        visits+=2*sum(n for n,_ in slots)
print(json.dumps([spans,writes,edges,visits]))
for crop,size,start,count in json.loads(sys.argv[2]):
    prior=None
    changes=[]
    for k in range(count):
        t=int(start)+k
        value=(p.draw(t,crop=crop,size=size),p.events_at(t))
        if value!=prior:
            changes.append([k,prior is None or value[0]!=prior[0]])
        prior=value
    print(json.dumps(changes))
`
const last=(1n<<64n)-1n
for(const file of ['lifeblood/programs/north-mole','lifeblood/programs/reed-light','ferry/last-ferry']){
  const path='experiments/living/'+file+'.qfp.gz'
  const scene=await open(readFileSync(path),{life})
  const {width:w,height:h,cost}=scene.info
  const renderer=await scene.createRenderer()
  const full=[0,0,w,h]
  const cases=[[full,[1,1],'0',512],[full,[8,4],String(last-511n),512],
    [[1,1,w-2,h-2],[31,12],'1000000000000000000',512]]
  if(file.endsWith('north-mole'))for(const crop of [[57,26,6,5],[24,30,1,1],full])
    cases.push([crop,[8,4],'0',2880])
  const p=spawnSync('python3',['-B','-c',python,path,JSON.stringify(cases)],
    {timeout:60000,encoding:'utf8',maxBuffer:1<<20})
  assert.equal(p.status,0,p.stderr)
  const [work,...rows]=p.stdout.trim().split('\n').map(JSON.parse)
  assert.deepEqual(work,[cost.maxSpans,cost.maxSourceWrites,cost.maxWakeEdges,cost.maxWakeSpans])
  assert.equal(rows.length,cases.length)
  const raw=gunzipSync(readFileSync(path))
  const header=Buffer.alloc(4)
  header.writeUInt32LE(raw.length)
  const requests=cases.map(([crop,size,start,count])=>{
    const row=Buffer.alloc(64)
    ;[...crop,...size,start,count].forEach((value,i)=>row.writeBigUInt64LE(BigInt(value),8*i))
    return row
  })
  const dir=mkdtempSync(join(tmpdir(),'deadline-input-'))
  let native,fd
  try{
    const file=join(dir,'views')
    writeFileSync(file,Buffer.concat([header,raw,...requests]))
    fd=openSync(file,'r')
    native=spawnSync('sdk/native/out/check-deadlines',[],{stdio:[fd,'pipe','pipe'],timeout:30000})
  }finally{
    if(fd!==undefined)closeSync(fd)
    rmSync(dir,{recursive:true,force:true})
  }
  if(native.error)throw native.error
  assert.equal(native.status,0,native.stderr?.toString())
  const data=native.stdout
  assert.deepEqual(work,work.map((_,i)=>Number(data.readBigUInt64LE(i*8))))
  let offset=32,draws=0,frames=0
  for(const [i,[[x,y,width,height],[outputWidth,outputHeight],start,count]] of cases.entries()){
    for(const events of [false,true]){
      const q={viewport:{x,y,width,height},outputWidth,outputHeight}
      let next=BigInt(start)
      const changes=new Set(rows[i].filter(([,visual])=>events||visual).map(([k])=>k))
      for(let k=0;k<count;k++){
        frames++
        q.sample=BigInt(start)+BigInt(k)
        const delta=data.readBigUInt64LE(offset+16*k+(events?8:0))
        const deadline=renderer.nextChange(q,events)
        assert.equal(deadline,delta?q.sample+delta:null,file+' native deadline at '+q.sample)
        if(q.sample===next){
          draws++
          next=deadline
          if(process.argv.includes('--inject')&&i===0&&events)next=null
          assert(next===null||next>q.sample&&next<=last)
        }else assert(!changes.has(k),file+' slept through change at '+q.sample)
      }
    }
    offset+=16*count
  }
  assert.equal(offset,data.length)
  renderer.close()
  scene.close()
  console.log(file,work,draws,'requests for',frames,'sample checks')
}
