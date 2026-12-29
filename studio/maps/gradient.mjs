// Map pixel centres onto a brushed polyline. Position is measured along
// the whole line, before clipping against marks, cutout or selection.
const mix = (a,b,t) => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]
const integer = (v,lo,hi) => Number.isInteger(v) && v>=lo && v<=hi

export function pathField(width,height,knots,radius,rounded=true) {
  if (!integer(width,1,1720) || !integer(height,2,720) || !integer(radius,0,80) ||
      !Array.isArray(knots) || !integer(knots.length,2,64) ||
      !knots.every(p=>Array.isArray(p)&&p.length===2&&integer(p[0],0,width-1)&&integer(p[1],0,height-1)))
    throw Error('Use 2–64 points inside the painting and a radius from 0 to 80.')
  let points=knots.filter(([x,y],i)=>!i||x!==knots[i-1][0]||y!==knots[i-1][1])
  if (points.length<2) throw Error('Choose two different points.')
  // Chaikin corner cutting, preserving both endpoints.
  if (rounded && points.length>2) for (let pass=0;pass<3;pass++) {
    const next=[points[0]]
    for (let i=1;i<points.length;i++) {
      next.push(mix(points[i-1],points[i],.25),mix(points[i-1],points[i],.75))
    }
    next.push(points.at(-1))
    points=next
  }
  const along=new Float64Array(width*height).fill(-1)
  const nearest=new Float64Array(width*height).fill(Infinity)
  // Half a pixel includes a connected centreline even for radius zero.
  const r=radius+.5
  let length=0
  for (let i=1;i<points.length;i++) {
    const [x0,y0]=points[i-1], [x1,y1]=points[i]
    const dx=x1-x0,dy=y1-y0,sq=dx*dx+dy*dy,len=Math.sqrt(sq)
    if (!len) continue
    // Walk the longer axis. The other axis needs at most sqrt(2)*r
    // on either side, even when the path spans the canvas diagonally.
    const flip=Math.abs(dy)>Math.abs(dx)
    const [a,b,u,v,da,db]=flip?[y0,x0,height,width,dy,dx]:[x0,y0,width,height,dx,dy]
    const end=Math.min(u-1,Math.floor(Math.max(a,a+da)+r))
    for (let s=Math.max(0,Math.ceil(Math.min(a,a+da)-r));s<=end;s++) {
      const centre=b+db*Math.max(0,Math.min(1,(s-a)/da))
      const hi=Math.min(v-1,Math.floor(centre+Math.SQRT2*r))
      for (let t=Math.max(0,Math.ceil(centre-Math.SQRT2*r));t<=hi;t++) {
        const f=Math.max(0,Math.min(1,((s-a)*da+(t-b)*db)/sq))
        const dist=(s-a-f*da)**2+(t-b-f*db)**2
        if (dist>r*r) continue
        const index=flip?t+width*s:s+width*t
        if (dist>=nearest[index]) continue
        nearest[index]=dist
        along[index]=length+f*len
      }
    }
    length+=len
  }
  for(let i=0;i<along.length;i++)if(along[i]>=0)along[i]/=length
  return {along,length,points}
}

export function gradient({width,height,knots,radius,rounded,key,start,end,turns=0,glint=false,
  maps,edits,selection,front}) {
  if (!integer(start,0,255)||!integer(end,0,255)||!integer(turns,-24,24))
    throw Error('Use whole values 0–255 and −24 to 24 extra turns.')
  if(key==='lock'||!Object.hasOwn(maps,key))throw Error('Choose a map other than lock.')
  if(key!=='phase'&&(glint||turns))throw Error('Turns and glint coverage require phase.')
  const {along,length,points}=pathField(width,height,knots,radius,rounded)
  const channels=glint?['phase','motion']:[key]
  const updated={},marks={}
  for(const name of channels){
    updated[name]=maps[name].slice()
    marks[name]=edits[name].slice()
  }
  let count=0,protectedCount=0
  for(let i=0;i<along.length;i++){
    if(along[i]<0||(selection&&!selection[i]))continue
    for(const name of channels){
      if(maps.lock[i]||edits[name][i]||(name==='cap'&&!front?.[4*i+3])){
        protectedCount++
        continue
      }
      const value=Math.round(start+along[i]*(end-start+256*turns))
      updated[name][i]=name===key?(value&255):255
      marks[name][i]=1
      count++
    }
  }
  return {maps:updated,edits:marks,count,protectedCount,length,points}
}
