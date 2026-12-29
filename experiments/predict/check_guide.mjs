// Fresh 18-pose tracks. First conceal five keys. Only after choosing the pose
// reveal exactly one artist pin per step and re-fit every remaining gap.
import assert from 'node:assert/strict'
import {predict,trial,verify} from './choice-fixtures.mjs'
import {revisePins} from '../living/rig/pin-review.mjs'
import {project} from '../living/rig/model.mjs'
import {prepare,renderValidated} from '../living/render.mjs'
import {independentPose,recommendPin} from './pin-guide.mjs'

const fresh=process.argv.includes('--fresh')
const ranked=fresh||process.argv.includes('--ranked')
const rounds=ranked||process.argv.includes('--three')?3:1
const n=fresh?22:18,cohort=[],strategies=['middle','spread','uncovered','visible']
if(rounds>1)strategies.push('continued','static')
if(ranked)strategies.splice(0,strategies.length,'middle','spread','visible','joint','turn')
let seed=fresh?842095:1234567
const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
for(let k=0;k<48;k++){
  const start=k%3===0?n-2:Math.floor(n*rand())
  const phase=2*Math.PI*rand(),width=2+rand()*3
  const truth=Array.from({length:n},(_,i)=>{
    const a=phase+2*Math.PI*i/n
    const [x,y]=[
      [Math.cos(a),Math.sin(a)],
      [Math.sin(2*a),Math.sin(a+.6)],
      [Math.sin(a)>.2?1:-.5,Math.round(Math.cos(2*a))],
      [.7*Math.cos(a)+.3*Math.sin(3*a),Math.sin(2*a+.5)]
    ][k%4]
    return [Math.round(width*x),Math.round(2*y)]
  })
  const observed=truth.map((p,i)=>(i-start+n)%n<5?null:p)
  const block=Math.floor(rand()*4)
  // Two neighbouring keys pass behind a moving opaque foreground.
  const path=truth.map((_,i)=>[(i-start-block+n)%n<2?17:0,0])
  cohort.push({id:k+(fresh?188:140),root:Math.floor(k/4)%2===0,start,truth,observed,path})
}
const render=(doc,i)=>renderValidated(doc.scene,{wind:[i,n]})
function edited(doc,path){
  const next=structuredClone(doc)
  const joint=next.scene.layers[1].joints.at(-1)
  joint.path=joint.path.map((p,i)=>[...path[i],p[2]])
  prepare(next.scene)
  return next
}

function middle(observed){
  const gaps=[]
  for(let i=0;i<n;i++)if(!observed[i]&&observed[(i+n-1)%n]){
    let size=1
    while(!observed[(i+size)%n])size++
    gaps.push({size,start:i})
  }
  const {start,size}=gaps.sort((a,b)=>b.size-a.size)[0]
  return (start+Math.floor((size-1)/2))%n
}

function ask({observed,report,doc,strategy,firstOrder}){
  if(strategy==='middle')return middle(observed)
  if(strategy==='static')return firstOrder.find(i=>!observed[i])
  const raw=[...report.inspect].sort((a,b)=>b.spread-a.spread||a.pose-b.pose)[0]
  if(strategy==='spread')return raw.pose-1
  const scene=structuredClone(doc)
  if(strategy==='uncovered')scene.scene.layers.pop()
  const guide=recommendPin(scene,report)
  if(strategy==='joint'||strategy==='turn')return guide.priority[strategy][0]-1
  if(guide.pose)return guide.pose-1
  return strategy==='continued'?independentPose(observed,report.inspect).pose-1:null
}

