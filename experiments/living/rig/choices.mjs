import { MAX_POSES } from '../clocks.mjs';
// A file describes decisions on a single rig. No positions, scene names,
// paths, pixels, input observations or original reports are serialized.
import {digest,methods} from './pin-review.mjs'

const version='phasepaint.pin-choices/1'
const identity=/^[0-9a-f]{64}$/
const exact=(value,keys)=>value&&typeof value==='object'&&
  Object.keys(value).length===keys.split(',').length&&keys.split(',').every(k=>Object.hasOwn(value,k))
const layerOf=(doc,report)=>doc.scene.layers.find(l=>l.id===report.layer)

async function lineage(doc,report){
  const rig=layerOf(doc,report)
  const index=id=>rig.joints.findIndex(j=>j.id===id)
  const structure={
    pivots:rig.joints.map(j=>[index(j.parent),...j.pivot]),
    masks:rig.parts.map(p=>[index(p.joint),p.rect,p.coverage]).sort((a,b)=>
      JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0)
  }
  return {scene:await digest(doc.scene.id),rig:await digest(structure)}
}

// Distinguish isolated omissions and longer gaps in a circular path.
function context(doc,report,pose){
  const j=layerOf(doc,report).joints.find(j=>j.id===report.joint)
  const n=j.path.length,missing=new Set(report.filled)
  let count=1
  for(const d of [-1,1]){
    let k=pose-1
    while(count<3&&count<n&&missing.has((k+d+n)%n)){
      k=(k+d+n)%n
      count++
    }
  }
  return (j.parent===null?'root':'child')+count
}

export async function accepted(doc,report,staged){
  const rows=[]
  for(const [pose,chosen] of staged){
    const row=report.inspect.find(entry=>entry.pose===pose)
    if(!row||!methods.includes(chosen))throw Error('Unknown accepted pin')
    if(!row.spread)continue
    const [x,y]=row.proposals[chosen]
    const loss=methods.map(name=>{
      const [u,v]=row.proposals[name]
      return Math.round(1000*((x-u)**2+(y-v)**2)/row.spread**2)
    })
    rows.push({context:context(doc,report,pose),chosen,loss})
  }
  if(!rows.length)throw Error('All methods agreed. There is no preference to export.')
  const body={version,...await lineage(doc,report),rows}
  return {...body,checksum:await digest(body)}
}

export async function learn(doc,report,files){
  if(!Array.isArray(files)||files.length<1||files.length>32)throw Error('Select 1–32 choice files')
  const target=await lineage(doc,report)
  const scenes=new Set([target.scene]),rigs=new Set([target.rig])
  for(const file of files){
    if(!exact(file,'checksum,rig,rows,scene,version')||file.version!==version||
       typeof file.scene!=='string'||typeof file.rig!=='string'||!identity.test(file.scene)||!identity.test(file.rig)||!Array.isArray(file.rows)||
       !file.rows.length||file.rows.length>MAX_POSES)throw Error('Expected a pin choices file')
    const {checksum,...body}=file
    if(checksum!==await digest(body))throw Error('Damaged choices')
    if(scenes.has(file.scene)||rigs.has(file.rig))throw Error('Use distinct paintings and rigs outside this project')
    scenes.add(file.scene)
    rigs.add(file.rig)
    for(const row of file.rows){
      if(!exact(row,'chosen,context,loss')||typeof row.context!=='string'||!/^(root|child)[123]$/.test(row.context)||
        !methods.includes(row.chosen)||!Array.isArray(row.loss)||row.loss.length!==methods.length||
        !row.loss.every(n=>Number.isInteger(n)&&n>=0&&n<=1000)||
        !row.loss.some(n=>n>0)||row.loss[methods.indexOf(row.chosen)]!==0)
        throw Error('Invalid choice scores')
    }
  }
  return entry=>{
    const bucket=context(doc,report,entry.pose)
    const evidence=files.map(f=>f.rows.filter(r=>r.context===bucket)).filter(rows=>rows.length)
    const defaults=[report.method,...methods.filter(m=>m!==report.method)]
    if(!evidence.length||entry.spread===0)return {order:defaults,support:0,tie:report.method}
    // One vote per rig, regardless of the number of hidden pins. The
    // target validation scores remain one equally weighted local prior.
    const scores=methods.map((method,i)=>{
      const local=report.heldOutRMS?.[method]
      const prior=Number.isFinite(local)?Math.min(1,(local/entry.spread)**2):0
      return prior+evidence.reduce((sum,rows)=>
        sum+rows.reduce((s,r)=>s+r.loss[i],0)/(1000*rows.length),0)
    })
    const order=defaults.sort((a,b)=>scores[methods.indexOf(a)]-scores[methods.indexOf(b)])
    const baseline=report.heldOutRMS?.[report.method]
    const tie=Number.isFinite(baseline)?order.find(m=>report.heldOutRMS[m]===baseline):report.method
    return {order,support:evidence.length,tie}
  }
}
