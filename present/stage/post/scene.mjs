// The last collection. A sorting rack in a lighthouse keeper's post office.
// All brushwork runs on the author's machine. Blood sees ordinary v2 layers.
export const width=256, height=128
const ink='111831', timber='392641', shade='242446', wood='723d48', copper='b05a46',
  brass='ef9650', honey='ffd47c', paper='ffefb6', vermilion='ef5145', ruby='a23143',
  blue='192f50', bay='234966', teal='346884', foam='6db8bc', mist='a4d8c8',
  lilac='745581', haze='a66385', rose='e68179', apricot='ffae79', star='fff9da'

const list=(n,f)=>Array.from({length:n},(_,i)=>f(i))
export const drivers=[
  {id:'mail',seconds:[61,10],offset:[0,1]},
  {id:'lamp',seconds:[4,1],offset:[0,1]},
  {id:'water',seconds:[2,1],offset:[0,1]},
]
export const slot=i=>[16+(i%10)*9,38+Math.floor(i/10)*9]
export const countPhase=count=>{
  if(!Number.isInteger(count)||count<0||count>60)throw RangeError('The rack holds sixty letters')
  return [count,61]
}

// Separate each sheet of the drawing by ink and crop the masks to the marks.
function sheet(layers,name,paint,clock,path){
  const grid=Array(width*height)
  function box(c,x,y,w=1,h=1){
    for(let j=Math.max(0,y);j<Math.min(y+h,height);j++){
      const left=Math.max(0,x), right=Math.min(width,x+w)
      if(left<right)grid.fill(c,j*width+left,j*width+right)
    }
  }
  function line(c,x,y,u,v){
    const steps=Math.max(Math.abs(x-u),Math.abs(y-v),1)
    for(let s=0;s<=steps;s++)box(c,x+Math.round((u-x)*s/steps),y+Math.round((v-y)*s/steps))
  }
  function disc(c,x,y,r){
    for(let i=-r;i<=r;i++){
      const dx=Math.round(Math.sqrt(r*r-i*i))
      box(c,x-dx,y+i,2*dx+1)
    }
  }
  paint(box,line,disc)
  for(const color of new Set(grid)){
    if(!color)continue
    let x=width,y=height,right=0,bottom=0
    grid.forEach((v,i)=>{
      if(v!==color)return
      const u=i%width,w=Math.floor(i/width)
      x=Math.min(x,u);y=Math.min(y,w);right=Math.max(right,u);bottom=Math.max(bottom,w)
    })
    const w=right+1-x,h=bottom+1-y,mask=Buffer.alloc(w*h)
    for(let v=0;v<h;v++)for(let u=0;u<w;u++)if(grid[(y+v)*width+x+u]===color)mask[v*w+u]=255
    const cut={id:name+'-'+color,color:'#'+color,rect:[x,y,w,h],coverage:mask.toString('base64')}
    layers.push(clock?{kind:'pose',...cut,clock,path}:{kind:'mask',...cut})
  }
}

