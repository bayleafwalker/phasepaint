// The Passing Light. Regions are half-open in painting coordinates.
// Each bank belongs to one source colour and one material (last selector value).
function score(ctx,id,patch,tint,tau) {
  const glass=patch([1441,80,60,31],96,(x,y,r,g,b)=>
    r>196 && g>143 && b<88 ? [(1499-x)/11,0]:null,
    (r,g,b,p)=>{
      const beam=Math.pow((1+Math.cos(tau*p))/2,4)
      return [124+168*beam,74+188*beam,31+128*beam]
    },6)
  const water=patch([0,358,1720,362],96,(x,y,r,g,b)=>{
    if(g>r+15 && b>r+8 && g>52)
      return [-(y+x*.125)/6+Math.sin(x*.022)+Math.sin(y*.16),g>196?2:1]
    if(r>g*.95 && g>b+24 && ((x>515 && x<734 && y<606) ||
        (x>280 && x<446 && y>=393 && y<552)))
      return [-y/5+Math.sin(x*.035)*2+Math.sin(y*12)*3,3]
    return null
  },(r,g,b,p,material)=>{
    if(material===3)return tint(r,g,b,p*3,45)
    const v=Math.sin(tau*p*(material===2?2:1))
    return material===2?[r+60*v,g+31*v,b+36*v]:[r+14*v,g+25*v,b+19*v]
  },6)
  const clouds=patch([0,0,1390,240],384,(x,y,r,g,b)=>
    b>g+19 && r>122 && b>141 && y<214?[-x/88+y/27,14]:null,tint,8)
  const swell=drift(ctx,[0,358,1720,362],(x,y,data,i)=>{
    const r=data[i],g=data[i+1],b=data[i+2]
    if(g>r+15 && b>r+8 && g>52)return Math.floor(y/3)
  },(row,t)=>[.87*Math.sin(t*tau/96-row*.34),0])
  return tick=>{clouds(tick);swell(water(tick),tick);glass(tick)}
}