let native=0
function measure(states){
  const sum={asks:0,underPier:0,wrong:0,wrongVisible:0,pixels:0,missed:0,reversals:0,squared:0,falseTurns:0}
  for(const [k,{doc,observed,asks,strategy}] of states.entries()){
    const before={...sum}
    const t=cohort[k],path=doc.scene.layers[1].joints.at(-1).path.map(p=>p.slice(0,2))
    sum.asks+=asks.length
    sum.underPier+=asks.filter(i=>t.path[i][0]).length
    const fixed=edited(doc,path),reference=edited(doc,t.truth)
    if(['visible','continued','joint','turn'].includes(strategy))native+=verify(fixed)
    for(const [i,p] of observed.entries())if(p)assert.ok(path[i].every((v,k)=>v===p[k]))
    for(let i=0;i<n;i++){
      if(t.observed[i])continue
      const a=render(fixed,i),b=render(reference,i)
      let count=0
      for(let j=0;j<a.length;j+=4)if(a[j]!==b[j]||a[j+1]!==b[j+1]||a[j+2]!==b[j+2]||a[j+3]!==b[j+3])count++
      sum.pixels+=count
      if(count)sum.wrongVisible++
      const error=(path[i][0]-t.truth[i][0])**2+(path[i][1]-t.truth[i][1])**2
      if(error)sum.wrong++
      sum.squared+=error
      for(let axis=0;axis<2;axis++){
        // A strict one-key turn, not a held plateau. Count the two axes separately.
        const turn=points=>{
          const x=points[i][axis],left=x-points[(i+n-1)%n][axis],right=points[(i+1)%n][axis]-x
          return left*right<0?Math.sign(left):0
        }
        if(turn(t.truth)){
          sum.reversals++
          if(turn(t.truth)!==turn(path))sum.missed++
        }
        if(turn(path)&&turn(path)!==turn(t.truth))sum.falseTurns++
      }
    }
    const delta=Object.fromEntries(['wrong','squared','pixels','missed','falseTurns'].map(key=>[key,sum[key]-before[key]]))
    states[k].metrics={...delta,poses:asks.map(i=>i+1)}
  }
  return {...sum,rms:Math.sqrt(sum.squared/(5*cohort.length))}
}

async function repaired(t,observed,reply){
  const {doc,report}=await trial({...t,observed},reply,false)
  doc.scene.layers.push({id:'pier',kind:'pose',rect:[0,8,30,48],clock:'wind',path:t.path,color:'#12222f'})
  return {doc:revisePins(project(doc),report,report.inspect.map(row=>[row.pose,report.method])),report}
}

const proposals=predict(cohort)
const initial=await Promise.all(cohort.map(async(t,i)=>{
  const {doc,report}=await repaired(t,t.observed,proposals[i])
  return {observed:t.observed,asks:[],doc,report,firstOrder:recommendPin(doc,report).rows.map(r=>r.pose-1)}
}))
const results={none:measure(initial)}
const groups=Object.fromEntries(strategies.map(strategy=>[strategy,initial.map(state=>({...state,strategy,asks:[]}))]))
for(let step=1;step<=rounds;step++){
  const jobs=new Map(),requests=[]
  for(const states of Object.values(groups)){
    for(const [k,state] of states.entries()){
      const choice=ask(state)
      if(choice===null)continue
      assert.equal(state.observed[choice],null)
      const t=cohort[k]
      // Only after choosing can a strategy read one hidden coordinate.
      const observed=state.observed.slice()
      observed[choice]=t.truth[choice]
      const key=k+'-'+observed.map(p=>p?'1':'0').join('')
      if(!jobs.has(key))jobs.set(key,{k,observed,root:t.root})
      requests.push({state,choice,key,observed})
    }
  }
  const batch=[...jobs.values()]
  const replies=predict(batch)
  for(const [j,job] of batch.entries())job.result=await repaired(cohort[job.k],job.observed,replies[j])
  for(const {state,choice,key,observed} of requests){
    Object.assign(state,jobs.get(key).result,{observed})
    state.asks.push(choice)
  }
  for(const [strategy,states] of Object.entries(groups)){
    const row=measure(states)
    if(!['visible','uncovered'].includes(strategy))assert.equal(row.asks,step*cohort.length)
    results[strategy+(step===1?'':step)]=row
  }
}
assert.ok(results.visible.asks>0)
assert.equal(results.visible.underPier,0)
if(!ranked)assert.ok(results.uncovered.underPier>0)
assert.ok(results.visible.pixels<results.none.pixels)
if(process.env.PLAYER)assert.equal(native,(n+1)*cohort.length*rounds*(ranked?3:rounds===1?1:2))
const contrasts=[]
if(ranked)for(const [strategy,field] of [['joint','squared'],['turn','missed'],['turn','falseTurns']]){
  const pairs=groups[strategy].map(({metrics},i)=>{
    const spread=groups.spread[i].metrics
    return {rig:cohort[i].id,delta:metrics[field]-spread[field],spread,selected:metrics}
  }).sort((a,b)=>a.delta-b.delta)
  contrasts.push({strategy,field,better:pairs.filter(p=>p.delta<0).length,
    worse:pairs.filter(p=>p.delta>0).length,best:pairs[0],worst:pairs.at(-1)})
}
console.log(JSON.stringify({native,results,...(ranked?{contrasts}:{})},null,2))