function windowAndRack(box,line,disc){
  // The sunset is seen past the edge of a framed sorting rack.
  const west=120
  const bands=[blue,'30345e','444070','5c4d7e',lilac,'935e85',haze,'c36c80',rose,'f49276',apricot,honey]
  bands.forEach((color,i)=>box(color,west,i*5,136,5))
  for(let i=1;i<34;i++){
    const x=west+9+(i*83)%125, y=4+(i*i*13+i)%29
    box(i%5?foam:paper,x,y)
  }
  box(star,238,11,1,5);box(star,237,13,3)
  disc(rose,159,47,19);disc(apricot,159,47,17);disc(honey,159,47,16);disc(paper,159,47,14)
  for(const [x,y,w,c] of [[137,26,19,haze],[123,27,24,haze],[130,42,19,rose],[143,43,15,apricot],
    [165,50,18,apricot],[167,51,29,apricot],[201,17,19,'5c4d7e'],[219,16,14,'5c4d7e'],
    [187,27,30,lilac],[192,26,19,lilac],[175,28,21,haze],[213,45,43,rose],[230,43,26,rose]])box(c,x,y,w)
  // Two overlapping headlands and a short line of houses at the water's edge.
  for(let x=west;x<256;x++){
    const y=49+Math.min(11,Math.floor(Math.abs(132-x)*.37),Math.floor(Math.abs(244-x)*.26))
    box(lilac,x,y+(x%7===0?1:0),1,16)
    box(bay,x,65,1,44)
  }
  for(let x=west;x<256;x++){
    const h=Math.max(1,16-Math.floor((x-west)*.34),14-Math.floor((256-x)*.22))
    box(blue,x,65-h-x%3,1,h+x%3+1)
  }
  for(let i=0;i<5;i++){
    const x=127+i*9,y=56+i*2
    box(shade,x,y,8,66-y);line(ink,x-1,y,x+3,y-3);line(ink,x+3,y-3,x+8,y)
    box(honey,x+1,y+1,2,2);box(brass,x+5,y+1)
  }
  box(teal,west,66,136,10);box(blue,west,89,136,17)
  for(let i=0;i<38;i++){
    const w=5+i*7%13+Math.floor(i/3)
    box(i<7?rose:i<15?haze:teal,159-Math.floor(w/2)+i%3,66+i,w)
  }
  for(let i=1;i<38;i+=2){
    const n=2+(i*7%12)
    box(i<10?paper:i<21?apricot:rose,158-Math.floor(n/2)+i%4,66+i,n)
  }
  for(let i=0;i<65;i++)box(i%2?bay:blue,128+(i*53)%118,68+i*11%36,i%9+1)
  // The lighthouse. A clean silhouette and narrow bars in front of the sweep.
  for(let i=0;i<32;i++){
    const w=7+Math.floor(i/8),y=32+i
    box(ink,214-w,y,2*w+1)
    box((i>>3)%2?ruby:lilac,215-w,y,2*w-3)
    box((i>>3)%2?vermilion:apricot,215-w,y,w)
    box((i>>3)%2?rose:paper,215-w,y,2)
  }
  for(const y of [36,47,55]){box(ink,212,y,2,4);box(honey,212,y+1,1,2)}
  box(ink,206,21,17,10);box(brass,207,23,15,6)
  box(ink,203,29,23,3);box(copper,204,30,17)
  box(ink,204,20,21,2)
  for(let i=0;i<6;i++)box(ink,206+i,19-i,17-2*i)
  line(rose,206,19,213,14);box(ink,214,11,1,4);box(paper,214,10)
  box(ink,201,26,1,5);box(ink,227,26,1,5);box(ink,201,26,5);box(ink,223,26,5)
  for(let x=181;x<256;x++){
    const h=Math.min(9,Math.floor((x-181)*.31))+x%3
    box(shade,x,68-h,1,h+1)
    box(ink,x,67-Math.floor(h/2),1,4+Math.floor(h/2))
    if(x%6<3)box(copper,x,68-h)
  }
  function pine(x,y,h,c){
    box(c,x,y,1,h)
    for(let i=1;i<h;i++){
      const r=Math.floor(i*.21-(i%4===0?1:0))
      if(r>0)box(c,x-r,y+i,2*r+1)
    }
  }
  for(const [x,y] of [[194,47],[201,44],[231,46],[236,39],[246,33],[252,24]])pine(x,y,65-y,ink)
  // Pigeonholes. Openings are transparent, revealing letters or their shutters.
  box(ink,0,0,120,110)
  box(wood,4,0,109,108)
  for(let i=0;i<17;i++){box(timber,5+i*6,0,1,107);box(copper,6+i*6,0,1,111)}
  box(timber,3,7,111,24);box(copper,3,7,111);box(brass,13,8,91)
  box(ink,8,30,104,64);box(wood,10,31,100,60);box(brass,11,31,98)
  box(copper,12,33,96,55);box(timber,13,34,94,55)
  for(let i=0;i<60;i++){
    const [x,y]=slot(i)
    box(wood,x-1,y-2,9,9)
    box(brass,x-1,y-2,8);box(copper,x-1,y-1,1,7)
    box(ink,x,y-1,8,7)
    box(null,x,y,7,5)
    box(timber,x,y+5,7)
  }
  box(brass,11,89,98);box(timber,5,92,110,3);box(copper,6,92,108)
  // Winged envelope on the lintel.
  for(const side of [-1,1])for(let i=0;i<3;i++){
    const d=23-i*4
    box(i===0?honey:brass,side<0?48-d:72,14+i*4,d,2)
    box(copper,side<0?49-d:72,16+i*4,d-1)
  }
  box(ink,49,11,22,17);box(honey,50,12,20,14);box(copper,51,13,18,12)
  line(paper,51,13,60,20);line(paper,60,20,68,13);line(brass,51,24,57,19);line(brass,63,19,68,24)
  for(const x of [13,105]){disc(ink,x,19,3);disc(brass,x,18,2);box(paper,x-1,17,2)}
  box(ink,114,0,10,108);box(wood,116,0,6,106);box(copper,121,0,2,106);box(brass,123,0,1,106)
  box(ink,253,0,3,106);box(ink,121,0,135,4);box(wood,124,3,132,2)
  line(ink,122,23,145,0);line(ink,122,24,146,0);line(copper,123,24,147,0)
  // A scatter of letters on the counter, copper inkwell and quill.
  box(ink,0,102,256,26);box(timber,0,106,256,19);box(wood,0,106,256,4)
  box(brass,124,105,129);box(copper,113,107,137)
  for(let i=0;i<41;i++)box(i%2?wood:ink,i*67%248,110+i*7%14,5+i*7%29)
  for(let i=0;i<6;i++)pine(244+i*2,53-i*4,51+i*4,ink)
  for(let i=0;i<4;i++){box(ink,165+i*24,90+i%2,3,14);box(copper,165+i*24,90+i%2,2)}
  line(ink,165,91,178,94);line(ink,178,94,190,92);line(ink,190,92,204,94);line(ink,204,94,214,91)
  line(ink,214,91,226,94);line(ink,226,94,238,92)
  for(const [x,y] of [[14,102],[9,99],[13,96],[7,93],[73,109],[69,107],[85,114],[49,111],[181,108]]){
    box(ink,x-1,y,29,9);box(brass,x,y,27,7);box(honey,x,y,27,5);box(paper,x,y,27)
    line(copper,x,y+1,x+13,y+4);line(copper,x+13,y+4,x+26,y+1);box(vermilion,x+21,y+1,3,2)
  }
}

