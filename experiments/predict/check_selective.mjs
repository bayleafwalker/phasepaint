// The eight 16-pose rigs are the only donors. No test correction is exported.
import assert from 'node:assert/strict'
import {learn} from '../living/rig/choices.mjs'
import {revisePins} from '../living/rig/pin-review.mjs'
import {compareGaps,matchedGaps,stage} from './selective.mjs'
import {predict,trials,trial,verify} from './choice-fixtures.mjs'

const families=['orbit','pendulum','latch','drift']
const tests=[]
const followup=process.argv.includes('--matched')
let seed=followup?20261230:20261229
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32)
for(const [f,family] of families.entries()){
  for(let k=0;k<16;k++){
    const id=(followup?72:8)+16*f+k,root=k%2===0,n=followup?20:24
    const a=2+random()*3,b=1+random()*2,phase=random()*2*Math.PI
    const truth=Array.from({length:n},(_,i)=>{
      const t=2*Math.PI*i/n+phase
      const x=Math.sin(t),y=Math.cos(t)
      const [u,v]=[
        [x,y],
        [Math.sin(2*t),Math.cos(2*t)**2],
        [x<-.4?-1:x>.6?1:0,y>0?1:0],
        [.5*x+.3*Math.cos(3*t)+.2*Math.sin(5*t),.6*y+.4*Math.sin(4*t)]
      ][f]
      return [Math.round(a*u),Math.round(b*v)]
    })
    for(const width of [1,2,4]){
      const start=width===4&&k%4<2?n-2:Math.floor(n*random())
      const observed=truth.map((p,i)=>(i-start+n)%n<width?null:p)
      tests.push({id,family,root,truth,observed,width,start})
    }
  }
}

const proposals=predict([...trials,...tests],followup)
const donors=await Promise.all(trials.map((t,i)=>trial(t,proposals[i],true)))
const scores=[]
let native=0
for(const [index,t] of tests.entries()){
  const {doc,report,error,file}=await trial(t,proposals[trials.length+index],false)
  assert.equal(file,null)
  const files=donors.filter((_,k)=>trials[k].root===t.root&&
    trials[k].observed.filter(p=>!p).length===t.width).map(x=>x.file).filter(Boolean)
  const rank=await learn(doc,report,files)
  const baseline=revisePins(doc,report,report.inspect.map(r=>[r.pose,report.method]))
  const evaluate=options=>compareGaps(baseline,report,rank,options)
  const gaps=evaluate()
  assert.equal(gaps.length,1)
  // Replacing every hidden offset by a placeholder must leave the
  // recommendation unchanged. Turns remain public authored inputs.
  assert.deepEqual(compareGaps(doc,report,rank),gaps)
  const gap=gaps[0],motion=evaluate({disagreement:false})[0],consensus=evaluate({motion:false})[0]
  const reply=proposals[trials.length+index]
  const matched=followup?matchedGaps(t.observed,reply.candidates,reply.windows,gaps,report.method)[0]:null
  assert.equal(gap.poses.length,t.width)
  for(const [k,pose] of gap.poses.entries()){
    const row=report.inspect.find(r=>r.pose===pose)
    const cost=m=>error(row,m)
    scores.push({id:t.id,family:t.family,root:t.root,width:t.width,
      seam:t.start+t.width>t.truth.length,reason:(matched??gap).reason,
      ...(matched?{matched:cost(matched.selected[k])}:{}),
      baseline:cost(report.method),unrestricted:cost(gap.imported[k]),
      motion:cost(motion.selected[k]),consensus:cost(consensus.selected[k]),selective:cost(gap.selected[k])})
  }
  const revised=stage(baseline,report,matched?[matched]:gaps)
  for(const [k,p] of t.observed.entries())if(p)
    assert.deepEqual(revised.scene.layers[1].joints.at(-1).path[k].slice(0,2),p)
  native+=verify(revised)
}
const fields=['baseline','unrestricted','motion','consensus','selective',...(followup?['matched']:[])]
function summary(rows){
  const result={pins:rows.length}
  for(const field of fields){
    const sum=rows.reduce((s,r)=>s+r[field],0)
    const better=rows.filter(r=>r[field]<r.baseline).length
    const worse=rows.filter(r=>r[field]>r.baseline).length
    result[field]={rms:+Math.sqrt(sum/rows.length).toFixed(4),sum,better,worse}
  }
  return result
}
assert.equal(scores.length,448)
assert.equal(new Set(scores.map(r=>r.id)).size,64)
if(process.env.PLAYER)assert.equal(native,followup?4032:4800)
const group=(key,values)=>Object.fromEntries(values.map(v=>[v,summary(scores.filter(r=>r[key]===v))]))
const data={native,overall:summary(scores),families:group('family',families),
  roles:group('root',[true,false]),wrap:group('seam',[true,false]),width:group('width',[1,2,4])}
const byRig=Object.values(group('id',[...new Set(scores.map(r=>r.id))]))
data.rigs={better:byRig.filter(r=>(r.matched??r.selective).sum<r.baseline.sum).length,
  worse:byRig.filter(r=>(r.matched??r.selective).sum>r.baseline.sum).length}
data.reasons=Object.fromEntries([...new Set(scores.map(r=>r.reason))].map(k=>[k,scores.filter(r=>r.reason===k).length]))
console.log(JSON.stringify(data))
