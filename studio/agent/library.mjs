import {digest} from './store.mjs'
import {describeDrawing} from './drawing-material.mjs'

// A portable material carries one authored footprint and its own control.
// Surrounding objects are inputs in the receiving work, never extra copies
// of the original project or references to a live provider.
const format='phasepaint.material/1'
const referenceFormat='phasepaint.material-reference/1'

// Pin the selection too. A saved name can be reused for a different set of
// items from the very same revision, with the very same source digest.
export function withReference(card) {
  const {key,sourceDigest,capture}=card
  if(!capture) return card
  return {...card,reference:{format:referenceFormat,key,digest:digest({key,sourceDigest,capture})}}
}

export const isReference=value=>value?.format===referenceFormat
export const isSavedReference=value=>isReference(value)&&typeof value.key==='string'&&value.key.startsWith('saved/')

function requireThat(ok,message) {
  if(!ok) throw Error(message)
}

function fields(value,names) {
  const keys=names.split(' ')
  requireThat(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)),'Unexpected material fields')
}

export function capture(source,target) {
  requireThat(target,'Material export requires an explicit target')
  const layer=(source.scene??source).layers.find(l=>l.id===target)
  requireThat(layer,'Unknown material target '+target)
  requireThat(['plate','mask','pose','ripple'].includes(layer.kind),'Unsupported material layer '+layer.kind)
  const light=source.lights?.find(item=>item.id===target)
  const reflection=source.reflections?.find(item=>item.id===target)
  const control=light?{intensity:light.intensity,unlit:light.unlit}:reflection?
    {projection:reflection.projection,attenuation:reflection.attenuation,path:reflection.distortion?.path??null}:null
  const body={format,sourceDigest:digest(source),layer,control}
  return {...body,checksum:digest(body)}
}

export function instantiate(operation) {
  const {id,material,at,before,clock,source,receiver,occludedBy}=operation
  fields(material,'format sourceDigest layer control checksum')
  const {checksum,...body}=material
  requireThat(body.format===format&&typeof body.sourceDigest==='string'&&/^[a-f0-9]{64}$/.test(body.sourceDigest)&&
    checksum===digest(body),'Material format or checksum mismatch')
  const {layer,control}=body
  requireThat(layer&&['plate','mask','pose','ripple'].includes(layer.kind)&&
    Array.isArray(layer.rect)&&layer.rect.length===4,'Unsupported material shape')
  requireThat(Array.isArray(at)&&at.length===2&&at.every(Number.isSafeInteger),'Expected a material position [x,y]')
  const template={...layer,id,rect:[...at,layer.rect[2],layer.rect[3]]}
  const actions=[{op:'addLayer',layer:template,before}]
  const dynamic=['pose','ripple'].includes(layer.kind)
  const projected=control!==null&&Object.hasOwn(control,'projection')
  const driven=dynamic||!!(projected&&control.path!==null)
  requireThat(driven?!!clock:clock===undefined,'Supply a destination clock only for a moving material')
  if(dynamic) template.clock=clock
  if(projected) {
    fields(control,'projection attenuation path')
    requireThat(!dynamic&&source&&receiver&&Array.isArray(occludedBy),
      'A reflection needs a destination source, receiver and occludedBy list')
    const {projection,attenuation,path}=control
    actions.push({op:'bindReflection',id,source,receiver,occludedBy,projection,attenuation,
      distortion:path===null?null:{clock,path}})
  } else {
    requireThat([source,receiver,occludedBy].every(v=>v===undefined),'Unexpected reflection inputs')
    if(control!==null) {
      fields(control,'intensity unlit')
      actions.push({op:'bindLight',id,...control})
    }
  }
  // The receiving composition checks geometry, order, pose counts, surface
  // coverage and protections once the private structural batch is complete.
  return actions
}

export function describe(source,target,view) {
  const {layer,control,sourceDigest}=capture(source,target)
  const scene=source.scene??source
  const reflection=source.reflections?.find(r=>r.id===target)
  const dependencies=reflection?[reflection.source,reflection.receiver,...reflection.occludedBy,
    ...(reflection.distortion?[reflection.distortion.clock]:[])]:layer.clock?[layer.clock]:[]
  const inputs=['id','at']
  if(layer.clock||reflection?.distortion) inputs.push('clock')
  if(reflection) inputs.push('source','receiver','occludedBy')
  const fields=reflection?['rect','attenuation','distortion']:['rect','color',...(layer.clock?['clock']:[]),
    ...(control?['intensity','unlit']:[]),...(layer.path?['path']:[]),...(layer.kind==='ripple'?['seed','poses']:[])]
  if(layer.coverage||layer.kind==='pose') fields.push('coverage')
  const capabilities=['living-v2','independent-clock',...(control?['linked-light']:[])]
  // Living uses one solid colour per layer. A full-size plate guarantees
  // opacity, and this conservative bound fits the existing indexed reader.
  if(scene.width*scene.height*scene.layers.length<=16_777_216&&scene.layers.some(l=>
    l.kind==='plate'&&l.rect[2]===scene.width&&l.rect[3]===scene.height)) capabilities.push('indexed')
  return {id:target,kind:'painting',editable:true,fields,dependencies,capabilities,inputs,rect:layer.rect,
    cost:{rgbaBytesPerFrame:scene.width*scene.height*4},sourceDigest,
    preview:{...view,mode:'frame'},inspect:{...view,target},capture:{...view,target,format:'material'}}
}

export function remember(db,row,{name,target,include,description,action}) {
  requireThat(name,'Provide a local material name')
  const {project,revision}=row
  const key='saved/'+project+'/'+name
  if(action==='forget') {
    requireThat(db.forgetMaterial(project,name),'Unknown saved material')
    return {forgotten:key}
  }
  requireThat(description?.trim()&&description.length<=240,'Describe the material in 1–240 characters')
  requireThat(!include||row.kind==='diagram','Include is for drawing materials')
  const view={project,revision}
  const details=row.kind==='diagram'?describeDrawing(row.source,target,include,view):describe(row.source,target,view)
  const entry={key,description,...details}
  requireThat(db.saveMaterial(project,name,entry),'Material name already saved')
  return {saved:withReference(entry)}
}
