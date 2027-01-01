import {activeItems,bounds,move} from '../../experiments/materials/studio/document.mjs'
import {validateDrawing} from '../../experiments/materials/studio/reader.mjs'
import {queueSnapshot} from '../../experiments/materials/studio/present.mjs'
import {digest} from './store.mjs'

const format='phasepaint.drawing-material/1'
const record=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const unique=values=>[...new Set(values)]

function select(source,target,include=[]) {
  if(source.format!=='phasepaint.drawing/1') throw Error('A drawing material requires a Drawing desk source')
  validateDrawing(source)
  const ids=new Set([target,...include])
  if(!target||ids.size!==include.length+1||ids.size>32) throw Error('Select 1–32 unique drawing items')
  const local=source.cues.filter(c=>c.items.some(item=>ids.has(item.id)))
  if(local.length>1) throw Error('Select shared items and at most one source cue')
  const cue=(local[0]??source.cues[0]).id
  const items=activeItems(source,cue).filter(item=>ids.has(item.id))
  if(items.length!==ids.size) throw Error('Unknown drawing item')
  return {items,cue}
}

export function captureDrawing(source,target,include) {
  const {items}=select(source,target,include)
  const body={format,sourceDigest:digest(source),items}
  return {...body,checksum:digest(body)}
}

// Connections internal to the selected group follow its ID mapping. External
// endpoints are required inputs, never grounds for copying more objects.
function connections(items) {
  const members=items.map(o=>o.id)
  const routes=items.filter(o=>o.type==='link')
  const ports=unique(routes.flatMap(o=>[o.from,o.to]).filter(id=>!members.includes(id)))
  const signals=unique(items.filter(o=>o.binding).map(o=>o.binding.signal))
  return {members,ports,signals}
}

function extent(items) {
  const boxes=items.filter(o=>o.type!=='link').map(bounds)
  if(!boxes.length) return null
  const x=Math.min(...boxes.map(b=>b.x)), y=Math.min(...boxes.map(b=>b.y))
  return [x,y,Math.max(...boxes.map(b=>b.x+b.w))-x,Math.max(...boxes.map(b=>b.y+b.h))-y]
}

export function describeDrawing(source,target,include,view) {
  const {items,cue}=select(source,target,include)
  const {members,ports,signals}=connections(items)
  const options=queueSnapshot().signals
  const signalOptions=Object.fromEntries(signals.map(signal=>{
    const {type,unit}=options[signal]
    return [signal,{type,unit,choices:Object.keys(options).filter(k=>options[k].unit===unit&&options[k].type===type)}]
  }))
  const rect=extent(items)
  const capabilities=['drawing','interactive'],inputs=['ids']
  if(rect) inputs.push('at')
  if(ports.length) inputs.push('ports')
  if(signals.length) { inputs.push('signals'); capabilities.push('queue-signal') }
  if(items.some(o=>o.type==='link')) capabilities.push('directed-connection')
  const fields=unique(items.filter(o=>!o.locked).flatMap(o=>o.type==='link'?
    ['from','to','route','period','reverse','moving','tone']:o.type==='ink'?['points','width','tone']:
    ['text','size','tone','binding','position']))
  return {kind:'diagram',id:target,members,ports,signals,signalOptions,rect,capabilities,inputs,fields,editable:!!fields.length,
    dependencies:[...ports,...signals],cost:{objects:items.length,rgbaBytesPerFrame:960*540*4},
    sourceDigest:digest(source),preview:{...view,cue,mode:'frame'},inspect:{...view,cue,target,detail:'focus'},
    capture:{...view,target,...(include?.length&&{include}),format:'material'}}
}

function validateMaterial(material) {
  if(!record(material)||Object.keys(material).length!==4) throw Error('Expected a drawing material')
  const {checksum,...body}=material
  const {items,sourceDigest}=body
  if(body.format!==format||typeof sourceDigest!=='string'||!/^[a-f0-9]{64}$/.test(sourceDigest)||
     checksum!==digest(body)) throw Error('Drawing material format or checksum mismatch')
  if(!Array.isArray(items)||!items.length||items.length>32||!items.every(record))
    throw Error('Expected 1–32 drawing items')
  // Validate before rewriting even one ID or signal. Only the original
  // references that leave this selection get temporary endpoints. The
  // real endpoints are validated again in the destination cue.
  const inputs=connections(items)
  const used=new Set([...inputs.members,...inputs.ports])
  function temporary(prefix) {
    let n=0
    while(used.has(prefix+n)) n++
    return prefix+n
  }
  const stubs=inputs.ports.map(id=>({id,type:'box',x:0,y:0,w:36,h:24,text:'',size:12,tone:'pine',align:'start',lang:'en'}))
  validateDrawing({format:'phasepaint.drawing/1',id:temporary('drawing'),revision:1,title:'',
    items:[...items,...stubs],cues:[{id:temporary('cue'),title:'',caption:'',items:[]}]})
  return inputs
}

function mapping(name,inputs,table) {
  if(!record(table)||Object.keys(table).length!==inputs.length||
     inputs.some(key=>!Object.hasOwn(table,key)||typeof table[key]!=='string'||!table[key]))
    throw Error('Provide exactly these '+name+' assignments: '+inputs.join(', '))
}

export function placeDrawing({material,ids,ports={},signals={},at}) {
  const inputs=validateMaterial(material)
  mapping('id',inputs.members,ids)
  mapping('port',inputs.ports,ports)
  mapping('signal',inputs.signals,signals)
  const items=structuredClone(material.items)
  const rect=extent(items)
  if(rect) {
    if(!Array.isArray(at)||at.length!==2||!at.every(Number.isFinite)||at[0]<0||at[1]<0||
       at[0]+rect[2]>960||at[1]+rect[3]>540) throw Error('Place the drawing material within the page')
  } else if(at!==undefined) throw Error('A connector follows its endpoints and takes no position')
  const resolve=id=>Object.hasOwn(ids,id)?ids[id]:ports[id]
  for(const item of items) {
    item.id=ids[item.id]
    if(item.type==='link') {
      item.from=resolve(item.from)
      item.to=resolve(item.to)
    } else {
      move(item,at[0]-rect[0],at[1]-rect[1])
      // Retain type and unit. Drawing validation rejects a workers count
      // wired to a messages label or any unsupported signal.
      if(item.binding) item.binding.signal=signals[item.binding.signal]
    }
  }
  return items
}
