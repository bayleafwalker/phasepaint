// Reconstruct a translating stencil on one named held-pose clock. Input
// is tightly packed RGB8, with optional coverage in the first frame.
import {phaseIndex} from '../../../experiments/living/phases.mjs'
import {validate} from '../../../experiments/living/validate.mjs'
import {trackSelection} from './selection.mjs'
import {poseLayers} from '../plates/lift.mjs'

const colorAt=(rgb,i)=>(rgb[3*i]<<16)|(rgb[3*i+1]<<8)|rgb[3*i+2]
const same=([x,y],[u,v])=>x===u&&y===v
const decline=reason=>({status:'unsupported',reason})

function extract(width,height,{rgb,background}) {
  const size=width*height
  let left=width,top=height,right=-1,bottom=-1,ink
  for(let i=0;i<size;i++) {
    const color=colorAt(rgb,i)
    if(color===colorAt(background,i)) continue
    if(ink!==undefined && ink!==color) return decline('multiple-colours')
    ink=color
    const x=i%width,y=Math.floor(i/width)
    left=Math.min(x,left);top=Math.min(y,top)
    right=Math.max(x,right);bottom=Math.max(y,bottom)
  }
  if(ink===undefined) return decline('no-visible-ink')
  // An equal-colour surface could hide any part of the footprint. Decline
  // even collisions outside its apparent bounds rather than infer a hole.
  for(let i=0;i<size;i++) if(colorAt(background,i)===ink) return decline('ambiguous-coverage')
  const w=right-left+1,h=bottom-top+1
  const mask=Buffer.alloc(w*h)
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    if(colorAt(rgb,(top+y)*width+left+x)===ink) mask[y*w+x]=255
  }
  return {ink,w,h,mask,position:[left,top]}
}

function observeClock(clock,slots,observations) {
  const table=new Map()
  for(const {phases,position} of observations) {
    const index=phaseIndex(phases[clock],slots)
    if(table.has(index) && !same(table.get(index),position)) return null
    table.set(index,position)
  }
  return {clock,table}
}

export function fitTranslation({width,height,id,clocks,slots,observations,selection,baseLayers}) {
  if(!Array.isArray(clocks)||!clocks.length||clocks.length>8) throw Error('Expected 1–8 clock names')
  if(!Number.isInteger(slots)||slots<2||slots>384) throw Error('Expected 2–384 pose slots')
  const canvas={version:2,id:'observation',width,height,clocks:clocks.map(id=>({id})),layers:[],events:[]}
  validate({...canvas,layers:[{id,kind:'plate',rect:[0,0,1,1],color:'#000000'}]})
  if(!Array.isArray(observations)||!observations.length||observations.length>768||
    width*height*observations.length>16_000_000) throw Error('Expected 1–768 samples within 16 million pixels')
  const measured=[]
  let template
  for(const row of observations) {
    const phases=row?.phases
    if(!phases || typeof phases!=='object' || Array.isArray(phases) ||
      Object.keys(phases).length!==clocks.length || clocks.some(clock=>{
        const turn=phases[clock]
        return !Object.hasOwn(phases,clock)||!Array.isArray(turn)||turn.length!==2||
          !turn.every(Number.isSafeInteger)||turn[0]<0||turn[0]>=turn[1]
      })) throw Error('Expected a complete vector of exact phase fractions in [0,1)')
    if(![row.rgb,row.background].every(b=>b instanceof Uint8Array && b.length===3*width*height))
      throw Error('Expected tightly packed RGB8 observations and clean plates')
    if(selection!==undefined) continue
    const frame=extract(width,height,row)
    if(frame.reason) return frame
    template??=frame
    if(template.ink!==frame.ink) return decline('changing-colour')
    if(template.w!==frame.w||template.h!==frame.h||!template.mask.equals(frame.mask))
      return decline('changing-mask')
    measured.push({phases,position:frame.position})
  }
  if(selection!==undefined) {
    const tracked=trackSelection({width,height,selection,observations})
    if(tracked.reason) return tracked
    measured.push(...tracked.measured)
  }
  const axes=clocks.map(clock=>observeClock(clock,slots,measured)).filter(Boolean)
  if(!axes.length) return decline('no-single-driver')
  const candidates=axes.map(a=>a.clock)
  const first=measured[0]
  const different=measured.find(row=>!same(first.position,row.position))
  if(axes.length>1 && different) {
    // Change just one driver to another observed slot. This candidate
    // predicts motion there, while every other candidate predicts a hold.
    const clock=candidates[0]
    const next={...first.phases,[clock]:different.phases[clock]}
    return {status:'ambiguous',candidates,next:structuredClone(next)}
  }
  const incomplete=axes.find(a=>a.table.size!==slots)
  if(incomplete) {
    let i=0
    while(incomplete.table.has(i)) i++
    const next={...first.phases,[incomplete.clock]:[i,slots]}
    return {status:'incomplete',candidates,next:structuredClone(next)}
  }
  if(!different) return decline('static')
  const [{clock,table}]=axes
  if(selection!==undefined) {
    const path=Array.from({length:slots},(_,i)=>table.get(i))
    const layers=poseLayers({rgb:observations[0].rgb,width,height,id,clock,...selection,path,baseLayers})
    validate({...canvas,layers})
    return {status:'fit',layers,operations:layers.map(layer=>({op:'addLayer',layer}))}
  }
  const [x,y]=table.get(0)
  const path=Array.from({length:slots},(_,i)=>[table.get(i)[0]-x,table.get(i)[1]-y])
  const layer={id,kind:'pose',rect:[x,y,template.w,template.h],clock,path,
    color:'#'+template.ink.toString(16).padStart(6,'0'),coverage:template.mask.toString('base64')}
  validate({...canvas,layers:[layer]})
  return {status:'fit',layer,operations:[{op:'addLayer',layer}]}
}
