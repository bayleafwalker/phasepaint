// Advisory only. Each proposal competes as a complete circular gap. A pose
// index is one-based in the review and zero-based on the joint.
import {frames,project} from '../living/rig/model.mjs'
import {learn} from '../living/rig/choices.mjs'
import {digest,readPins,methods,revisePins} from '../living/rig/pin-review.mjs'
import {readFileSync,statSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'

const square=([x,y],[a,b])=>(x-a)**2+(y-b)**2
const rms=values=>Math.sqrt(values.reduce((a,b)=>a+b,0)/values.length)
const acceleration=([a,b],[x,y],[u,v])=>(a+u-2*x)**2+(b+v-2*y)**2

export function compareGaps(doc,report,rank,{motion=true,disagreement=true}={}){
  if(!motion&&!disagreement)throw Error('Select at least one feature')
  const layer=doc.scene.layers.find(l=>l.id===report.layer)
  const joint=layer.joints.find(j=>j.id===report.joint)
  const n=joint.path.length
  const rows=new Map(report.inspect.map(r=>[r.pose-1,r]))
  const at=i=>(i+n)%n
  if(rows.size===n)throw Error('At least one visible pin required')
  const visible=i=>rows.has(at(i))?null:joint.path[at(i)].slice(0,2)
  const result=[]
  for(let i=0;i<n;i++){
    if(!rows.has(i)||rows.has(at(i-1)))continue
    const gap=[]
    while(rows.has(at(i+gap.length)))gap.push(rows.get(at(i+gap.length)))
    const local=gap.map(row=>{
      const pose=frames(layer,row.pose-1).get(joint.id)
      return Object.fromEntries(methods.map(m=>[m,pose.offset(row.proposals[m])]))
    })
    const incoming=gap.map(row=>rank(row))
    const primary=gap.map(()=>report.method)
    const transfer=incoming.map(r=>r.order[0])
    const score=names=>{
      const positions=names.map((m,k)=>local[k][m])
      const path=[visible(i-2),visible(i-1),...positions,visible(i+gap.length),visible(i+gap.length+1)]
      const bends=[]
      for(let j=1;j<path.length-1;j++){
        if(path[j-1]&&path[j+1])bends.push(acceleration(path[j-1],path[j],path[j+1]))
      }
      // The three graph extrapolators use one simulator. Together they
      // contribute one vote, equal to a single analytic candidate.
      const distance=positions.map((point,k)=>{
        const error=m=>square(point,local[k][m])
        return (error('hold')+error('interpolate')+error('hermite')+error('harmonic')+
          (error('linearGraph')+error('compact')+error('graph'))/3)/5
      })
      const held=names.map(m=>report.heldOutRMS?.[m])
      const validation=held.every(v=>Number.isFinite(v)&&v>=0)?rms(held.map(v=>v*v)):null
      return {motion:rms(bends),disagreement:rms(distance),validation}
    }
    const before=score(primary),after=score(transfer)
    const changes=local.some((points,k)=>square(points[primary[k]],points[transfer[k]])>0)
    const features=[...(motion?['motion']:[]),...(disagreement?['disagreement']:[])]
    const gain=features.reduce((sum,key)=>sum+before[key]-after[key],0)/features.length
    const reason=!changes?'same pins':
      before.validation===null||after.validation===null?'no local validation':
      features.some(key=>after[key]>before[key])?'feature regression':
      gain<=Math.max(0,after.validation-before.validation)?'validation margin':'transfer'
    result.push({poses:gap.map(row=>row.pose),before,after,reason,
      imported:transfer,selected:reason==='transfer'?transfer:primary})
  }
  return result
}

export function stage(doc,report,gaps){
  return revisePins(doc,report,gaps.flatMap(g=>g.poses.map((pose,i)=>[pose,g.selected[i]])))
}

if(import.meta.main){
  const matched=process.argv[2]==='--matched'
  const [input,review,out,...files]=process.argv.slice(matched?3:2)
  if(!out||!files.length||files.length>32)
    throw Error('node selective.mjs [--matched] repaired.rig.json review.json NEW_FOLDER OTHER_CHOICES.json [...]')
  const read=file=>{
    if(statSync(file).size>16*1024**2)throw Error('Expected file up to 16 MiB')
    return JSON.parse(readFileSync(file,'utf8'))
  }
  const doc=project(read(input)),report=await readPins(doc,read(review))
  if(await digest(doc)!==report.repairedHash)throw Error('Supply the repaired project with its observed pins')
  let gaps=compareGaps(doc,report,await learn(doc,report,files.map(read)))
  if(matched){
    const layer=doc.scene.layers.find(l=>l.id===report.layer)
    const joint=layer.joints.find(j=>j.id===report.joint)
    const observed=joint.path.map((p,i)=>report.filled.includes(i)?null:p.slice(0,2))
    const {predict}=await import('./local-predict.mjs')
    const [reply]=predict([{observed,root:joint.parent===null}],true)
    for(const row of report.inspect){
      const pose=frames(layer,row.pose-1).get(joint.id)
      for(const m of methods)if(square(pose.offset(row.proposals[m]),reply.candidates[m][row.pose-1]))
        throw Error('Predictor changed. Rebuild the repair and review together.')
    }
    gaps=matchedGaps(observed,reply.candidates,reply.windows,gaps,report.method)
  }
  const proposed=stage(doc,report,gaps)
  mkdirSync(out)
  for(const [name,value] of [['comparison.json',{original:report.method,matched,gaps}],['suggestion.rig.json',proposed]])
    writeFileSync(join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'})
  console.log(gaps.map(g=>[g.poses,g.reason]))
}

// Compare the proposed change against analogous hidden windows of this
// same rig. Window predictions must be fit only to the still-visible arc.
// Neither feature observes the missing offsets: bridge step and proposal RMS.
export function matchedGaps(path,candidates,windows,gaps,incumbent){
  const n=path.length
  const descriptor=(indices,pins)=>{
    const a=path[(indices[0]+n-1)%n],b=path[(indices.at(-1)+1)%n]
    const spread=rms(indices.map((_,k)=>Math.max(...methods.flatMap(m=>
      methods.map(q=>square(pins[m][k],pins[q][k]))))))
    return [Math.sqrt(square(a,b))/(indices.length+1),spread]
  }
  return gaps.map(gap=>{
    const indices=gap.poses.map(i=>i-1)
    if(indices.some(i=>path[i]!==null))throw Error('Target offsets must be hidden')
    const pins=Object.fromEntries(methods.map(m=>[m,indices.map(i=>candidates[m][i])]))
    const target=descriptor(indices,pins)
    const costs=windows.filter(w=>w.indices.length===indices.length).map(w=>{
      if(w.indices.some(i=>!path[i]))throw Error('Validation window crosses hidden pins')
      const distance=square(target,descriptor(w.indices,w.pins))
      const gain=w.indices.reduce((sum,i,k)=>sum+
        square(path[i],w.pins[incumbent][k])-square(path[i],w.pins[gap.imported[k]][k]),0)
      return {distance,gain}
    }).sort((a,b)=>a.distance-b.distance).slice(0,3)
    const transfer=costs.length===3&&costs.every(c=>c.gain>=0)&&costs.filter(c=>c.gain>0).length>=2
    return {...gap,costs,reason:transfer?'transfer':'limited visible support',
      selected:transfer?gap.imported:indices.map(()=>incumbent)}
  })
}
