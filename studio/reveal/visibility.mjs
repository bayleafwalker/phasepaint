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

export function projected(status,pixels){
  return status!=='visible'||pixels>0?status:pixels===0?'missed':'outside'
}

export function scanCell(before,after,mark,start,count,holds,grid){
  if(!Number.isInteger(count)||count<1||count>4096)throw RangeError('Choose 1–4096 samples')
  const runs=[],totals={visible:0,covered:0,same:0,combined:0}
  if(grid)Object.assign(totals,{missed:0,outside:0,source:0,outputChanges:0})
  for(let i=0;i<count;i++){
    const sample=start+BigInt(i)
    if(sample>max)break
    const {front,back,status:source,combined,x,y}=inspectCell(before,after,mark,sample,holds)
    const pixels=grid?grid.pixels(x,y):1
    const status=projected(source,pixels)
    if(grid){
      if(source==='visible')totals.source++
      if(combined&&pixels>0)totals.outputChanges++
    }
    totals[status]++
    if(combined)totals.combined++
    const last=runs.at(-1)
    if(last&&last.front===front&&last.back===back&&last.status===status&&last.combined===combined&&last.pixels===pixels)
      last.end=sample
    else runs.push({start:sample,end:sample,front,back,status,combined,pixels})
  }
  return {runs,totals}
}

// One bit per mark and sample, at most 8 MiB. Consecutive samples sharing
// every layer pose need only one set of Blood stack queries.
export async function indexVisibility(program,groups,start,count,holds={},progress=async()=>{},grid,findLost=false){
  if(typeof start!=='bigint'||start<0n||start>max)throw RangeError('Invalid sample')
  if(!Number.isInteger(count)||count<1||count>4096)throw RangeError('Choose 1–4096 samples')
  count=Math.min(count,Number(max-start+1n))
  const size=groups.reduce((n,g)=>n+g.points.length,0)
  if(!size||size>16384)throw RangeError('Expected 1–16384 changed cells')
  const stride=Math.ceil(count/32),bits=new Uint32Array(stride*size)
  const triples=new Uint32Array(3*Math.min(size,4096)),results=new Uint8Array(triples.length/3)
  const pose=new Int32Array(program.layers.length).fill(-1)
  const clocks=program.schedule.map(row=>row.map(BigInt))
  const ratios=clocks.map(([m],i)=>holds[i]??[0,Number(m)])
  const offsets=groups.map(()=>[0,0])
  // Each key names a full pose vector, never a hash of the scene. The
  // value points at an already computed column of the packed matrix.
  const columns=new Map()
  let previous=0,poses=0,key
  async function measure(end){
    const reuse=columns.get(key)
    let cell=0,group=0,local=0
    while(cell<size){
      const n=Math.min(4096,size-cell)
      if(reuse===undefined){
        for(let j=0;j<n;j++){
          const {points,layer}=groups[group]
          const point=points[local],shift=offsets[group]
          triples[3*j]=point[0]+shift[0]
          triples[3*j+1]=point[1]+shift[1]
          triples[3*j+2]=layer
          if(++local===points.length){group++;local=0}
        }
        program.exposureAtPhases(selected,triples.subarray(0,n*3),results)
        if(grid)for(let j=0;j<n;j++){
          if(results[j]===2&&(grid.pixels(triples[j*3],triples[j*3+1])>0)===findLost)results[j]=0
        }
      }else{
        const word=reuse>>>5,mask=1<<(reuse&31)
        for(let j=0;j<n;j++)results[j]=bits[(cell+j)*stride+word]&mask?2:0
      }
      for(let j=0;j<n;j++)if(results[j]===2){
        const base=(cell+j)*stride
        for(let i=previous;i<end;){
          const stop=Math.min(end,(i|31)+1)
          bits[base+(i>>>5)]|=(-1<<(i&31))&(-1>>>((32-stop)&31))
          i=stop
        }
      }
      cell+=n
      await progress(previous,count)
    }
    if(reuse===undefined)columns.set(key,previous)
    poses++
  }
  let selected
  for(let t=0;t<count;t++){
    for(let i=0;i<clocks.length;i++)if(!holds[i]){
      const [m,s,o]=clocks[i]
      ratios[i][0]=Number(((start+BigInt(t))*s+o)%m)
    }
    let different=false
    for(let i=0;i<pose.length;i++){
      const {clock,poses}=program.layers[i]
      const slot=clock===null?0:Number(BigInt(ratios[clock][0])*BigInt(poses)/BigInt(ratios[clock][1]))
      if(slot!==pose[i]){different=true;pose[i]=slot}
    }
    if(!different)continue
    if(t)await measure(t)
    key=String.fromCharCode(...pose)
    previous=t
    if(!columns.has(key)){
      selected=ratios.map(pair=>pair.slice())
      for(let i=0;i<groups.length;i++)offsets[i]=groups[i].path[pose[groups[i].layer]]
    }
  }
  await measure(count)

  // Exact binary strings preserve equality even when two windows have
  // identical durations but different starting samples.
  const index=new Map(),words=new Uint16Array(bits.buffer)
  let cell=0
  for(const [group,g] of groups.entries())for(let point=0;point<g.points.length;point++,cell++){
    const base=cell*stride
    const key=String.fromCharCode(...words.subarray(base*2,(base+stride)*2))
    let entry=index.get(key)
    if(!entry){
      let visible=0,shortest=null,windows=0
      for(let i=0;i<count;){
        if(!(bits[base+(i>>>5)]&(1<<(i&31)))){i++;continue}
        const from=i++
        while(i<count&&bits[base+(i>>>5)]&(1<<(i&31)))i++
        const length=i-from,edge=from===0||i===count
        visible+=length
        windows++
        if(!shortest||edge<shortest.edge||edge===shortest.edge&&length<shortest.length)
          shortest={from,length,edge}
      }
      entry={visible,windows,shortest,cells:[]}
      index.set(key,entry)
    }
    entry.cells.push({group,point})
    if((cell&255)===255)await progress(count,count)
  }
  const patterns=[...index.values()].sort((a,b)=>
    (a.shortest?+a.shortest.edge:2)-(b.shortest?+b.shortest.edge:2)||
    (a.shortest?.length??0)-(b.shortest?.length??0)||a.visible-b.visible)
  return {patterns,poses,unique:columns.size,size,count}
}
