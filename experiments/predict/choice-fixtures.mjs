// Leave each authored rig out entirely. Only synthetic decisions derived from
// the OTHER rigs may influence a held-out proposal order.
import {invoke} from './local-predict.mjs'
export {predict} from './local-predict.mjs'
import assert from 'node:assert/strict'
import {accepted} from '../living/rig/choices.mjs'
import {methods} from '../living/rig/pin-review.mjs'
import {encode,frames,project,rotate} from '../living/rig/model.mjs'
import {prepare,renderValidated} from '../living/render.mjs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'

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
export const trials=[]
for(const [id,path] of motions.entries()){
  const root=id%2===0
  for(const [start,count] of [[15,1],[5,2],[14,4]]){
    const missing=i=>(i-start+16)%16<count
    const truth=path.map((x,i)=>[x,Math.round(path[(i+3)%16]/2)])
    const observed=truth.map((p,i)=>missing(i)?null:p)
    trials.push({id,root,truth,observed})
  }
}
function source({id,root,observed}){
  const joints=[]
  if(!root)joints.push({id:'mount',parent:null,pivot:[12,12],path:observed.map((_,i)=>[0,0,(i>>2)%4])})
  joints.push({id:'vane',parent:root?null:'mount',pivot:[14,12],
    path:observed.map((p,i)=>[...(p??[5,4]),(i>>2)%4])})
  const width=id<8?3+id:9
  const pixels=new Uint8Array(width*3).fill(255)
  if(id>=8)for(let bit=0;bit<8;bit++)if(id&(1<<bit))pixels[bit]=0
  const parts=[{id:'paddle',joint:'vane',rect:[12,12,width,3],
    coverage:encode(pixels)}]
  if(!root)parts.push({id:'base',joint:'mount',rect:[11,11,4,2],coverage:encode(new Uint8Array(8).fill(255))})
  return project({version:2,id:'pin-study-'+id,width:64,height:64,clocks:[{id:'wind'}],
    layers:[{id:'back',kind:'plate',color:'#223344',rect:[0,0,64,64]},
      {id:'arm',kind:'articulated',clock:'wind',color:'#ffddbb',rect:[20,20,24,24],joints,parts}],events:[]})
}

function distance([x,y],[u,v]){return (x-u)**2+(y-v)**2}
export async function trial(t,reply,donor){
  const doc=source(t)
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
  const choices=new Map(donor?inspect.filter(e=>e.spread>0).map(e=>
    [e.pose,[...methods].sort((a,b)=>error(e,a)-error(e,b))[0]]):[])
  const file=choices.size?await accepted(doc,report,choices):null
  return {doc,report,file,error}
}

export function verify(doc){
  if(!process.env.PLAYER)return 0
  const dir=mkdtempSync(join(tmpdir(),'pin-rank-'))
  try{
    const scene=prepare(doc.scene)
    const packed=invoke(process.env.PLAYER,['--compile','144'],{input:JSON.stringify(scene),timeout:10000})
    writeFileSync(join(dir,'demo.qfp.gz'),packed)
    const n=scene.layers[1].joints[0].path.length
    const phases=Buffer.alloc((n+1)*8)
    for(let i=0;i<=n;i++){
      phases.writeUInt32LE(i%n,8*i)
      phases.writeUInt32LE(n,8*i+4)
    }
    const raw=invoke(process.env.PLAYER,['--phase-stream','demo',String(n+1)],
      {env:{...process.env,PP_PACK_DIR:dir},input:phases,timeout:10000})
    const frames=Array.from({length:n+1},(_,i)=>Buffer.from(renderValidated(scene,{wind:[i%n,n]})))
    assert.ok(raw.equals(Buffer.concat(frames)))
    return frames.length
  }finally{rmSync(dir,{recursive:true,force:true})}
}
