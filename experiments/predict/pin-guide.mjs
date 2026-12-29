// Compare the actual composited consequences of asking for a pin. No target
// offsets from the original rig enter either prediction or this ranking.
import {readFileSync} from 'node:fs'
import {revisePins,methods} from '../living/rig/pin-review.mjs'
import {prepare,renderValidated} from '../living/render.mjs'

import {weight as methodWeight,priorities} from './pin-priority.mjs'
const limit=128_000_000

function difference(a,b) {
  let count=0
  for(let i=0;i<a.length;i+=4)
    if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]||a[i+3]!==b[i+3])count++
  return count
}

function alternatives(report,row){
  const distinct=new Map()
  for(const name of methods){
    const pin=row.proposals[name],key=pin.join(',')
    const weight=methodWeight(report,name)
    if(!distinct.has(key))distinct.set(key,{name,pin,weight:0})
    const point=distinct.get(key)
    point.weight+=weight
    if(name===report.method)point.name=name
  }
  return [...distinct.values()]
}

export function recommendPin(doc,report,{preview=false}={}){
  const {scene}=doc
  const layer=scene.layers.find(l=>l.id===report.layer)
  const n=layer.joints[0].path.length
  // Probe other clocks together at four quarter turns. Never imply coverage
  // over their Cartesian product or a time-dependent visibility guarantee.
  const samples=scene.clocks.length===1?1:4
  const work=report.inspect.reduce((sum,row)=>sum+alternatives(report,row).length,0)
    *scene.width*scene.height*scene.layers.length*samples
  if(work>limit)return {pose:null,reason:'render budget',work,limit,rows:[]}
  const rows=[]
  let best=0,images
  for(const row of report.inspect){
    const rejected=[],valid=[]
    for(const point of alternatives(report,row)){
      try{
        const candidate=point.name===report.method?doc:revisePins(doc,report,[[row.pose,point.name]])
        valid.push({...point,scene:prepare(candidate.scene)})
      }catch(error){
        if(point.name===report.method)throw error
        rejected.push({name:point.name,reason:error.message})
      }
    }
    const total=valid.reduce((sum,p)=>sum+p.weight,0)
    let score=0,peak=0,pair=null,example
    if(valid.length>1)for(let q=0;q<samples;q++){
      const phases=Object.fromEntries(scene.clocks.map(({id})=>
        [id,id===layer.clock?[row.pose-1,n]:[q,samples]]))
      const pixels=valid.map(p=>renderValidated(p.scene,phases))
      for(let i=0;i<valid.length;i++)for(let j=i+1;j<valid.length;j++){
        const count=difference(pixels[i],pixels[j])
        const contribution=2*valid[i].weight*valid[j].weight*count/(total*total)
        score+=contribution/samples
        if(contribution>peak){
          peak=contribution
          const describe=({name,pin})=>({name,pin})
          pair={a:describe(valid[i]),b:describe(valid[j]),phases,changed:count}
          if(preview)example=[pixels[i],pixels[j]]
        }
      }
    }
    rows.push({pose:row.pose,score,spread:row.spread,distinct:valid.length,valid:valid.map(p=>p.pin),rejected,pair})
    if(score>best||(score===best&&score>0&&row.pose<images?.pose)){
      best=score
      if(preview)images={pose:row.pose,example}
    }
  }
  rows.sort((a,b)=>b.score-a.score||a.pose-b.pose)
  return {pose:best?rows[0].pose:null,reason:best?'visible disagreement':'no visible disagreement',
    samples,rows,priority:priorities(doc,report,rows),...(images?{preview:images.example.map(p=>Buffer.from(p).toString('base64'))}:{})}
}

// Only for an independently observable joint. A hidden disagreement may
// still be important to the movement even when the current paint hides it.
export function independentPose(observed,rows){
  const first=[...rows].sort((a,b)=>b.spread-a.spread||a.pose-b.pose)[0]
  if(first?.spread>0)return {pose:first.pose,label:'Largest pin spread'}
  const n=observed.length
  let longest=0,pose=null
  for(let i=0;i<n;i++)if(!observed[i]&&observed[(i+n-1)%n]){
    let count=1
    while(!observed[(i+count)%n])count++
    if(count>longest){
      longest=count
      pose=1+(i+Math.floor((count-1)/2))%n
    }
  }
  return {pose,label:'Middle of longest gap'}
}

export function guidePage(doc,report,observed,guide){
  const {width,height,id}=doc.scene
  const layer=doc.scene.layers.find(l=>l.id===report.layer)
  const clock=layer.clock
  let budget=8*1024*1024
  // Bound supplementary raw frames separately from the top comparison.
  const cards=guide.rows.map((row,index)=>{
    const ranking=guide.priority.scores.find(r=>r.pose===row.pose)
    const card={pose:row.pose,pair:row.pair,spread:row.spread,ranking}
    if(index===0&&guide.preview)return {...card,frames:guide.preview}
    const bytes=width*height*4*(row.pair?2:1)
    if(bytes>budget)return card
    budget-=bytes
    const phases=row.pair?.phases??Object.fromEntries(doc.scene.clocks.map(({id})=>
      [id,id===clock?[row.pose-1,observed.length]:[0,1]]))
    const names=row.pair?[row.pair.a.name,row.pair.b.name]:[report.method]
    card.frames=names.map(name=>{
      const candidate=name===report.method?doc:revisePins(doc,report,[[row.pose,name]])
      return Buffer.from(renderValidated(prepare(candidate.scene),phases)).toString('base64')
    })
    // If the final image masks the distinction, reveal the source layer
    // separately. Do not count this image in the visible disagreement.
    if(!row.pair&&row.distinct>1&&budget>=width*height*8){
      const proposals=report.inspect.find(entry=>entry.pose===row.pose).proposals
      const names=methods.filter(m=>row.valid.some(p=>String(p)===String(proposals[m])))
      const distance=(a,b)=>Math.hypot(...proposals[a].map((x,i)=>x-proposals[b][i]))
      const [a,b]=names.flatMap(a=>names.map(b=>[a,b])).sort((x,y)=>distance(...y)-distance(...x))[0]
      const describe=name=>({name,pin:proposals[name]})
      card.isolated={a:describe(a),b:describe(b),frames:[a,b].map(name=>{
        const candidate=revisePins(doc,report,[[row.pose,name]])
        return Buffer.from(renderValidated(prepare(candidate.scene),phases,layer.id)).toString('base64')
      })}
      budget-=width*height*8
    }
    return card
  })
  if(!cards.length)throw Error('No pin to inspect')
  const data={width,height,id,layer:report.layer,joint:report.joint,observed,
    jointOrder:guide.priority.joint,turnOrder:guide.priority.turn,
    recommended:guide.pose,independent:independentPose(observed,cards),cards,added:report.added??[],remaining:report.filled.length-1}
  return readFileSync(new URL('./pin-guide.html',import.meta.url),'utf8')
    .replace('/*PIN_DATA*/null',()=>JSON.stringify(data).replaceAll('<','\\u003c'))
}
