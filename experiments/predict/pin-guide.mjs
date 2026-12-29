// Compare the actual composited consequences of asking for a pin. No target
// offsets from the original rig enter either prediction or this ranking.
import {readFileSync} from 'node:fs'
import {revisePins,methods} from '../living/rig/pin-review.mjs'
import {prepare,renderValidated} from '../living/render.mjs'

const graph=new Set(['linearGraph','compact','graph'])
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
    const rms=report.heldOutRMS?.[name]
    const weight=(graph.has(name)?1/3:1)/(1+(Number.isFinite(rms)?rms*rms:0))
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
    rows.push({pose:row.pose,score,spread:row.spread,distinct:valid.length,rejected,pair})
    if(score>best||(score===best&&score>0&&row.pose<images?.pose)){
      best=score
      if(preview)images={pose:row.pose,example}
    }
  }
  rows.sort((a,b)=>b.score-a.score||a.pose-b.pose)
  return {pose:best?rows[0].pose:null,reason:best?'visible disagreement':'no visible disagreement',
    samples,rows,...(images?{preview:images.example.map(p=>Buffer.from(p).toString('base64'))}:{})}
}

export function guidePage(doc,report,observed,guide){
  const {width,height,id}=doc.scene
  const data={width,height,id,layer:report.layer,joint:report.joint,observed,
    row:guide.rows[0],preview:guide.preview,remaining:report.filled.length-1}
  if(!guide.pose||!guide.preview)throw Error('No visible pin to review')
  return readFileSync(new URL('./pin-guide.html',import.meta.url),'utf8')
    .replace('/*PIN_DATA*/null',()=>JSON.stringify(data).replaceAll('<','\\u003c'))
}
