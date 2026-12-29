// Leave each authored rig out entirely. Only synthetic decisions derived from
// the OTHER rigs may influence a held-out proposal order.
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {accepted,learn} from '../living/rig/choices.mjs'
import {methods,revisePins,bindPins,readPins} from '../living/rig/pin-review.mjs'
import {encode,frames,project,rotate} from '../living/rig/model.mjs'
import {prepare,renderValidated} from '../living/render.mjs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'

const motions=[
  [0,1,2,3,4,4,3,2,0,-1,-2,-3,-4,-4,-3,-1],
  [0,0,0,1,3,3,3,2,2,1,0,0,-1,-2,-1,0],
  [-3,-3,-2,-1,0,1,2,3,3,2,1,0,-1,-2,-3,-3],
  [3,2,1,0,-1,-1,-2,-2,-1,0,2,3,3,3,4,4],
  [0,0,0,0,4,4,4,4,3,2,1,0,0,0,0,0],
  [0,-1,-2,-2,-1,0,1,2,3,3,2,1,0,1,1,1],
  [0,1,2,3,3,2,2,2,2,3,4,4,3,2,1,0],
  [0,2,3,3,2,0,-2,-3,-2,0,1,1,0,-1,-1,-1]
]
const trials=[]
for(const [id,path] of motions.entries()){
  const root=id%2===0
  for(const [start,count] of [[15,1],[5,2],[14,4]]){
    const missing=i=>(i-start+16)%16<count
    const truth=path.map((x,i)=>[x,Math.round(path[(i+3)%16]/2)])
    const observed=truth.map((p,i)=>missing(i)?null:p)
    trials.push({id,root,truth,observed})
  }
}
// Fit the simulator once. No original hidden positions are sent to Python.
const proposals=JSON.parse(execFileSync(process.env.PY||'python3',['-c',
  'import json,sys,torch; from repair import repair,models; torch.set_num_threads(1); net=models(); print(json.dumps([repair(path,root,net) for path,root in json.load(sys.stdin)]))'],
  {cwd:fileURLToPath(new URL('.',import.meta.url)),input:JSON.stringify(trials.map(t=>[t.observed,t.root]))}))

function source({id,root,observed}){
  const joints=[]
  if(!root)joints.push({id:'mount',parent:null,pivot:[12,12],path:observed.map((_,i)=>[0,0,i>>2])})
  joints.push({id:'vane',parent:root?null:'mount',pivot:[14,12],
    path:observed.map((p,i)=>[...(p??[5,4]),(i>>2)%4])})
  const width=3+id
  const parts=[{id:'paddle',joint:'vane',rect:[12,12,width,3],
    coverage:encode(new Uint8Array(width*3).fill(255))}]
  if(!root)parts.push({id:'base',joint:'mount',rect:[11,11,4,2],coverage:encode(new Uint8Array(8).fill(255))})
  return project({version:2,id:'pin-study-'+id,width:64,height:64,clocks:[{id:'wind'}],
    layers:[{id:'back',kind:'plate',color:'#223344',rect:[0,0,64,64]},
      {id:'arm',kind:'articulated',clock:'wind',color:'#ffddbb',rect:[20,20,24,24],joints,parts}],events:[]})
}

function distance([x,y],[u,v]){return (x-u)**2+(y-v)**2}
async function trial(t,index){
  const doc=source(t),reply=proposals[index]
  const filled=t.observed.flatMap((p,i)=>p?[]:[i])
  const inspect=filled.map(i=>{
    const transform=frames(doc.scene.layers[1],i).get('vane')
    const canvas=offset=>rotate(transform.parentTurn,...offset).map((v,k)=>v+transform.anchor[k])
    const proposals=Object.fromEntries(methods.map(m=>[m,canvas(reply.candidates[m][i])]))
    const points=Object.values(proposals)
    const spread=Math.sqrt(Math.max(...points.flatMap(p=>points.map(q=>distance(p,q)))))
    return {pose:i+1,proposals,spread}
  })
  const report={layer:'arm',joint:'vane',heldOutRMS:reply.heldOutRMS,method:reply.recommended,filled,inspect}
  const error=(row,m)=>distance(reply.candidates[m][row.pose-1],t.truth[row.pose-1])
  // A synthetic reviewer picks a proposal closest to the original hidden pin.
  const choices=new Map(inspect.filter(e=>e.spread>0).map(e=>
    [e.pose,[...methods].sort((a,b)=>error(e,a)-error(e,b))[0]]))
  const file=choices.size?await accepted(doc,report,choices):null
  return {doc,report,file,error}
}

