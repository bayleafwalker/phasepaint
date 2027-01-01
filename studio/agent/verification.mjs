// Authored expectations are data. The same observations are evaluated at
// staging, on demand, before acceptance and while replaying a transfer.
import {inspect as inspectPainting} from './composition.mjs'
import {inspect as inspectDiagram} from './diagram.mjs'
import {activeEvents} from '../../experiments/living/drivers.mjs'
import {checkTurns} from './grid-renderer.mjs'
import {checkWork,MAX_GRID_WORK} from './painting.mjs'

const missing=()=>({ok:false,actual:{found:false}})
const observation=(actual,ok)=>({actual,ok})

function readDiagram(source,expect) {
  const {kind,target,field,value,state,cue,ms,snapshot}=expect
  if(!['object','signal'].includes(kind)) throw Error('Expected diagram checks')
  if((kind==='signal'||state!==undefined)&&source.format!=='phasepaint.timing/1')
    throw Error('Signal checks and state require a timing diagram')
  const result=inspectDiagram(source,{state,cue,ms,snapshot})
  const obj=kind==='signal'?result.signals:result.objects.find(item=>item.id===target)
  if(!obj) return missing()
  if(field==='visible') {
    const visible=result.cues.find(c=>c.id===result.cue).visible.includes(target)
    return observation({value:visible},value===visible)
  }
  if(!Object.hasOwn(obj,field)) return missing()
  return observation({value:obj[field]},obj[field]===value)
}

function driver(source,scene,target) {
  const layer=scene.layers.find(l=>l.id===target)
  if(!layer) return undefined
  // Check authored relationships, including those switched off at playback.
  const link=source.reflections?.find(r=>r.id===target)
  const emitter=link&&scene.layers.find(l=>l.id===link.source)
  return link?.distortion?.clock??emitter?.clock??layer.clock??null
}

function paintingChecks(source,checks,budget) {
  const scene=source.scene??source
  const groups=new Map()
  for(const entry of checks) {
    const {expect}=entry
    const {kind,target,phases}=expect
    if(kind==='driver') {
      const clock=driver(source,scene,target)
      Object.assign(entry,clock===undefined?missing():observation({clock},clock===expect.clock))
      continue
    }
    if(!['event','owner','light'].includes(kind)) throw Error('Expected painting checks')
    checkTurns(scene,phases)
    if(kind==='event') {
      const active=activeEvents(scene,phases).includes(expect.id)
      Object.assign(entry,scene.events.some(e=>e.id===expect.id)?observation({active},active===expect.active):missing())
      continue
    }
    const [x,y]=expect.pixel
    if(x<0||x>=scene.width||y<0||y>=scene.height) throw Error('Pixel outside painting')
    const key=JSON.stringify([target,scene.clocks.map(c=>phases[c.id])])
    if(!groups.has(key)) groups.set(key,{phases,target,selected:[]})
    groups.get(key).selected.push(entry)
  }
  // Two passes for the composite and owners, plus off/on and a possible
  // full-power stack for a dormant light. Reuse batched visits to one scene.
  const passes=[...groups.values()].reduce((n,g)=>n+(g.target===undefined?2:5),0)
  const work=passes?checkWork([scene],passes):0
  budget.work+=work
  if(budget.work>MAX_GRID_WORK) throw Error('Checks exceed the combined layer pixel budget')
  for(const {phases,target,selected} of groups.values()) {
    const pixels=selected.map(e=>e.expect.pixel)
    if(target!==undefined&&!scene.layers.some(l=>l.id===target)) {
      for(const entry of selected) Object.assign(entry,missing())
      continue
    }
    const {samples}=inspectPainting(source,{target,phases,pixels,traceLights:target!==undefined})
    for(const [i,{owners,visible,lightTest}] of samples.entries()) {
      const item=selected[i],e=item.expect
      if(e.kind==='owner') {
        const stack=owners.map(o=>o.id)
        Object.assign(item,observation({visible,stack},
          visible===e.visible&&(e.includes??[]).every(id=>stack.includes(id))))
      } else {
        const matches=lightTest&&['reason','source','contributor'].every(k=>
          !Object.hasOwn(e,k)||e[k]===lightTest[k])
        Object.assign(item,lightTest?observation(lightTest,matches):missing())
      }
    }
  }
  return work
}

export function verify(kind,source,expectations,budget={work:0}) {
  if(!expectations.length||expectations.length>16) throw Error('Expected 1–16 combined checks')
  const checks=expectations.map(expect=>({expect}))
  let layerPixels=0
  if(kind==='painting') layerPixels=paintingChecks(source,checks,budget)
  else for(const entry of checks) Object.assign(entry,readDiagram(source,entry.expect))
  return {ok:checks.every(entry=>entry.ok),checks,layerPixels}
}

// Keep project names and handles out of stored evidence. A transferred
// proposal acquires fresh links to the receiving workspace on every read.
export function checkViews({project,revision,proposal},source,{checks}) {
  const {width,height}=source.scene??source
  const pin={project,revision,...(proposal&&{proposal})}
  return checks.map(({expect,actual})=>{
    const render={...pin}
    for(const key of ['phases','state','cue','ms','snapshot'])
      if(Object.hasOwn(expect,key)) render[key]=expect[key]
    const inspect={...render}
    if(expect.target!==undefined&&actual.found!==false) {
      inspect.target=expect.target
      inspect.detail='focus'
    }
    if(!expect.pixel) return {inspect,render}
    inspect.pixel=expect.pixel
    inspect.detail='focus'
    const [x,y]=expect.pixel
    const w=Math.min(48,width),h=Math.min(30,height)
    const centre=(n,size,edge)=>Math.max(0,Math.min(edge-size,n-Math.floor(size/2)))
    const crop=[centre(x,w,width),centre(y,h,height),w,h]
    const scale=Math.min(32,Math.floor(384/w),Math.floor(240/h))
    return {inspect,render,crop:{...render,crop,scale}}
  })
}
