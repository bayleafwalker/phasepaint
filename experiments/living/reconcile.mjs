// Both inputs descend from one validated source. Local mask coordinates
// are comparable only while placement and motion are identical.
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function fields(layer){
  return Object.fromEntries(Object.entries(layer).filter(([k])=>!['id','kind','poses'].includes(k)))
}
function geometry(layer){
  const copy=fields(layer)
  delete copy.color
  return copy
}
function maskUnion(base,ours,theirs){
  if(![base,ours,theirs].every(o=>typeof o.coverage==='string'))return
  const rest=o=>{const copy={...o};delete copy.coverage;return copy}
  if(!same(rest(base),rest(ours))||!same(rest(base),rest(theirs)))return
  const a=atob(base.coverage),b=atob(ours.coverage),c=atob(theirs.coverage)
  const merged=new Uint8Array(a.length)
  let own=0,incoming=0
  for(let i=0;i<a.length;i++){
    if(b[i]!==c[i]){
      if(a[i]===b[i])incoming++
      else own++
    }
    merged[i]=(b[i]===a[i]?c:b).charCodeAt(i)
  }
  if(!merged.some(Boolean))return
  let text=''
  for(let i=0;i<merged.length;i+=8192)text+=String.fromCharCode(...merged.subarray(i,i+8192))
  return {value:{...ours,coverage:btoa(text)},own,incoming}
}
export function reconcile(base,ours,theirs){
  const result=[]
  for(const [i,origin] of base.layers.entries()){
    const local=ours.layers[i],incoming=theirs.layers[i]
    if(same(local,incoming))continue
    const a=geometry(origin),b=geometry(local),c=geometry(incoming)
    const conflicts=[]
    let shape=b,pixels
    if(same(a,b))shape=c
    else if(!same(a,c)&&!same(b,c)){
      pixels=maskUnion(a,b,c)
      if(pixels)shape=pixels.value
      else conflicts.push('geometry')
    }
    let color=local.color
    if(origin.color===local.color)color=incoming.color
    else if(origin.color!==incoming.color&&incoming.color!==local.color)conflicts.push('ink')
    result.push({id:origin.id,conflicts,own:pixels?.own,incoming:pixels?.incoming,
      combined:conflicts.length?null:{...shape,color}})
  }
  return result
}