function verify(doc){
  if(!process.env.PLAYER)return 0
  const dir=mkdtempSync(join(tmpdir(),'pin-rank-'))
  try{
    const scene=prepare(doc.scene)
    const packed=execFileSync(process.env.PLAYER,['--compile','144'],{input:JSON.stringify(scene),timeout:10000})
    writeFileSync(join(dir,'demo.qfp.gz'),packed)
    const phases=Buffer.alloc(17*8)
    for(let i=0;i<17;i++){
      phases.writeUInt32LE(i%16,8*i)
      phases.writeUInt32LE(16,8*i+4)
    }
    const raw=execFileSync(process.env.PLAYER,['--phase-stream','demo','17'],
      {env:{...process.env,PP_PACK_DIR:dir},input:phases,timeout:10000})
    const frames=Array.from({length:17},(_,i)=>Buffer.from(renderValidated(scene,{wind:[i%16,16]})))
    assert.ok(raw.equals(Buffer.concat(frames)))
    return frames.length
  }finally{rmSync(dir,{recursive:true,force:true})}
}

const evaluated=await Promise.all(trials.map(trial))
const totals={pins:0,better:0,worse:0,original:0,reranked:0,ties:0,tieBetter:0,tieWorse:0,native:0}
for(const [i,t] of trials.entries()){
  const {doc,report,error}=evaluated[i]
  const files=evaluated.filter((_,k)=>trials[k].id!==t.id&&trials[k].root===t.root&&
    trials[k].observed.filter(p=>!p).length===report.filled.length).map(x=>x.file).filter(Boolean)
  const rank=files.length?await learn(doc,report,files):null
  const staged=new Map()
  for(const row of report.inspect){
    const scores=rank?.(row)
    const method=scores?.order[0]??report.method
    const before=error(row,report.method),after=error(row,method)
    const tied=error(row,scores?.tie??report.method)
    totals.ties+=tied
    totals.tieBetter+=Number(tied<before)
    totals.tieWorse+=Number(tied>before)
    totals.pins++
    totals.original+=before;totals.reranked+=after
    totals.better+=Number(after<before);totals.worse+=Number(after>before)
    staged.set(row.pose,method)
  }
  totals.native+=verify(revisePins(doc,report,staged))
}
assert.equal(totals.pins,56)
console.log({...totals,baselineRMS:Math.sqrt(totals.original/totals.pins),
  rerankedRMS:Math.sqrt(totals.reranked/totals.pins),tieRMS:Math.sqrt(totals.ties/totals.pins)})


// Optional local examples contain no saved choices. Select the first pair of
// different root rigs with disagreement across the four-pose gap.
if(process.argv[2]){
  const folder=process.argv[2]
  const demos=evaluated.filter((run,i)=>trials[i].root&&run.report.filled.length===4&&run.file).slice(0,2)
  assert.equal(demos.length,2)
  mkdirSync(folder)
  for(const [i,{doc,report}] of demos.entries()){
    const updated=revisePins(doc,report,report.inspect.map(row=>[row.pose,report.method]))
    const bound=await bindPins(doc,updated,'arm','vane',report)
    await readPins(doc,bound)
    const name=join(folder,'study-'+(i+1))
    writeFileSync(name+'.rig.json',JSON.stringify(doc),{flag:'wx'})
    writeFileSync(name+'.review.json',JSON.stringify(bound),{flag:'wx'})
    console.log(name,report.method,report.inspect.map(row=>[row.pose,row.spread]))
  }
}
