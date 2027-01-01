// CPU-only advisory model. Inference has no Studio store, proposal or history.
import {prepare,renderValidated} from '../../../experiments/living/render.mjs'
import {clockSteps} from '../clocks.mjs'
import {checkWork,validate} from '../painting.mjs'

// The fixed panel is the original experiment. The boundary sweep is an
// explicitly post-hoc diagnostic using the same fitted tree.
export function schedule(scene,sampling='fixed') {
  if(!['fixed','boundaries'].includes(sampling)) throw Error('Unknown sampling mode')
  const axes=scene.clocks.map(c=>c.id)
  const steps=sampling==='boundaries' ? clockSteps(scene) : null
  return axes.map(axis=>{
    const points=steps?.[axis]??Array.from({length:8},(_,i)=>[i,8])
    return points.map(turn=>Object.fromEntries(axes.map(id=>[id,id===axis?turn:[0,1]])))
  })
}

const fields=['keep','clock','path','color']

// Intervene on one clock while holding the other at zero. For each subject,
// removing its ink tells us exactly where it contributes to the composite.
// A same-colour or occluded pixel is intentionally not an observation.
export function observe(source,subjects,{sampling='fixed'}={}) {
  const scene=validate(source)
  const axes=scene.clocks.map(c=>c.id)
  if(axes.length!==2) throw Error('Expected two clocks')
  const ids=new Set()
  if(!Array.isArray(subjects) || !subjects.length || subjects.length>16) throw Error('Expected 1–16 subjects')
  for(const {id,driver,motion,tone} of subjects) {
    if(ids.has(id)||!scene.layers.some(l=>l.id===id&&l.kind==='pose')||!axes.includes(driver)||
      !['smooth','pulse'].includes(motion)||!['quiet','bright'].includes(tone)) throw Error('Invalid subject intent')
    ids.add(id)
  }
  const turns=schedule(scene,sampling)
  const count=turns.reduce((sum,row)=>sum+row.length,0)
  checkWork([scene],count*(1+subjects.length))
  prepare(scene)
  const frames=turns.map(row=>row.map(p=>renderValidated(scene,p)))
  return subjects.map(({id,driver,motion,tone})=>{
    const without=prepare({...scene,layers:scene.layers.filter(l=>l.id!==id)})
    let left=scene.width,top=scene.height,right=-1,bottom=-1
    let luma=0,total=0
    const traces=turns.map((row,axis)=>row.map((p,t)=>{
      const frame=frames[axis][t], other=renderValidated(without,p)
      const a=new Uint32Array(frame.buffer),b=new Uint32Array(other.buffer)
      let count=0,x=0,y=0
      for(let i=0;i<a.length;i++) if(a[i]!==b[i]) {
        const col=i%scene.width,line=Math.floor(i/scene.width)
        left=Math.min(left,col); top=Math.min(top,line)
        right=Math.max(right,col); bottom=Math.max(bottom,line)
        count++
        x+=col; y+=line
        luma+=0.2126*frame[4*i]+0.7152*frame[4*i+1]+0.0722*frame[4*i+2]
      }
      total+=count
      return {x:x/count,y:y/count,count}
    }))
    if(!total) return {id,region:null,unobserved:true}
    const moves=traces.map(row=>row.map((point,i)=>{
      const prev=row.at(i-1)
      return point.count&&prev.count ? Math.hypot(point.x-prev.x,point.y-prev.y) : 0
    }))
    const travel=moves.map(row=>row.reduce((sum,d)=>sum+d,0))
    const peak=Math.max(...moves.flat()), distance=Math.max(...travel)
    const expected=axes.indexOf(driver)
    const counts=traces.flat().map(p=>p.count)
    return {
      id,region:[left,top,right-left+1,bottom-top+1],
      pixels:{luma:Math.round(luma/total),area:Math.max(...counts),
        visibility:Math.min(...counts)/Math.max(...counts),peak,distance,
        concentration:distance ? peak/distance : 0},
      intent:{pulse:Number(motion==='pulse'),bright:Number(tone==='bright'),
        intendedTravel:travel[expected],otherTravel:travel[1-expected]}
    }
  })
}

function counts(rows) {
  const values=Object.fromEntries(fields.map(field=>[field,0]))
  for(const row of rows) {
    if(!fields.includes(row.field)) throw Error('Unknown action')
    values[row.field]++
  }
  return values
}

// Weighted Gini impurity. No scene IDs, layer IDs, coordinates, authoring
// parameters, proposal contents or target frames enter the split search.
function cost(rows) {
  return rows.length-Object.values(counts(rows)).reduce((sum,n)=>sum+n*n,0)/rows.length
}

function tree(rows,depth) {
  let best,score=cost(rows)
  if(depth<6 && score>0) for(const key of Object.keys(rows[0].x)) {
    const values=[...new Set(rows.map(r=>r.x[key]))].sort((a,b)=>a-b)
    for(let i=1;i<values.length;i++) {
      const threshold=(values[i-1]+values[i])/2
      const left=[],right=[]
      for(const row of rows) (row.x[key]<=threshold ? left : right).push(row)
      if(left.length<2||right.length<2) continue
      const split=cost(left)+cost(right)
      if(split<score) {
        best={key,threshold,left,right}
        score=split
      }
    }
  }
  if(!best) return {votes:counts(rows)}
  const {key,threshold,left,right}=best
  return {key,threshold,left:tree(left,depth+1),right:tree(right,depth+1)}
}

function features(row,withIntent) {
  const {luma,area,visibility,peak,distance,concentration}=row.pixels
  const x={luma,area,visibility,peak,distance,concentration}
  if(withIntent) {
    const {pulse,bright,intendedTravel,otherTravel}=row.intent
    Object.assign(x,{pulse,bright,intendedTravel,otherTravel})
  }
  if(!Object.values(x).every(Number.isFinite)) throw Error('Missing observation')
  return x
}

export function train(cases,{withIntent=true}={}) {
  const rows=[]
  for(const {observations,accepted} of cases) for(const row of observations) {
    if(row.unobserved) continue
    const operation=accepted.find(op=>op.id===row.id)
    rows.push({x:features(row,withIntent),field:operation ? operation.field : 'keep'})
  }
  if(!rows.length) throw Error('No observed training rows')
  return {withIntent,tree:tree(rows,0)}
}

function predict(model,row) {
  const x=features(row,model.withIntent)
  let node=model.tree
  const reasons=[]
  while(!node.votes) {
    const {key,threshold}=node
    const value=x[key]
    const left=value<=threshold
    reasons.push({key,value,test:left?'<=':'>',threshold})
    node=left ? node.left : node.right
  }
  const votes=node.votes
  const field=fields.reduce((best,name)=>votes[name]>votes[best]?name:best)
  const support=Object.values(votes).reduce((a,b)=>a+b,0)
  const score=votes[field]/support
  if(field==='keep'||score<=0.5) return null
  return {region:row.region,operation:{op:'set',id:row.id,field},score,support,reasons}
}

// These are field suggestions. The reviewer supplies the intended value.
// Abstain on ties, unseen contributors and leaves without a majority.
export function rank(model,observations,{limit=3}={}) {
  if(!Number.isInteger(limit)||limit<1||limit>3) throw Error('Expected 1–3 suggestions')
  return observations.filter(row=>!row.unobserved).map(row=>predict(model,row)).filter(Boolean)
    .sort((a,b)=>b.score-a.score || b.support-a.support).slice(0,limit)
}
