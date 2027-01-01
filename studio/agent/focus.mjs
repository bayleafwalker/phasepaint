// Centre a nearest-neighbour detail on a real source pixel. At an edge
// move the window inward without ever changing the requested pixel.
export function pixelCrop({width,height},[x,y],maxWidth=384,maxHeight=240) {
  const w=Math.min(48,width),h=Math.min(30,height)
  const centre=(n,size,edge)=>Math.max(0,Math.min(edge-size,n-Math.floor(size/2)))
  const crop=[centre(x,w,width),centre(y,h,height),w,h]
  const scale=Math.min(32,Math.floor(maxWidth/w),Math.floor(maxHeight/h))
  return {crop,scale}
}

// Traverse incoming and outgoing dependencies separately. Following both
// directions in one pass would pull in every other recipient of a light.
function trace(roots,edges,direction) {
  const from=direction==='up'?'to':'from',to=direction==='up'?'from':'to'
  const queue=roots.slice(),seen=new Set(roots.map(r=>r.kind+'/'+r.id))
  const links=new Set()
  for(const node of queue) for(const edge of edges) {
    if(edge[from]!==node.id||edge[from+'Kind']!==node.kind) continue
    links.add(edge)
    const id=edge[to],kind=edge[to+'Kind'],key=kind+'/'+id
    if(!seen.has(key)) {
      seen.add(key)
      queue.push({kind,id})
    }
  }
  return {nodes:queue.slice(roots.length),links}
}

function diagramEdges(objects) {
  const edges=[]
  for(const obj of objects) {
    const add=(from,role,fromKind='object')=>edges.push({from,to:obj.id,role,fromKind,toKind:'object'})
    // A route's geometry and accessible name depend on both endpoints.
    if(obj.type==='link') {
      add(obj.from,obj.reverse?'destination':'origin')
      add(obj.to,obj.reverse?'origin':'destination')
    }
    for(const input of obj.dependsOn??[]) add(input,'input')
    if(obj.binding?.signal) add(obj.binding.signal,'value','signal')
  }
  return edges
}

export function diagramTarget(report,id) {
  const target=report.objects.find(o=>o.id===id)
  if(!target) throw Error('Unknown diagram target '+id)
  return {target,visibleIn:report.cues.filter(c=>c.visible.includes(id)).map(c=>c.id)}
}

export function focus(report,{target,pixel,pixels,clock}) {
  const drawing=!!report.objects
  let roots
  if(target!==undefined) {
    roots=[{kind:drawing?'object':'layer',id:target}]
  } else if(!drawing&&(pixel||pixels)) {
    const ids=report.samples?.map(s=>s.visible)??[report.visible]
    roots=[...new Set(ids.filter(Boolean))].map(id=>({kind:'layer',id}))
  } else if(!drawing&&clock!==undefined) {
    if(!report.clocks.some(c=>c.id===clock)) throw Error('Unknown clock '+clock)
    roots=[{kind:'clock',id:clock}]
  } else throw Error('Focused inspection needs a target, pixel, pixels or clock')

  const edges=drawing?diagramEdges(report.objects):report.links
  const up=trace(roots,edges,'up'),down=trace(roots,edges,'down')
  const included=new Set([...roots,...up.nodes,...down.nodes].filter(n=>n.kind===(drawing?'object':'layer')).map(n=>n.id))
  const selection={roots,upstream:up.nodes,downstream:down.nodes,
    links:edges.filter(e=>up.links.has(e)||down.links.has(e))}
  if(drawing) {
    const {id,revision,cue,ms,state,signals,snapshot}=report
    const objects=report.objects.filter(o=>included.has(o.id))
    return {id,revision,cue,ms,state,signals,snapshot,...diagramTarget(report,target),objects,...selection}
  }
  const {id,width,height,phases,activeEvents,visible,owners,lightTest,samples,nextChange}=report
  const layers=report.layers.filter(l=>included.has(l.id))
  return {id,width,height,phases,activeEvents,target:report.target,pixel,visible,owners,lightTest,samples,
    nextChange,layers,...selection}
}
