import {strip} from './figures.mjs'
const gold='#ffd48b',aqua='#69d9d4',deep='#0b2232',paper='#e9fbef'
function bar(ctx,x,y,w,h,ink){
  ctx.fillStyle=ink
  ctx.fillRect(x,y,w,h)
}

export function wavePlate(wave,s,t){
  bar(wave,0,0,192,62,deep)
  for(const [slope,base] of [[1,0],[s,35]]){
    strip(slope,t).forEach((value,x)=>{
      const level=Math.cos(2*Math.PI*value/64)
      const y=base+Math.round(11-8*level)
      const light=['#1b475d','#1b6077','#248096','#3ca7ad','#69d9d4'][Math.round((level+1)*2)]
      bar(wave,x,y,1,base+26-y,light)
      bar(wave,x,y,1,1,paper)
      if(level>.96)bar(wave,x,y-2,1,2,gold)
    })
  }
  for(let x=0;x<192;x+=4)bar(wave,x,28,1,x%16?2:5,x%16?'#598097':paper)
}
export function bellPlate(bells,a,b,t){
  const px=i=>4+Math.floor(i*387/132)
  bar(bells,0,0,396,68,deep)
  for(const [period,base,colour] of [[a,28,gold],[b,61,aqua]]){
    for(let i=0;i<=132;i++){
      const h=i%period===0?21:2
      bar(bells,px(i),base-h,2,h,colour)
    }
  }
  bar(bells,px(t),0,1,68,paper)
}
