import {frames,project} from './model.mjs'

export const methods=['hold','interpolate','hermite','harmonic','linearGraph','compact','graph']
const version='phasepaint.pin-review/1'
const find=(items,id)=>items.find(item=>item.id===id)
const pins=entry=>Object.values(entry.proposals)
const key=(doc,report)=>find(doc.scene.layers,report.layer)
function distance(points){
  return Math.max(...points.flatMap(([x,y])=>points.map(([u,v])=>Math.hypot(x-u,y-v))))
}
export async function digest(value){
  const json=JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
  const bytes=new TextEncoder().encode(json)
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')
}
export async function bindPins(original,repaired,layer,joint,report){
  const body={...report,version,scene:original.scene.id,layer,joint,
    sourceHash:await digest(original),repairedHash:await digest(repaired)}
  return {...body,checksum:await digest(body)}
}

export async function readPins(doc,data){
  if(data?.version!==version)throw Error('Use review.json from the current predictor')
  const {checksum,...report}=data
  if(checksum!==await digest(report))throw Error('Damaged prediction report')
  const hash=await digest(doc)
  if(report.scene!==doc.scene.id||![report.sourceHash,report.repairedHash].includes(hash))
    throw Error('Open the matching original or repaired rig project')
  const layer=key(doc,report)
  const joint=layer?.joints&&find(layer.joints,report.joint)
  if(!joint||doc.links.some(link=>link.target===report.layer))throw Error('Unknown source joint')
  const n=joint.path.length,entries=report.inspect
  if(!methods.includes(report.method)||!Array.isArray(report.filled)||!Array.isArray(entries)||
      !entries.length||entries.length>n||entries.length!==report.filled.length||
      !report.filled.every((i,j,a)=>Number.isInteger(i)&&i>=0&&i<n&&(!j||i>a[j-1])))
    throw Error('Invalid repaired indices')
  const missing=new Set(report.filled)
  for(const entry of entries){
    if(!Number.isInteger(entry?.pose)||!missing.delete(entry.pose-1)||
       !entry.proposals||Object.keys(entry.proposals).length!==methods.length||
       !methods.every(name=>Object.hasOwn(entry.proposals,name))||
       !pins(entry).every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isSafeInteger))||
       !Number.isFinite(entry.spread)||Math.abs(entry.spread-distance(pins(entry)))>1e-8)
      throw Error('Invalid proposal at pose '+entry?.pose)
    if(hash===report.repairedHash){
      const pin=frames(layer,entry.pose-1).get(joint.id).pin
      if(String(entry.proposals[report.method])!==String(pin))throw Error('Prediction disagrees with repaired path')
    }
  }
  report.inspect=[...entries].sort((a,b)=>b.spread-a.spread||a.pose-b.pose)
  return report
}

// Every preview starts from a clean copy. Only the hidden offsets can change.
export function revisePins(doc,report,choices){
  const copy=structuredClone(doc),l=key(copy,report),joint=find(l.joints,report.joint)
  for(const [pose,method] of choices){
    const row=report.inspect.find(entry=>entry.pose===pose)
    if(!row||!methods.includes(method))throw Error('Unknown repair')
    const p=frames(l,pose-1).get(joint.id)
    const [x,y]=p.offset(row.proposals[method])
    joint.path[pose-1].splice(0,2,x,y)
  }
  return project(copy,true)
}
