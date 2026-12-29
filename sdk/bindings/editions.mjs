import {bookmark,restore} from './index.mjs'

const field=(unit,max,nullable=false)=>Object.freeze({unit,max,nullable})
const lamps=['lamp-iv','lamp-iii','lamp-ii','lamp-i']
const planes=['mist','shower','drops']
const numbered=(prefix,count)=>Array.from({length:count},(_,i)=>prefix+'-'+i)
const logNames=['rear','right','front']
const logKeys=['drop','ember','glow']
const master=['age',...logKeys,'sparks']
const logFields=logNames.flatMap(id=>logKeys.map(k=>id+'-'+k))
const fields=(keys,type)=>Object.fromEntries(keys.map(k=>[k,type]))
const percent=field('percent',100)
export const waymarks=Object.freeze({
  painting:'waymarks',edition:'28c747d7',hz:60,end:3599,
  clocks:Object.freeze([...planes,'walk',...numbered('wind',16),...numbered('glint',4)]),
  fields:Object.freeze({rain:field('planes',3),walk:field('sample',3599,true),
    ...fields(lamps,field('switch',1))})
})
export const coal=Object.freeze({
  painting:'last-coal',edition:'fb8e974a',hz:60,end:648000,
  clocks:Object.freeze(['wick','torch','heart','tongue','sparks']),
  fields:Object.freeze({age:field('seconds',10800,true),...fields(master.slice(1),percent)})
})
export const billets=Object.freeze({...coal,edition:'61e539eb',
  fields:Object.freeze({...coal.fields,...fields(logFields,percent)})})

export function readWaymarks(fragment){
  const m=typeof fragment==='string' && fragment.length<=32 &&
    /^#(?:v1\.28c747d7\.)?(\d{1,4}),([0-3]),(-|\d{1,4}),(\d{1,2})$/.exec(fragment)
  if(!m || +m[4]>15)throw new RangeError('Invalid Waymarks bookmark')
  return bookmark(waymarks,+m[1],{rain:+m[2],walk:m[3]==='-'?null:+m[3],
    ...Object.fromEntries(lamps.map((k,i)=>[k,(+m[4]>>i)&1]))})
}
export function trailRequest(data){
  const {sample,controls:c}=restore(waymarks,data)
  const request={sample,hidden:planes.slice(c.rain)}
  if(c.walk!==null)request.phases={walk:[c.walk,3600]}
  return {request,lit:lamps.map(k=>!!c[k])}
}
export function writeWaymarks(data){
  const {sample,controls:c}=restore(waymarks,data)
  const mask=lamps.reduce((v,k,i)=>v|(c[k]<<i),0)
  return '#v1.'+waymarks.edition+'.'+[sample,c.rain,c.walk??'-',mask].join(',')
}

// Keep Blood's edition validation and wire grammar in the existing player.
export function readCoal(player,fragment){
  const {sample,controls:{logs,...controls}}=player.restore(fragment)
  const spec=logs?billets:coal
  if(!fragment.startsWith((logs?'#v2.':'#v1.')+spec.edition+'.'))
    throw new RangeError('Different hearth edition')
  if(logs)logs.forEach((log,i)=>{
    for(const key of logKeys)controls[logNames[i]+'-'+key]=log[key]
  })
  return bookmark(spec,sample,controls)
}
export function hearthRequest(data){
  const spec=data.edition===coal.edition?coal:billets
  const {sample,controls:values}=restore(spec,data)
  const controls=Object.fromEntries(master.map(k=>[k,values[k]]))
  if(spec===billets)controls.logs=logNames.map(id=>
    Object.fromEntries(logKeys.map(k=>[k,values[id+'-'+k]])))
  return {sample,controls}
}
export function writeCoal(player,data){
  const {sample,controls}=hearthRequest(data)
  const fragment=player.bookmark(sample,controls)
  if(!fragment.startsWith((controls.logs?'#v2.':'#v1.')+data.edition+'.'))
    throw new RangeError('Different hearth edition')
  return fragment
}
