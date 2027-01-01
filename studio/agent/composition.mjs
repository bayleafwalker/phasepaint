// Bind an existing painted footprint to an emitter and receiving surface.
// The source keeps the artist's original paint. Only ordinary Living layers
// reach the player, with colour and motion derived afresh on each revision.
import {isDeepStrictEqual as same} from 'node:util'
import {renderValidated,prepare} from '../../experiments/living/render.mjs'
import {ownerStacks} from '../../experiments/living/direction.mjs'
import {decodeCoverage} from '../../experiments/living/masks.mjs'
import * as painting from './painting.mjs'
import {instantiate} from './library.mjs'

const format='phasepaint.composition/1'
const bound=source=>source?.format===format
const documentFor=source=>bound(source)?source:{format,scene:source,lights:[],reflections:[]}
const layer=(scene,id)=>scene.layers.find(l=>l.id===id)
const byId=(items,id)=>items.find(item=>item.id===id)
const control=(doc,id)=>byId(doc.lights,id)??byId(doc.reflections,id)

function requireThat(ok,message) {
  if(!ok) throw Error(message)
}
function exact(value,fields) {
  const expected=fields.split(' ')
  requireThat(value&&typeof value==='object'&&!Array.isArray(value) &&
    Object.keys(value).length===expected.length&&expected.every(k=>Object.hasOwn(value,k)),'Unexpected material fields')
}
function unit(value,name) {
  requireThat(Number.isFinite(value)&&value>=0&&value<=1,name+' must be in [0,1]')
}

// Mix in linear light and quantize once on the way back to 8-bit sRGB.
function mix(a,b,t) {
  if(t===0) return a
  if(t===1) return b
  const linear=c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4
  const encoded=c=>c<=0.0031308?c*12.92:1.055*c**(1/2.4)-0.055
  const channel=(color,i)=>linear(parseInt(color.slice(i,i+2),16)/255)
  return '#'+[1,3,5].map(i=>Math.round(255*encoded(channel(a,i)*(1-t)+channel(b,i)*t))
    .toString(16).padStart(2,'0')).join('')
}

function onReceiver(footprint,receiver,budget) {
  const [x,y,w,h]=footprint.rect, [rx,ry,rw,rh]=receiver.rect
  const path=footprint.path??[[0,0]]
  const mask=receiver.kind==='mask'
  if(mask) {
    budget.work+=w*h*path.length+rw*rh
    requireThat(budget.work<=16_000_000,'Receiver coverage exceeds 16 million samples')
  }
  const surface=mask&&decodeCoverage(receiver.coverage,rw,rh)
  const paint=mask&&footprint.coverage&&decodeCoverage(footprint.coverage,w,h)
  for(const [dx,dy] of path) {
    const left=x+dx-rx,top=y+dy-ry
    requireThat(left>=0&&top>=0&&left+w<=rw&&top+h<=rh,'Reflection leaves receiver '+receiver.id)
    if(surface) for(let j=0;j<h;j++) for(let i=0;i<w;i++) {
      if(!paint||paint[j*w+i]) requireThat(surface[(top+j)*rw+left+i],'Reflection crosses a receiver hole')
    }
  }
}

