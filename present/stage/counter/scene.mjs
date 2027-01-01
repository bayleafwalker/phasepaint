import {stencil} from '../stencil.mjs'

// Two mail trains pass the same waterfront. The sunlight above the upper
// platform becomes a line of gold in the river behind the lower platform.
const width=272, height=136, bay=27, belt=62, pitch=25
const ink='#101630', iron='#1c2946', steel='#38496a', rain='#526895', blue='#375982'
const lilac='#8073a1', dusk='#c67a88', peach='#ffb481', sun='#fff0b0'
const dark='#173957', green='#17626a', sea='#339793', ice='#7ce3c7'
const rust='#823f4b', orange='#ff754a', gold='#ffc05b', paper='#fff2ca'
export const stride=22, dock=14, poses=8*stride, hz=16

function waterfront(){
  const art=stencil(width,height)
  const {box,line,disc}=art
  for(const [y,c] of [[0,steel],[4,rain],[11,lilac],[18,dusk],[24,peach],[29,gold]])
    box(c,0,y,width,8)
  for(const [x,y] of [[60,4],[73,6],[82,12],[113,3],[121,7],[169,6],[201,4],[243,9],[258,4]]){
    box(sun,x,y)
    if(y===6){box(peach,x-1,y,3);box(sun,x,y-1,1,3)}
  }
  disc(peach,205,20,16)
  disc(sun,205,20,13)
  box(peach,190,20,21)
  box(peach,202,23,19)
  for(const [x,y,w,c] of [[51,10,40,lilac],[77,12,22,dusk],[104,17,26,peach],[148,10,32,dusk],
    [141,11,45,lilac],[164,17,25,peach],[174,18,26,dusk],[221,14,24,peach],[227,13,39,lilac]]){
    box(c,x,y,w)
    box(c,x+3,y-1,w>>1)
  }
  for(let x=45;x<width;x++){
    const y=25+Math.floor(4*Math.sin(x/11)+2*Math.cos(x/5))
    box(lilac,x,y,1,35-y)
  }
  // Old quay roofs, windows and a pair of tall brick chimneys.
  for(let j=0;j<28;j++){
    const x=42+j*9,y=28-(j*j+7*j+4)%8
    box(steel,x,y,10,36-y)
    for(let i=1;i<=3;i++)box(steel,x+i,y-i,10-2*i)
    for(let i=1;i<8;i+=3)box((i+j)%3===0?peach:rain,x+i,y+2,1,2)
  }
  for(const [x,y] of [[83,14],[90,18],[249,15]]){
    box(iron,x,y,4,36-y)
    box(iron,x-1,y,6,2)
    box(dusk,x+3,y+2,1,31-y)
    box(rust,x,y+3,3,2)
    box(peach,x+1,y-1,2)
  }
  for(const x of [133,159]){
    box(iron,x-1,17,4,17)
    box(iron,x-2,16,6,2)
    line(iron,x+1,13,x+1,16)
    box(sun,x+1,12)
    for(let i=1;i<=16;i++)box(iron,x-i,Math.round(17+i*(32-i)/28),1,2)
    for(let i=1;i<=16;i++)box(iron,x+2+i,Math.round(17+i*(32-i)/28),1,2)
  }
  box(iron,0,30,width,5)
  box(rust,0,31,width)
  for(let x=50;x<width;x+=3)if(x%5<2)box(x%4?dusk:sun,x,32)
  // Reflections of the same scene under the track.
  for(const [y,c] of [[65,dark],[74,blue],[81,steel],[86,dark],[92,iron]])box(c,45,y,227,10)
  for(let i=0;i<111;i++){
    const x=51+(i*79+3)%221,y=69+(i*23+i*i)%27
    box(i%3===0?rain:steel,x,y,i%9+1)
  }
  for(let j=0;j<25;j++){
    const x=204+(j*13%25)-12
    box([dusk,rust,peach,orange,sun][(j*7)%5],x,68+j,j%7+2)
    if(j%2===0)box(sea,93+j%5,68+j,6)
  }
  // A pair of bollards and a tug.
  box(ink,123,82,43,4)
  for(let i=0;i<4;i++)box(ink,124+i,86+i,40-2*i)
  box(rust,125,85,39)
  box(ink,129,75,15,7)
  box(ink,127,74,19)
  box(ink,133,68,1,8)
  box(gold,133,69)
  box(ink,149,74,5,9)
  box(rust,149,76,5,2)
  for(let i=0;i<3;i++)box(gold,131+i*4,76,2,2)
  box(steel,118,90,51)
  for(const x of [68,229,248]){
    box(ink,x-1,70,6,27)
    box(iron,x,70,3,24)
    line(ink,x-10,67,x,79,2)
    line(ink,x+12,67,x+3,79,2)
    box(rain,x+3,75,1,17)
  }
  // Suspension rods, enamel selector cabinets, rollers and brass trim.
  for(const y of [40,104]){
    const lower=y>50
    const base=lower?rust:green,mid=lower?orange:sea,light=lower?gold:ice
    box(ink,0,y-6,width,33)
    box(steel,0,y-5,width,1)
    box(iron,22,y-4,width,18)
    box(ink,22,y+12,width,3)
    box(base,49,y+15,width,2)
    box(light,49,y+15,width)
    box(iron,46,y+18,width,6)
    for(let i=0;i<8;i++){
      const left=belt+i*pitch
      box(steel,left+2,y-2,17)
      for(const x of [left+2,left+14]){
        disc(ink,x,y+20,4)
        disc(steel,x,y+20,3)
        disc(iron,x,y+20,2)
        box(mid,x,y+18)
        box(rain,x-1,y+20,2)
      }
      box(base,left+21,y+19,2,3)
    }
    box(steel,48,y+25,width)
    box(ink,265,y-9,7,35)
    box(base,266,y-8,4,33)
    box(mid,266,y-8,1,32)
    box(light,267,y-7,2)
    for(const x of [45,259]){
      box(ink,x,y-33,2,27)
      box(ink,x-5,y-9,12,4)
      box(base,x-4,y-8,10,3)
      box(light,x-3,y-7,8)
    }
    // The intake portal has a lit window on the left. A checkered edge
    // separates the chosen letter from the ones still in the queue.
    box(ink,0,y-28,55,55)
    box(ink,0,y-26,58,50)
    box(base,0,y-26,54,51)
    box(base,0,y-24,56,47)
    box(mid,2,y-26,49,2)
    box(light,5,y-26,42)
    box(mid,54,y-22,1,43)
    box(ink,0,y-5,52,25)
    box(mid,0,y+19,49)
    box(ink,24,y-22,27,15)
    for(let j=0;j<4;j++)box(base,26,y-20+j*3,23,2)
    // A brass B on both letterboxes.
    for(const [j,row] of [60,18,18,28,18,18,60].entries()){
      for(let i=0;i<6;i++)if(row&(32>>i))box(light,32+i*2,y-21+j*2,2,2)
    }
    box(base,23,y-3,26,1)
    box(iron,23,y-1,26,17)
    box(light,24,y+16,25)
    box(iron,22,y,243,15)
    box(light,51,y-2,3)
    for(const x of [25,49]){
      box(ink,x,y+21,2,2)
      box(light,x,y+21)
    }
    box(ink,0,y+26,width)
    for(let x=60;x<width;x+=25)box(steel,x,y+27,15)
  }
  return art.masks('quay')
}

