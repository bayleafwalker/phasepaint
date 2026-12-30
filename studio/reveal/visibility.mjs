// Both programs share the revised schedule and layer order. Only coverage
// differs. Follow the selected world point as its pose changes.
const max=(1n<<64n)-1n
function owner(stack){return stack===0n?-1:stack.toString(2).length-1}
export function inspectCell(before,after,mark,sample,holds={}){
  if(typeof sample!=='bigint'||sample<0n||sample>max)throw RangeError('Invalid sample')
  const ratios=after.schedule.map(([m,s,o],i)=>holds[i]??
    [Number((sample*BigInt(s)+BigInt(o))%BigInt(m)),m])
  const {layer,path,point}=mark
  const {clock,poses}=after.layers[layer]
  const [n,d]=clock===null?[0,1]:ratios[clock]
  const [dx,dy]=path[Number(BigInt(n)*BigInt(poses)/BigInt(d))]
  const x=point[0]+dx,y=point[1]+dy
  const prior=before.stackAtPhases(ratios,x,y)
  const final=after.stackAtPhases(ratios,x,y)
  const bit=1n<<BigInt(layer)
  if(!((prior^final)&bit))throw Error('Selected mark disagrees with compiled layers')
  const front=owner(final),back=owner(prior)
  const status=front>layer?'covered':
    after.palette[front+1]===after.palette[owner(final^bit)+1]?'same':'visible'
  return {x,y,ratios,front,back,status,combined:before.palette[back+1]!==after.palette[front+1]}
}

export function scanCell(before,after,mark,start,count,holds){
  if(!Number.isInteger(count)||count<1||count>4096)throw RangeError('Choose 1–4096 samples')
  const runs=[],totals={visible:0,covered:0,same:0,combined:0}
  for(let i=0;i<count;i++){
    const sample=start+BigInt(i)
    if(sample>max)break
    const {front,back,status,combined}=inspectCell(before,after,mark,sample,holds)
    totals[status]++
    if(combined)totals.combined++
    const last=runs.at(-1)
    if(last&&last.front===front&&last.back===back&&last.status===status&&last.combined===combined)
      last.end=sample
    else runs.push({start:sample,end:sample,front,back,status,combined})
  }
  return {runs,totals}
}
