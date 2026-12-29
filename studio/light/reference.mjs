// Independent reference. Derive matrices from chromaticities, then locate
// the nearest code via inverse transfer rather than reusing the encoder.
const gamut = {
  srgb:[[.64,.33],[.30,.60],[.15,.06]],
  p3:[[.68,.32],[.265,.69],[.15,.06]],
  hdr:[[.708,.292],[.170,.797],[.131,.046]]
}
const xyz=([x,y])=>[x/y,1,(1-x-y)/y]
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
const scale=(v,s)=>v.map(x=>x*s)
function solve([r,g,b],p){
  const det=dot(r,cross(g,b))
  return [cross(g,b),cross(b,r),cross(r,g)].map(axis=>dot(p,axis)/det)
}
function matrix(mode){
  const cols=gamut[mode].map(xyz)
  const weights=solve(cols,xyz([.3127,.329]))
  return cols.map((col,i)=>scale(col,weights[i]))
}
function project(cols,rgb){
  return [0,1,2].map(i=>dot(cols.map(c=>c[i]),rgb))
}
function light(mode,e){
  if(mode!=='hdr')return e<=.04045?e/12.92:((e+.055)/1.055)**2.4
  const p=e**(1/78.84375)
  return 10000*(Math.max(0,p-.8359375)/(18.8515625-18.6875*p))**(1/.1593017578125)
}
export function reference(mode,linear,sdrWhite){
  const rgb=solve(matrix(mode),project(matrix('p3'),linear))
  return referenceRGB(mode,rgb,sdrWhite)
}
export function referenceRGB(mode,rgb,sdrWhite){
  const max=mode==='srgb'?255:65535
  const codes=rgb.map(v=>{
    const goal=mode==='hdr'?v*203:v
    let a=0,b=max
    while(a<b){
      const mid=(a+b)>>1
      if(light(mode,(mid+.5)/max)<=goal)a=mid+1
      else b=mid
    }
    return a
  })
  const values=codes.map(c=>light(mode,c/max)*(mode==='hdr'?1:sdrWhite))
  return {codes,XYZ:project(matrix(mode),values)}
}