function reflect(doc,binding,template,emitter,receiver,light) {
  const {anchor,attenuation,occludedBy,distortion,projection}=binding
  requireThat(['mirror','spill'].includes(projection),'Expected mirror or spill projection')
  const vertical=projection==='mirror'?-1:1
  unit(attenuation,'Attenuation')
  requireThat(Array.isArray(anchor)&&anchor.length===2&&anchor.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=4095),
    'Invalid source anchor')
  requireThat(Array.isArray(occludedBy)&&occludedBy.length<=64&&new Set(occludedBy).size===occludedBy.length,
    'Expected distinct foreground occluders')
  const order=id=>doc.scene.layers.findIndex(l=>l.id===id)
  requireThat(order(receiver.id)<order(template.id),'Receiver must be behind the reflection')
  for(const id of occludedBy) requireThat(order(id)>order(template.id),'Unknown or misplaced occluder '+id)
  const result=structuredClone(template)
  const [x,y]=emitter.rect
  result.rect[0]+=x-anchor[0]
  result.rect[1]+=vertical*(y-anchor[1])
  result.color=mix(receiver.color,emitter.color,attenuation*light.intensity)
  if(distortion!==null) {
    exact(distortion,'clock path')
    requireThat(typeof distortion.clock==='string' && Array.isArray(distortion.path) &&
      distortion.path.length>0&&distortion.path.length<=384 &&
      distortion.path.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isSafeInteger)),
      'Expected distortion clock and 1–384 integer offsets')
    if(emitter.path) requireThat(distortion.clock===emitter.clock&&distortion.path.length===emitter.path.length,
      'Moving light and distortion need the same clock and pose count')
  }
  if(emitter.path||distortion) {
    result.kind='pose'
    result.clock=emitter.clock??distortion.clock
    result.path=(emitter.path??distortion.path).map((_,i)=>{
      const [dx,dy]=emitter.path?.[i]??[0,0]
      const [u,v]=distortion?.path[i]??[0,0]
      return [dx+u,vertical*dy+v]
    })
  }
  return result
}

