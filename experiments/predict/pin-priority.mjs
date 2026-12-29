import {frames} from '../living/rig/model.mjs'
import {methods} from '../living/rig/pin-review.mjs'

const graph=new Set(['linearGraph','compact','graph'])
export function weight(report,name){
  const rms=report.heldOutRMS?.[name]
  return (graph.has(name)?1/3:1)/(1+(Number.isFinite(rms)?rms*rms:0))
}

const dot=([x,y],[a,b])=>x*a+y*b
const sub=([x,y],[a,b])=>[x-a,y-b]
const distance=(a,b)=>dot(sub(a,b),sub(a,b))

// Strict signed extrema, axis by axis. A held key is not a reversal.
function turns(points,k){
  return [0,1].map(axis=>{
    const incoming=points[k][axis]-points[k-1][axis]
    const outgoing=points[k+1][axis]-points[k][axis]
    return incoming*outgoing<0?Math.sign(incoming):0
  })
}

// Score one arc in the socket frame, bounded by two observed keys.
// Only the two boundary offsets and the proposals enter these scores.
function arcScores(arc,report,left,right){
  const n=arc.length
  const paths=methods.filter(name=>arc.every(r=>r.local.has(name))).map(name=>({
    name,prob:weight(report,name),points:[left,...arc.map(r=>r.local.get(name)),right]
  }))
  const total=paths.reduce((sum,p)=>sum+p.prob,0)
  if(!total)throw Error('Missing valid reference path')
  for(const p of paths){
    p.prob/=total
    p.turns=arc.map((_,k)=>turns(p.points,k+1))
  }
  const mean=arc.map((_,i)=>[0,1].map(axis=>paths.reduce((s,p)=>s+p.prob*p.points[i+1][axis],0)))
  const covariance=(i,j)=>{
    const ensemble=paths.reduce((s,p)=>s+p.prob*dot(sub(p.points[i+1],mean[i]),sub(p.points[j+1],mean[j])),0)
    // Keep an unmodelled bridge component for gaps where all seven
    // extrapolators happen to agree. Unit variance per elapsed pose.
    return ensemble+(Math.min(i,j)+1)*(n-Math.max(i,j))/(n+1)
  }
  return arc.map(({pose},i)=>{
    let joint=0,reversal=0
    const variance=covariance(i,i)
    for(let j=0;j<n;j++)joint+=covariance(i,j)**2/variance
    for(const a of paths)for(const b of paths){
      const separation=distance(a.points[i+1],b.points[i+1])
      if(!separation)continue
      for(let j=Math.max(0,i-1);j<=Math.min(n-1,i+1);j++){
        const conflict=Number(a.turns[j][0]!==b.turns[j][0])+Number(a.turns[j][1]!==b.turns[j][1])
        reversal+=a.prob*b.prob*conflict*Math.sqrt(separation)*(i===j?1:.5)
      }
    }
    const alternatives=paths.map(p=>({name:p.name,before:p.points[i],offset:p.points[i+1],after:p.points[i+2],turn:p.turns[i]}))
    return {pose,joint,reversal,alternatives}
  })
}

export function priorities(doc,report,rows){
  const layer=doc.scene.layers.find(l=>l.id===report.layer)
  const joint=layer.joints.find(j=>j.id===report.joint)
  const n=joint.path.length
  const at=i=>(i+n)%n
  const missing=new Map()
  for(const {pose,proposals} of report.inspect){
    const row=rows.find(r=>r.pose===pose)
    const valid=new Set(row.valid.map(pin=>pin.join(',')))
    const transform=frames(layer,pose-1).get(joint.id)
    const local=new Map(methods.filter(m=>valid.has(proposals[m].join(','))).map(m=>[m,transform.offset(proposals[m])]))
    missing.set(pose-1,{pose,local})
  }
  if(missing.size===n)throw Error('Expected an observed pin')
  const scores=[]
  for(let i=0;i<n;i++){
    if(!missing.has(i)||missing.has(at(i-1)))continue
    const arc=[]
    while(missing.has(at(i+arc.length)))arc.push(missing.get(at(i+arc.length)))
    scores.push(...arcScores(arc,report,joint.path[at(i-1)].slice(0,2),joint.path[at(i+arc.length)].slice(0,2)))
  }
  const spread=pose=>rows.find(r=>r.pose===pose).spread
  const order=key=>[...scores].sort((a,b)=>b[key]-a[key]||spread(b.pose)-spread(a.pose)||a.pose-b.pose).map(s=>s.pose)
  return {joint:order('joint'),turn:order('reversal'),scores}
}
