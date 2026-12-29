// Fresh 18-pose tracks. First conceal five keys. Only after choosing the pose
// reveal exactly one artist pin and re-fit the other four for each strategy.
import assert from 'node:assert/strict'
import {predict,trial,verify} from './choice-fixtures.mjs'
import {revisePins} from '../living/rig/pin-review.mjs'
import {project} from '../living/rig/model.mjs'
import {prepare,renderValidated} from '../living/render.mjs'
import {recommendPin} from './pin-guide.mjs'

const n=18,cohort=[],strategies=['none','middle','spread','uncovered','visible']
let seed=1234567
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
  cohort.push({id:k+140,root:Math.floor(k/4)%2===0,start,truth,observed,path})
}
const render=(doc,i)=>renderValidated(doc.scene,{wind:[i,n]})
function edited(doc,path){
  const next=structuredClone(doc)
  const joint=next.scene.layers[1].joints.at(-1)
  joint.path=joint.path.map((p,i)=>[...path[i],p[2]])
  prepare(next.scene)
  return next
}
const proposals=predict(cohort)
const observations=[]
for(const [k,t] of cohort.entries()){
  const {doc,report}=await trial(t,proposals[k],false)
  doc.scene.layers.push({id:'pier',kind:'pose',rect:[0,8,30,48],clock:'wind',path:t.path,color:'#12222f'})
  const baseline=revisePins(project(doc),report,report.inspect.map(row=>[row.pose,report.method]))
  const unobstructed=structuredClone(baseline)
  unobstructed.scene.layers.pop()
  const uncovered=recommendPin(unobstructed,report)
  const guide=recommendPin(baseline,report)
  const raw=[...report.inspect].sort((a,b)=>b.spread-a.spread||a.pose-b.pose)[0]
  const choices={none:null,middle:(t.start+2)%n,spread:raw.pose-1,uncovered:uncovered.pose?uncovered.pose-1:null,visible:guide.pose?guide.pose-1:null}
  const indices={}
  for(const name of strategies){
    const pin=choices[name]
    if(pin===null)continue
    indices[name]=observations.length
    observations.push({root:t.root,observed:t.observed.map((p,i)=>i===pin?t.truth[i]:p)})
  }
  Object.assign(t,{baseline,choices,indices})
}
const replies=predict(observations)
const results={}
let native=0
for(const name of strategies){
  const sum={asks:0,underPier:0,wrong:0,wrongVisible:0,pixels:0,missed:0,reversals:0,squared:0}
  for(const [k,t] of cohort.entries()){
    const ask=t.choices[name]
    if(ask!==null){
      sum.asks++
      if(t.path[ask][0])sum.underPier++
    }
    const prediction=ask===null?proposals[k]:replies[t.indices[name]]
    const path=prediction.candidates[prediction.recommended]
    if(ask!==null)assert.deepEqual(path[ask],t.truth[ask].map(x=>x||0))
    const fixed=edited(t.baseline,path),reference=edited(t.baseline,t.truth)
    if(name==='visible')native+=verify(fixed)
    for(const [i,p] of t.observed.entries())if(p)assert.deepEqual(path[i],p.map(x=>x||0))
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
      }
    }
  }
  results[name]={...sum,rms:Math.sqrt(sum.squared/(5*cohort.length))}
}
assert.ok(results.visible.asks>0)
assert.equal(results.visible.underPier,0)
assert.ok(results.uncovered.underPier>0)
assert.ok(results.visible.pixels<results.none.pixels)
if(process.env.PLAYER)assert.equal(native,n*48+48)
console.log(JSON.stringify({native,results},null,2))
