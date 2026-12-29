// Reviewed by the author. A file cannot nominate compatible paintings or
// describe its own switch meanings. Bits are storage positions, not phases.
const west={bit:1,id:'west',name:'West lamp',event:'west-lit',meaning:'Light the way home'}
const east={bit:2,id:'east',name:'East lamp',event:'east-lit',meaning:'Mark the channel'}
const stop={bit:2,id:'east',name:'East warning',event:'channel-closed',meaning:'Close the channel'}
export const editions=[
  {id:'dusk',title:'At dusk',file:'demo.qfp.gz',lamps:[west,east],
    digest:'0db05376173a5fc9b4296bf04d3b7d1b6da38bda5e5bd0bffbe3e767224df3a7'},
  {id:'moon',title:'Moonrise',file:'moon.qfp.gz',lamps:[west,east],
    digest:'b3e3b0d61bfd784db8402fdca37010cea3036ef5face0a23c79d8cc5fc18824b'},
  {id:'warning',title:'Closed waters',file:'warning.qfp.gz',lamps:[west,stop],
    digest:'63ace85dca1b6865055c0c66f31a424f5d3dad62f3eb80b54e94e73fe5173453'}
]
export const edition=editions.find(e=>e.id===(new URLSearchParams(globalThis.location?.search).get('edition')??'dusk'))

export function known(digest){
  const found=editions.find(e=>e.digest===digest)
  if(!found)throw Error('This edition has no reviewed switch mapping.')
  return found
}
const flags=n=>Number.isSafeInteger(n)&&n>=0&&n<=3
export function compare(from,bits,dest,here){
  if(!flags(bits)||!flags(here))throw Error('Invalid lamp choice')
  const before=known(from)
  return known(dest).lamps.map(target=>{
    const source=before.lamps.find(l=>l.id===target.id)
    return {source,target,compatible:source.event===target.event,
      from:!!(bits&source.bit),here:!!(here&target.bit)}
  })
}
export function merge(from,bits,dest,here,selected){
  if(!flags(selected)||selected===0)throw Error('Select a lamp to carry over.')
  let result=here
  for(const entry of compare(from,bits,dest,here)){
    const mask=entry.target.bit
    if(!(mask&selected))continue
    if(!entry.compatible)throw Error('The meaning of this light has changed.')
    result=entry.from?result|mask:result&~mask
  }
  return result
}
