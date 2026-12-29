import {digest,readPins} from '../living/rig/pin-review.mjs'
import {frames} from '../living/rig/model.mjs'

// A continuation may supply exactly one new measurement. In particular,
// never treat the previous repair's whole predicted track as observations.
export async function continueRepair(doc,review,observed){
  const report=await readPins(doc,review)
  if(await digest(doc)!==report.repairedHash)throw Error('Use the repaired revision for continuation')
  const layer=doc.scene.layers.find(l=>l.id===report.layer)
  const joint=layer.joints.find(j=>j.id===report.joint)
  const missing=new Set(report.filled),n=joint.path.length
  if(!Array.isArray(observed)||observed.length!==n)throw Error('Observation count changed')
  const added=report.added??[]
  if(!Array.isArray(added)||new Set(added).size!==added.length||
    added.some(p=>!Number.isInteger(p)||p<1||p>n||missing.has(p-1)))throw Error('Invalid observation history')
  let pose=null
  for(const [i,p] of observed.entries()){
    if(missing.has(i)&&p===null)continue
    if(!Array.isArray(p)||p.length!==2||!p.every(Number.isSafeInteger))throw Error('Missing or invalid pin at pose '+(i+1))
    if(missing.has(i)){
      if(pose!==null)throw Error('Add just one observation per continuation')
      pose=i+1
    }else{
      const pin=frames(layer,i).get(joint.id).pin
      if(p[0]!==pin[0]||p[1]!==pin[1])throw Error('Previously observed pin changed at pose '+(i+1))
    }
  }
  if(pose===null)throw Error('No observation added')
  return {added:[...added,pose],previousReview:review.checksum}
}