function pillar(){
  // After each collection the envelope disappears into this chute.
  const art=stencil(23,height,null)
  const {box,line}=art
  box(ink,0,0,23,height)
  box(iron,1,0,19,height)
  for(const x of [2,14]){
    box(rust,x,0,6,height)
    box(gold,x,0,1,height)
    box(orange,x+1,0,2,height)
  }
  for(const y of [2,26,61,90,125]){
    box(ink,1,y,20,7)
    box(steel,1,y+1,19,4)
    box(iron,2,y+2,17,3)
    for(const x of [4,15])box(gold,x,y+2,2,2)
  }
  for(const y of [43,107]){
    for(let j=0;j<2;j++){
      line(gold,6+6*j,y+4,10+6*j,y,2)
      line(gold,6+6*j,y+4,10+6*j,y+8,2)
    }
  }
  return art.masks('chute')
}

// Seven by nine. Keep a strip of uninterrupted paper between the flap
// and the digit even when the picture is shown at one pixel per cell.
const digits=[
  [12,28,60,12,12,12,12,63,63],
  [62,127,99,3,14,56,96,127,127],
  [126,127,3,6,30,3,3,127,126],
  [6,14,30,54,102,127,127,6,6],
  [127,127,96,126,63,3,3,127,126],
  [30,60,96,126,127,99,99,127,62],
  [127,127,3,6,12,24,24,24,24],
  [62,127,99,99,62,99,99,127,62]
]