export function living(source) {
  if(!bound(source)) return painting.validate(source)
  exact(source,'format scene lights reflections')
  const {scene,lights,reflections}=source
  painting.validate(scene)
  requireThat(Array.isArray(lights)&&Array.isArray(reflections)&&lights.length+reflections.length<=scene.layers.length,
    'Expected bounded light and reflection lists')
  const changed=new Map(),disabled=new Set(),budget={work:0}
  for(const light of lights) {
    exact(light,'id intensity unlit')
    const original=layer(scene,light.id)
    requireThat(!changed.has(light.id)&&['plate','mask','pose'].includes(original?.kind),'Unknown or duplicate light '+light.id)
    requireThat(typeof light.unlit==='string'&&/^#[a-fA-F0-9]{6}$/.test(light.unlit),'Expected unlit #RRGGBB colour')
    unit(light.intensity,'Light intensity')
    changed.set(light.id,{...original,color:mix(light.unlit,original.color,light.intensity)})
  }
  for(const binding of reflections) {
    exact(binding,'id source receiver attenuation anchor occludedBy distortion projection')
    const template=layer(scene,binding.id),receiver=layer(scene,binding.receiver)
    const emitter=layer(scene,binding.source),light=byId(lights,binding.source)
    requireThat(!changed.has(binding.id)&&['plate','mask'].includes(template?.kind),
      'Expected an unbound static reflection footprint')
    requireThat(light,'Reflection needs a bound light')
    requireThat(['plate','mask'].includes(receiver?.kind)&&!control(source,binding.receiver),
      'Expected an independent static receiver')
    const result=reflect(source,binding,template,emitter,receiver,light)
    changed.set(binding.id,result)
    if(light.intensity===0||binding.attenuation===0) disabled.add(binding.id)
  }
  // Validate dormant motion too. An invalid pose must not hide behind an off switch.
  const sceneWithAll={...scene,layers:scene.layers.map(l=>changed.get(l.id)??l)}
  painting.validate(sceneWithAll)
  for(const binding of reflections) onReceiver(changed.get(binding.id),layer(scene,binding.receiver),budget)
  return disabled.size?{...sceneWithAll,layers:sceneWithAll.layers.filter(l=>!disabled.has(l.id))}:sceneWithAll
}

export function validate(source) {
  living(source)
  return source
}

// A binding can change even when no composited pixel changes (a lamp at
// full intensity, two equivalent light sources, a hidden reflection).
export function changedBindings(before,after) {
  const a=documentFor(before), b=documentFor(after)
  const ids=new Set([...a.lights,...a.reflections,...b.lights,...b.reflections].map(item=>item.id))
  return [...ids].filter(id=>!same(control(a,id),control(b,id)))
}

function links(doc) {
  const edges=[]
  const edge=(from,to,role,fromKind='layer',toKind='layer')=>edges.push({from,to,role,fromKind,toKind})
  for(const l of doc.scene.layers) if(l.clock) edge(l.clock,l.id,'pose','clock')
  for(const e of doc.scene.events) edge(e.clock,e.id,'event','clock','event')
  for(const r of doc.reflections) {
    edge(r.source,r.id,'source')
    edge(r.receiver,r.id,'receiver')
    for(const id of r.occludedBy) edge(id,r.id,'occluder')
    if(r.distortion) edge(r.distortion.clock,r.id,'distortion','clock')
  }
  return edges
}

function structure(doc,operation) {
  const {op,id}=operation
  const {scene,lights,reflections}=doc
  switch(op) {
    case 'useMaterial':
      for(const change of instantiate(operation)) structure(doc,change)
      break
    case 'addLayer': {
      const index=operation.before===undefined?scene.layers.length:scene.layers.findIndex(l=>l.id===operation.before)
      requireThat(index>=0,'Unknown insertion point')
      scene.layers.splice(index,0,structuredClone(operation.layer))
      break
    }
    case 'removeLayer': {
      const index=scene.layers.findIndex(l=>l.id===id)
      requireThat(index>=0,'Unknown layer '+id)
      scene.layers.splice(index,1)
      break
    }
    case 'bindLight':
      lights.push({id,intensity:operation.intensity,unlit:operation.unlit})
      break
    case 'bindReflection': {
      const emitter=layer(scene,operation.source)
      requireThat(emitter,'Unknown light source')
      reflections.push({id,source:operation.source,receiver:operation.receiver,
        anchor:emitter.rect.slice(0,2),attenuation:operation.attenuation,projection:operation.projection??'mirror',
        occludedBy:operation.occludedBy??[],distortion:operation.distortion??null})
      break
    }
    case 'unbind':
      requireThat(control(doc,id),'Unknown material binding')
      doc.lights=lights.filter(l=>l.id!==id)
      doc.reflections=reflections.filter(l=>l.id!==id)
      break
    default: throw Error('Expected a painting structure operation')
  }
}

function setProperties(doc,operations) {
  const ordinary=[]
  for(const change of operations) {
    requireThat(change.op==='set','Use mode structure to author material bindings or layers')
    const {id,field,value}=change
    const light=byId(doc.lights,id)
    const reflection=byId(doc.reflections,id)
    if(light&&['intensity','unlit'].includes(field)) light[field]=value
    else if(reflection&&['attenuation','distortion'].includes(field)) reflection[field]=value
    else {
      requireThat(!reflection||field!=='color','Reflection colour follows its light')
      ordinary.push(change)
    }
  }
  if(ordinary.length) doc.scene=painting.edit(doc.scene,ordinary)
}

export function edit(source,operations,protect=[],{mode='restricted'}={}) {
  requireThat(Array.isArray(operations)&&operations.length>0&&operations.length<=64,'Expected 1–64 operations')
  requireThat(Array.isArray(protect)&&protect.length<=64,'Expected up to 64 protections')
  const before=living(source), original=documentFor(source), doc=structuredClone(original)
  if(mode==='structure') for(const change of operations) structure(doc,change)
  else {
    requireThat(mode==='restricted','Unexpected painting edit mode')
    setProperties(doc,operations)
  }
  const result=doc.lights.length||doc.reflections.length?doc:doc.scene
  const after=living(result)
  const regions=[]
  for(const item of protect) {
    if(typeof item!=='string') { regions.push(item); continue }
    requireThat(layer(original.scene,item),'Unknown protected layer '+item)
    requireThat(same(layer(original.scene,item),layer(doc.scene,item))&&
      same(control(original,item),control(doc,item))&&same(layer(before,item),layer(after,item)),
      'Protected layer '+item)
  }
  painting.verifyRegions(before,after,regions)
  return result
}

// Explain an actual rendered pixel with two interventions at the same phases.
// This distinguishes an unrelated painted highlight from reflected light or a
// reflection hidden behind an opaque foreground object.
function lightTests(source,id,phases,samples) {
  const copy=structuredClone(source)
  const responsive=new Set([id,...source.reflections.filter(r=>r.source===id).map(r=>r.id)])
  // Only a zero intensity removes layers. Otherwise a binary footprint
  // covers exactly the same pixels at full intensity as in the original.
  let stacks=samples.map(({result})=>result.owners)
  function sample(intensity) {
    byId(copy.lights,id).intensity=intensity
    const scene=prepare(living(copy))
    painting.checkWork([scene],1)
    if(intensity===1&&byId(source.lights,id).intensity===0)
      stacks=ownerStacks(scene,phases,samples.map(({pixel})=>pixel))
    const pixels=renderValidated(scene,phases)
    return samples.map(({pixel:[x,y]})=>'#'+Buffer.from(pixels.buffer,pixels.byteOffset+4*(scene.width*y+x),4).toString('hex'))
  }
  const off=sample(0),on=sample(1)
  samples.forEach(({result},i)=>{
    const stack=stacks[i],index=stack.findIndex(item=>responsive.has(item.id))
    const changed=off[i]!==on[i]
    const reason=changed?'responds':index<0?'outside-footprint':index>0?'covered':'same-colour'
    const contributor=stack[index]?.id??null
    const coveredBy=index>0?stack.slice(0,index).map(item=>item.id):[]
    result.lightTest={source:id,changed,off:off[i],on:on[i],reason,contributor,coveredBy}
  })
}

export function inspect(source,options={}) {
  const scene=living(source)
  const report=painting.inspect(scene,options)
  const doc=documentFor(source)
  report.links=links(doc)
  const records=new Map(report.layers.map(o=>[o.id,o]))
  report.layers=doc.scene.layers.map(template=>{
    const current=records.get(template.id)
    const binding=control(doc,template.id)
    const affects=doc.reflections.filter(r=>r.source===template.id||r.receiver===template.id||
      r.occludedBy.includes(template.id)).map(r=>r.id)
    if(!binding) return {...current,affects}
    const light=Object.hasOwn(binding,'intensity')
    const editable=light?[...current.editable,'intensity','unlit']:
      ['rect',...(template.coverage?['coverage']:[]),'attenuation','distortion']
    const material={kind:light?'light':'reflection',...binding}
    return {...(current??{id:template.id,kind:template.kind}),rect:template.rect,renderedRect:current?.rect,
      editable,active:!!current,affects,material,...(light?{color:template.color,renderedColor:current.color}:{})}
  })
  if(options.target!==undefined) {
    report.target=byId(report.layers,options.target)
    requireThat(report.target,'Unknown target '+options.target)
  }
  const tests=new Map()
  for(const sample of report.samples??(report.owners?[report]:[])) {
    for(const owner of sample.owners) {
      const item=byId(report.layers,owner.id)
      if(item.material) {
        owner.material=item.material
        if(item.material.kind==='reflection') for(const source of owner.sources) {
          // Source coordinates refer to the authored footprint even after
          // the light itself has been repositioned.
          source.pixel=source.local.map((n,i)=>n+item.rect[i])
        }
      }
    }
    const selected=report.target??sample.owners[0]
    const id=selected?.material?.kind==='reflection'?selected.material.source:selected?.id
    if(options.traceLights!==false&&byId(doc.lights,id)) {
      if(!tests.has(id)) tests.set(id,[])
      tests.get(id).push({result:sample,pixel:sample.pixel??options.pixel})
    }
  }
  if(tests.size) {
    const dark=[...tests.keys()].filter(id=>byId(doc.lights,id).intensity===0)
    painting.checkWork([doc.scene],tests.size*2+dark.length)
  }
  for(const [id,samples] of tests) lightTests(source,id,report.phases,samples)
  return report
}
