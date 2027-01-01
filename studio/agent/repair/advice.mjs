import model from './tree.json' with {type:'json'}
import {digest} from '../store.mjs'
import {observe,rank} from './ranker.mjs'

// Keep the checked-in study tree separate from the author's data. A held
// pose derived from another material is not a directly editable path.
export function advise(source,scene,directions) {
  const original=source.scene??source
  for(const {id} of directions) {
    if(!original.layers.some(l=>l.id===id&&l.kind==='pose'))
      throw Error('Direction requires an authored pose layer: '+id)
  }
  const sampling='boundaries'
  const observations=observe(scene,directions,{sampling})
  const suggestions=rank(model,observations)
  for(const {operation} of suggestions) {
    const dark=source.lights?.find(light=>light.id===operation.id&&light.intensity===0)
    if(dark&&operation.field==='color') operation.field='unlit'
  }
  return {
    experimental:true,sampling,modelDigest:digest(model),
    unobserved:observations.filter(o=>o.unobserved).map(o=>o.id),
    suggestions,
    warning:'Review these fields before choosing values. Occlusion and intended accents can cause false alarms.'
  }
}