function envelope(number,clock,path,fly){
  const art=stencil(21,15)
  const {box,line}=art
  const face=number===8?orange:paper
  box(ink,0,0,21,15)
  box(face,1,1,19,13)
  for(let i=0;i<4;i++){
    box(ink,1+i,3+i)
    box(ink,19-i,3+i)
    box(ink,1+i,11-i)
    box(ink,19-i,11-i)
  }
  for(const [y,row] of digits[number-1].entries()){
    for(let x=0;x<7;x++)if(row&(64>>x))box(ink,7+x,3+y)
  }
  // The cut lettering shows the dark belt through the paper. Only the
  // envelope crossing the water needs its own opaque backing.
  return art.masks(clock+'-b'+number,clock,path).filter(layer=>fly||layer.color!==ink)
}

const ease=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
// Each pass starts with the remaining letters in their original positions,
// packed toward the bay. Only the raised-priority letter needs a flyover.
export function position(row,order,n,t){
  const y=40+64*row,turn=Math.floor(t/stride),at=t%stride,rank=order.indexOf(n)
  if(turn>rank)return [turn===rank+1?Math.round(bay*(1-ease(at/6))):0,y]
  const waiting=order.slice(turn).sort((a,b)=>a-b)
  const index=waiting.indexOf(n)
  let x=belt+pitch*index
  if(rank>turn){
    if(waiting.indexOf(order[turn])<index)x-=pitch*ease((at-4)/(dock-4))
    return [Math.round(x),y]
  }
  if(index===0)return [Math.round(x+(bay-x)*ease((at-2)/(dock-2))),y]
  const lift=ease(at/3)-ease((at-dock+3)/3)
  return [Math.round(x+(bay-x)*ease((at-2)/(dock-4))),y-Math.round(24*lift)]
}

export function painting(runs){
  const layers=[{id:'ground',kind:'plate',color:ink,rect:[0,0,width,height]},...waterfront()]
  const clocks=[],events=[]
  for(const [row,{clock,order}] of runs.entries()){
    if([...order].sort((a,b)=>a-b).join()!=='1,2,3,4,5,6,7,8')throw Error('Missing a pickup')
    clocks.push({id:clock})
    for(let n=1;n<=8;n++){
      const fly=n===8&&order[0]===8
      const step=fly?1:2
      const path=Array.from({length:poses/step},(_,t)=>position(row,order,n,step*t))
      layers.push(...envelope(n,clock,path,fly))
      const turn=order.indexOf(n)
      events.push({id:clock+'-b'+n,clock,start:[stride*turn+dock,poses],end:[stride*(turn+1)%poses,poses]})
    }
  }
  layers.push(...pillar())
  return {scene:{version:2,id:'which-letter',width,height,layers,clocks,events},
    drivers:clocks.map(({id})=>({id,seconds:[poses/hz,1],offset:[0,1]}))}
}
