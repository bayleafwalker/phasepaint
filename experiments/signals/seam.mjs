// A timing brush changes contrast only across different offsets on one
// clock or where a hold reveals the plate. Distinct clocks already range
// over every relative offset, so advancing either preserves their support.
export function checkSeams(program,edited,edit,map,ink){
  const {w,h,periods,owners}=edit
  edit.save(map)
  const edges=[],sites=new Map()
  const index=i=>{if(!sites.has(i))sites.set(i,sites.size);return sites.get(i)}
  let touched=0
  function visit(a,b){
    if(map[a]===128&&map[b]===128)return
    touched++
    if(map[a]&&map[b]&&(map[a]===map[b]||owners[a]!==owners[b]))return
    edges.push([a,b,index(a),index(b)])
    if(edges.length>16384)throw Error("More than 16,384 candidate edges. Check a smaller stroke group.")
  }
  for(let i=0;i<map.length;i++){
    if(i%w<w-1)visit(i,i+1)
    if(i+w<map.length)visit(i,i+w)
  }
  const result={touched,checked:edges.length,grades:1024,increased:0,worst:null}
  if(!edges.length)return result
  const colors=[...new Set(program.palette)],keys=new Map(colors.map((c,i)=>[c,i]))
  if(program.palette.some((c,i)=>edited.palette[i]!==c)||edited.palette.length!==program.palette.length)
    throw Error('Seam review requires unchanged ink order')
  const rows=Math.max(...periods)
  function collect(p){
    const raster=new Uint8Array(sites.size*rows)
    for(let n=0;n<rows;n++){
      const frame=new Uint32Array(p.draw(n).buffer)
      for(const [i,k] of sites)raster[k*rows+n]=keys.get(frame[i])
    }
    return raster
  }
  const before=collect(program),after=collect(edited)
  const distances=new Map()
  function distance(pair){
    if(distances.has(pair))return distances.get(pair)
    const values=new Uint32Array(1024)
    for(let i=0;i<1024;i++){
      const a=ink(colors[pair>>8],i),b=ink(colors[pair&255],i)
      values[i]=((a&255)-(b&255))**2+(((a>>8)&255)-((b>>8)&255))**2+(((a>>16)&255)-((b>>16)&255))**2
    }
    distances.set(pair,values)
    return values
  }
  const max=new Uint32Array(1024),pose=new Uint32Array(1024)
  let budget=500000
  function peaks(raster,a,b,ac,bc){
    const seen=new Set()
    max.fill(0);pose.fill(0)
    function add(i,j){
      const pair=raster[a*rows+i]*256+raster[b*rows+j]
      if(seen.has(pair))return
      if(--budget<0)throw Error('Too many colour combinations. Check a smaller stroke group.')
      seen.add(pair)
      const curve=distance(pair)
      for(let k=0;k<1024;k++)if(curve[k]>max[k]){max[k]=curve[k];pose[k]=i*512+j}
    }
    if(ac===bc){for(let i=0;i<periods[ac];i++)add(i,i)}
    else{
      const unique=(pixel,clock)=>{
        const palette=new Map()
        for(let i=0;i<periods[clock];i++)palette.set(raster[pixel*rows+i],i)
        return [...palette.values()]
      }
      const right=unique(b,bc)
      for(const i of unique(a,ac))for(const j of right)add(i,j)
    }
  }
  const old=max.slice()
  for(const [a,b,u,v] of edges){
    const ac=owners[a],bc=owners[b]
    peaks(before,u,v,ac,bc);old.set(max)
    peaks(after,u,v,ac,bc)
    let raised=false
    for(let slot=0;slot<1024;slot++){
      if(max[slot]<=old[slot])continue
      raised=true
      const previous=Math.sqrt(old[slot]/3),peak=Math.sqrt(max[slot]/3),increase=peak-previous
      if(increase<=(result.worst?.increase??0))continue
      const phases=periods.map(d=>[0,d])
      phases[ac][0]=pose[slot]>>9
      phases[bc][0]=pose[slot]%512
      result.worst={a,b,slot,phases,previous,peak,increase}
    }
    if(raised)result.increased++
  }
  return result
}