function quill(box,line){
  box(ink,135,100,15,15);box(blue,136,101,12,11);box(ink,138,97,9,4);box(foam,138,103,2,3)
  box(copper,137,98,10);box(honey,138,98,4)
  for(let i=0;i<18;i++){
    const r=Math.max(0,Math.floor(4-Math.abs(9-i)*.47))
    const x=141-Math.floor(i*.47)
    box(ink,x-r-1,93-i,2*r+3)
    box(i%4===0?brass:honey,x-r,93-i,r*2+1)
  }
  line(paper,142,98,133,76)
  box(brass,138,111,8);box(blue,145,112,3)
}

export function harbour(){
  const layers=[{id:'empty',kind:'plate',color:'#'+ink,rect:[0,0,width,height]}]
  sheet(layers,'letters',(box,line)=>{
    for(let i=0;i<60;i++){
      const [x,y]=slot(i)
      box(honey,x,y,7,5);box(paper,x,y,7)
      line(copper,x,y+1,x+3,y+3);line(copper,x+3,y+3,x+6,y+1)
    }
  })
  // Each shutter slides behind the frame. The same turn drives all six rows.
  for(let row=0;row<6;row++){
    const [x,y]=slot(10*row)
    layers.push({id:'shutter-'+row,kind:'pose',color:'#'+ink,clock:'mail',rect:[x,y,90,5],
      path:list(61,n=>[9*Math.min(10,Math.max(0,n-row*10)),0])})
  }
  sheet(layers,'station',windowAndRack)
  const sweep=list(32,i=>[Math.round(6*(1-Math.cos(2*Math.PI*i/32))),0])
  layers.push({id:'passing-light',kind:'pose',color:'#'+star,clock:'lamp',rect:[207,23,3,6],path:sweep})
  sheet(layers,'panes',box=>{for(const x of [210,214,218])box(ink,x,23,1,6)})
  sheet(layers,'light-on-water',box=>{
    for(const [x,y,n] of [[207,72,5],[205,74,7],[208,75,3],[206,78,6],[203,79,3],[207,83,4],[209,85,2],[204,88,6]])
      box(y>79?brass:honey,x,y,n)
  },'lamp',sweep)
  sheet(layers,'water',box=>{
    for(let i=0;i<36;i++)box(i%3?teal:foam,128+i*43%99,72+i*13%17,1+i%8)
  },'water',[-2,-1,0,1,2,2,1,0,-1,-2].map(x=>[x,0]))
  layers.push({id:'sunglint',kind:'ripple',clock:'water',seed:179,poses:12,color:'#'+paper,rect:[148,68,20,6]})
  sheet(layers,'quill',quill)
  return {version:2,id:'last-collection',width,height,layers,clocks:drivers.map(({id})=>({id})),
    events:[{id:'rush',clock:'mail',start:[50,61],end:[0,1]},
      {id:'flash',clock:'lamp',start:[7,16],end:[9,16]}]}
}
