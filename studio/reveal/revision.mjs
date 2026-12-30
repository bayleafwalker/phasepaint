// Inputs are verified authoring metadata and Blood programs. A view is always
// opened on its original pack first. New pins belong to a separate draft.
function layerKey(layer){
  const canonical=value=>value&&typeof value==='object'
    ?Array.isArray(value)?value.map(canonical):Object.fromEntries(
      Object.keys(value).sort().map(k=>[k,canonical(value[k])]))
    :value
  const body={...layer}
  delete body.id
  delete body.color
  delete body.clock
  return JSON.stringify(canonical(body))
}

export function correspondences(from,to){
  if(from.width!==to.width||from.height!==to.height)throw Error('Different painting dimensions')
  const old=from.layers.map(layerKey),next=to.layers.map(layerKey)
  // Group numbers keep the authored masks out of the browser metadata.
  const groups=new Map([...new Set([...old,...next])].map((s,i)=>[s,i]))
  return [old,next].map(keys=>keys.map(s=>groups.get(s)))
}

export function projectView(source,target,turns,bindings){
  if(turns.length!==source.drivers.length||bindings.length!==target.drivers.length)
    throw Error('Clock count changed')
  const used=new Set()
  const draft=bindings.map(i=>{
    if(i===null)return [0,1,false]
    if(!Number.isInteger(i)||i<0||i>=turns.length||used.has(i))throw Error('Choose a distinct source for each clock')
    used.add(i)
    return [...turns[i]]
  })
  return {turns:draft,dropped:source.drivers.filter((_,i)=>!used.has(i)).map(c=>c.id)}
}

export function suggestBindings(source,target){
  return target.drivers.map(({id})=>{
    const i=source.drivers.findIndex(d=>d.id===id)
    return i<0?null:i
  })
}

export function inspectRevision(source,target,before,after,bindings){
  const candidates=i=>{
    const id=source.names[i],same=target.names.indexOf(id)
    if(same>=0)return [same]
    const clock=source.program.layers[i].clock
    return target.groups.flatMap((group,j)=>{
      const other=target.program.layers[j].clock
      if(source.names.includes(target.names[j])||group!==source.groups[i])return []
      if(clock===null?other!==null:other===null||bindings[other]!==clock)return []
      // Two identical old shapes are just as ambiguous as two new ones.
      return [j]
    })
  }
  const matches=source.names.map((_,i)=>candidates(i))
  const stack=(meta,mask)=>meta.names.flatMap((_,i)=>mask&(1n<<BigInt(i))?[i]:[]).reverse()
  const old=stack(source,before),current=stack(target,after)
  const rows=old.map((i,depth)=>{
    const possible=matches[i]
    const j=possible[0]
    const ambiguous=possible.length>1||possible.length===1&&matches.some((a,k)=>i!==k&&a.includes(j))
    const status=!possible.length?'unmatched':ambiguous?'ambiguous':
      !current.includes(j)?'absent here':current[depth]!==j?'new depth':
      source.names[i]===target.names[j]?'same name':'possible rename'
    return {name:source.names[i],status,options:possible.map(k=>target.names[k])}
  })
  return {rows,stack:current.map(i=>target.names[i])}
}

// Identical silhouettes are an observation. Identity is the author's choice.
export function anchorAt(meta,i,turns,sample=null){
  const {clock,poses}=meta.program.layers[i]
  let slot=0
  if(clock!==null){
    let n,d
    if(sample===null)[n,d]=turns[clock].slice(0,2).map(BigInt)
    else{
      const [m,s,o]=meta.program.schedule[clock].map(BigInt)
      n=(BigInt(sample)*s+o)%m
      d=m
    }
    slot=Number(n*BigInt(poses)/d)
  }
  return meta.anchors[i][slot]
}

export function translatedPoint(origin,anchor,x,y,width,height){
  if(!origin||!anchor||origin[0]!==anchor[0])return null
  const a=x+anchor[1]-origin[1],b=y+anchor[2]-origin[2]
  return a<0||b<0||a>=width||b>=height?null:{x:a,y:b}
}

// Resolve only unheld clocks from the host sample, even beyond 2^53.
export function lensTurns(program,turns,sample,pins){
  return program.schedule.map(([m,s,o],i)=>{
    const [n,d,held]=turns[i]
    if(sample===null||pins&&held)return [n,d,true]
    return [Number((sample*BigInt(s)+BigInt(o))%BigInt(m)),m,false]
  })
}

// Translate the original framing by the selected subject's displacement.
// A full-size source window stays in bounds. A new lens clips at the edge.
export function lensRequest(meta,turns,sample,point,prior){
  const {width,height}=meta.program
  const axis=(at,limit,key,extent)=>{
    if(prior){
      const size=prior.viewport[extent],start=prior.viewport[key]+at-prior[key]
      return [Math.max(0,Math.min(limit-size,start)),size]
    }
    const start=Math.max(0,at-8)
    return [start,Math.min(limit,at+9)-start]
  }
  const [x,w]=axis(point.x,width,'x','width'),[y,h]=axis(point.y,height,'y','height')
  const phases=Object.fromEntries(turns.flatMap(([n,d,held],i)=>held?[[meta.clocks[i],[n,d]]]:[]))
  return {sample:sample??0n,viewport:{x,y,width:w,height:h},outputWidth:prior?.outputWidth??w,
    outputHeight:prior?.outputHeight??h,phases}
}

export function importedLens(meta,bytes){
  const {sample,viewport,outputWidth,outputHeight,phases={}}=meta.codec.restore(bytes)
  const x=viewport.x+Math.floor(viewport.width/2),y=viewport.y+Math.floor(viewport.height/2)
  const holds=meta.clocks.map(name=>Object.hasOwn(phases,name)?[...phases[name],true]:[0,1,false])
  return {view:{version:1,identity:meta.identity,x,y,turns:lensTurns(meta.program,holds,sample,true)},
    prior:{sample,x,y,viewport,outputWidth,outputHeight,original:btoa(String.fromCharCode(...bytes))}}
}

// An explicit link documents the artist's intent. It still needs a
// matching silhouette at the requested pose to locate a particular pixel.
export function authoredLinks(from,to,links=[]){
  if(!Array.isArray(links)||links.length>from.length)throw Error('Invalid layer links')
  const used=new Set(),matched=new Set()
  return links.map(pair=>{
    if(!Array.isArray(pair)||pair.length!==2)throw Error('Expected [earlier, revised] layer names')
    const i=from.indexOf(pair[0]),j=to.indexOf(pair[1])
    if(i<0||j<0||used.has(i)||matched.has(j))throw Error('Choose a distinct existing layer for each link')
    used.add(i)
    matched.add(j)
    return [i,j]
  })
}

export function linkKinds(matches,links){
  const count=side=>{
    const counts=new Map()
    for(const entry of matches)counts.set(entry[side],(counts.get(entry[side])??0)+1)
    return counts
  }
  const sources=count('i'),targets=count('j')
  return matches.map(({i,j})=>{
    if(links.some(([a,b])=>i===a&&j===b))return 'Authored'
    if(sources.get(i)>1||targets.get(j)>1||links.some(([a,b])=>i===a||j===b))return 'Ambiguous'
    return 'Inferred'
  })
}
