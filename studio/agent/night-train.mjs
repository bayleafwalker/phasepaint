// Aava, an imaginary northern halt. Draft in integer pixels, separate each
// ink into a tightly cropped editable Living mask, then direct the lights.
import {edit} from './composition.mjs'

const width=160, height=90
const palette={
  night:'#101a32', fir:'#152944', blue:'#22405f', steel:'#3b6386', shadow:'#5483a5',
  ice:'#8bb5cc', snow:'#c6e1ea', white:'#edf5ea', aqua:'#4aabaa', aurora:'#8dd9bb',
  marine:'#266477', sea:'#338591', brick:'#9a4341', red:'#cc644c', wine:'#552d3e',
  amber:'#f1a255', cream:'#ffedb9', roof:'#d0e7e9', rail:'#111b33', bark:'#233653'
}

function paint(layers) {
  const inks=Array(width*height).fill(null)
  const dot=(x,y,c)=>{
    if(x>=0&&x<width&&y>=0&&y<height) inks[y*width+x]=c
  }
  function rect(x,y,w,h,c) {
    for(let j=0;j<h;j++) for(let i=0;i<w;i++) dot(x+i,y+j,c)
  }
  function line(x,y,x2,y2,c) {
    const n=Math.max(Math.abs(x2-x),Math.abs(y2-y))
    for(let i=0;i<=n;i++) dot(Math.round(x+(x2-x)*i/(n||1)),Math.round(y+(y2-y)*i/(n||1)),c)
  }
  function disc(x,y,r,c) {
    for(let j=-r;j<=r;j++) for(let i=-r;i<=r;i++) if(i*i+j*j<=r*r+r/2) dot(x+i,y+j,c)
  }
  function flush(prefix,names={},motion={},backing) {
    let runs=new Map()
    for(const [i,c] of inks.entries()) if(c) {
      if(!runs.has(c)) runs.set(c,[])
      runs.get(c).push(i)
    }
    // A solid undercoat keeps the railcar and spruce banks opaque if an
    // accent colour is removed. Their masks also define the occluders.
    if(backing) {
      const covered=[...runs.values()].flat()
      runs.delete(backing)
      runs=new Map([[backing,covered],...runs])
    }
    for(const [ink,pixels] of runs) {
      const xs=pixels.map(i=>i%width), ys=pixels.map(i=>Math.floor(i/width))
      const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)+1-x,h=Math.max(...ys)+1-y
      const mask=Buffer.alloc(w*h)
      pixels.forEach((_,i)=>mask[(ys[i]-y)*w+xs[i]-x]=255)
      layers.push({id:names[ink]??prefix+'-'+ink,kind:motion.path?'pose':'mask',rect:[x,y,w,h],
        color:palette[ink]??ink,coverage:mask.toString('base64'),...motion})
    }
    inks.fill(null)
  }
  return {dot,rect,line,disc,flush}
}

function tree(p,x,y,h,r,ink,cap,lit) {
  const {rect,line,dot}=p
  rect(x,y,1,h,ink)
  for(let i=2;i<h;i++) {
    const depth=i/h
    const tier=(i%Math.max(3,Math.floor(h/7)))/Math.max(3,Math.floor(h/7))
    const span=Math.round(r*depth*(0.6+0.6*tier))
    line(x-span,y+i,x+span,y+i,ink)
  }
  if(!cap) return
  for(let k=1;k<=7;k++) {
    const py=y+Math.floor(k*h/7)-2, span=Math.floor(r*k/7)
    for(const dir of [-1,1]) {
      const edge=span-(k+dir)%2
      for(let j=1;j<=edge;j++) {
        const yy=py-Math.round((edge-j)*0.43)
        const xx=x+dir*j
        if(j>edge/4 && (xx+py)%13!==0) {
          dot(xx,yy,cap)
          if(edge>4) dot(xx,yy+1,cap)
          if(lit && j>edge/2 && (xx+py)%4) dot(xx,yy-1,lit)
        }
        if(j===edge) line(xx,yy,xx+dir,yy+1,ink)
      }
    }
  }
}

function landscape(p,random) {
  const {dot,rect,line,disc}=p
  for(let x=0;x<width;x++) {
    const edge=Math.round(6+3*Math.sin(x/22))
    rect(x,edge,1,44,'blue')
    // Two folded curtains of northern light with broken vertical edges.
    const bottom=Math.round(15+5*Math.sin(x/19)+4*Math.cos(x/10))
    const tall=Math.round(6+5*Math.sin(x/9)+random(6))
    for(let j=0;j<tall;j++) {
      const ink=j<2?'aqua':j<tall*0.52?'sea':'marine'
      if(j<tall-2 || random(2)) dot(x,bottom-j,ink)
    }
    if(x>65&&x<135&&x%7!==0) dot(x,bottom,'aurora')
    const horizon=Math.round(29+3*Math.sin(x/25))
    rect(x,horizon,1,20,'steel')
    rect(x,horizon+6,1,13,'shadow')
  }
  // A low bank of blue-violet cloud behind the distant tree line.
  for(let i=0;i<34;i++) {
    const x=(i*47)%width
    line(x,27+(i%6),x+i%13,27+(i%6),'steel')
  }
  disc(113,15,9,'marine')
  disc(113,15,7,'aqua')
  disc(113,15,5,'cream')
  for(let i=0;i<80;i++) {
    const x=random(width),y=random(29)
    if((x-113)**2+(y-15)**2>65) dot(x,y,i%4?'ice':'white')
  }
  for(const [x,y] of [[37,7],[82,16],[132,9]]) {
    line(x-1,y,x+1,y,'ice');line(x,y-1,x,y+1,'ice');dot(x,y,'white')
  }
  for(let x=0;x<width;x+=2) tree(p,x,31+random(7),14,3,'blue')
  rect(0,42,width,11,'blue')
  for(let x=0;x<width;x+=4) tree(p,x,34+random(8),14,4,'fir')
  for(const [x,y,h,r] of [[23,17,35,8],[32,26,26,6],[91,28,24,7],[99,21,30,7],[126,24,29,8],[135,15,35,9]])
    tree(p,x,y,h,r,'fir','steel','shadow')
  for(let i=0;i<22;i++) rect(101+random(34),46+random(5),1+random(2),1,i%4?'amber':'cream')
  // Sagging wires terminate on insulators at the platform.
  for(let x=80;x<160;x++) {
    const t=x<119?(x-80)/39:(x-119)/40
    const base=x<119?24+5*t:29-5*t
    dot(x,Math.round(base+14*t*(1-t)),'fir')
    dot(x,Math.round(base+2+13*t*(1-t)),'fir')
  }
  rect(118,26,2,30,'night');rect(114,29,10,1,'night')
  for(const x of [115,118,122]) rect(x,27,1,2,'ice')
}

function halt(p) {
  const {dot,rect,line,disc}=p
  rect(25,34,68,20,'wine');rect(30,36,60,17,'brick')
  for(let y=38;y<54;y+=2) line(30,y,89,y,'wine')
  for(const x of [30,48,70,88]) {
    rect(x,35,2,19,'red');rect(x+1,37,1,16,'amber')
  }
  // The roof is layered slate, deep eaves, then the snow load.
  rect(78,17,5,11,'wine');rect(79,18,3,7,'brick');rect(77,16,7,2,'snow')
  for(let y=22;y<36;y++) {
    const t=y-22
    rect(31-Math.floor(t/2),y,58+t,1,y<24?'white':y<31?'roof':y<33?'shadow':'fir')
  }
  for(let x=27;x<=91;x+=5) line(x,31,x+3,26,'ice')
  rect(24,33,71,2,'roof');rect(24,35,71,2,'wine')
  for(let x=26;x<=93;x+=4) rect(x,35,1,x%3+1,'brick')
  rect(48,31,23,23,'wine');rect(50,30,19,23,'red')
  for(let y=14;y<=33;y++) {
    const d=y-14
    rect(59-d,y,2*d+1,1,y%2?'brick':'wine')
    for(const dir of [-1,1]) {
      rect(58+dir*d,y,3,1,'night')
      rect(58+dir*(d+2),y,3,1,'roof')
      dot(59+dir*(d+3),y,'white')
    }
  }
  rect(58,11,3,3,'snow')
  for(let k=0;k<8;k++) {
    dot(57-k,29-k%2,'red');dot(61+k,29-k%2,'red')
    rect(49+k*3,35,1,3,'wine')
  }
  disc(59,25,5,'night');disc(59,25,4,'amber');disc(59,25,3,'cream')
  line(59,25,59,23,'wine');line(59,25,61,26,'wine')
  rect(51,32,17,7,'cream')
  // AAVA in a three-pixel railway alphabet.
  for(const [j,glyph] of ['010101111101101','010101111101101','101101101101010','010101111101101'].entries())
    for(let i=0;i<15;i++) if(glyph[i]==='1') dot(52+j*4+i%3,33+Math.floor(i/3),'night')
  rect(54,40,11,14,'wine');rect(55,41,9,13,'fir')
  rect(56,42,7,6,'amber');rect(59,42,1,6,'wine');dot(62,50,'cream')
  for(const x of [33,41,73,81]) {
    rect(x-1,39,8,12,'red');rect(x,40,6,10,'wine')
    rect(x-1,50,8,1,'snow')
  }
  rect(26,53,66,2,'night');rect(51,53,17,1,'ice')
  line(49,54,69,54,'steel')
}

function tracks(p,random) {
  const {rect,dot,line,disc}=p
  for(let i=0;i<100;i++) rect(random(width),55+random(28),1+random(7),1,i%2?'shadow':'ice')
  rect(0,60,width,4,'blue');rect(0,59,width,1,'snow')
  for(let x=0;x<width;x+=6) dot(x,61,'shadow')
  rect(0,66,width,9,'steel')
  for(let x=-15;x<175;x+=7) {
    const k=Math.round((x-80)/8)
    line(x,65,x+k,76,'fir');line(x+1,65,x+k+1,76,'blue')
    line(x+3,70,x+k+3,74,'shadow')
  }
  for(const y of [65,73]) {
    rect(0,y,width,2,'rail')
    rect(0,y-1,width,1,'ice')
    for(let i=0;i<18;i++) rect(random(width),y-1,random(6)+1,1,'white')
  }
  rect(0,77,width,13,'steel')
  for(let i=0;i<65;i++) rect(random(width),76+random(6),random(8)+2,1,'ice')
  // A solitary platform lantern and passenger.
  rect(105,35,2,23,'night');rect(103,56,6,2,'night')
  rect(103,33,6,7,'night');rect(104,34,4,5,'amber');rect(105,34,2,4,'cream')
  line(102,33,110,33,'night');rect(104,31,4,2,'snow');rect(111,50,2,7,'night')
  disc(111,47,2,'night');rect(109,49,5,6,'fir');rect(110,49,4,1,'red')
  rect(110,55,1,3,'night');rect(113,55,1,3,'night')
}

function railcar(p,train) {
  const {rect,dot,line,flush}=p
  rect(0,51,30,12,'night');rect(1,50,27,1,'night')
  rect(1,51,27,2,'steel');rect(2,50,24,1,'ice')
  rect(1,53,28,8,'sea');rect(1,59,28,2,'ice')
  rect(0,53,29,1,'fir');rect(4,51,8,1,'blue')
  for(const x of [1,6,11,16,24]) {
    rect(x,54,4,5,'fir')
    rect(x+1,55,3,3,x===11?'steel':'amber')
    if(x!==11) rect(x+1,55,3,1,'cream')
  }
  rect(21,54,2,7,'fir');dot(22,57,'amber')
  for(const x of [3,7,21,25]) rect(x,63,3,2,'night')
  rect(0,60,2,1,'red');line(2,62,27,62,'blue')
  // Sloped cab, snow apron, axle highlights and an illuminated destination board.
  rect(27,50,3,1,null);rect(28,51,2,2,null);rect(29,53,1,2,null)
  rect(25,52,2,1,'cream');rect(24,53,4,1,'blue')
  rect(26,59,3,1,'cream');rect(25,60,3,1,'ice')
  rect(27,61,3,1,'red');rect(28,62,2,1,null)
  for(const x of [3,7,21,25]) dot(x+1,63,'steel')
  flush('coach',{night:'carriage'},train,'night')
  rect(28,59,2,2,'cream')
  flush('train',{cream:'headlamp'},train)
}

function foreground(p,random) {
  const {dot,rect,line}=p
  for(const dir of [-1,1]) {
    // Tall spruce stands mask the waiting and departing poses.
    const edge=dir<0?0:130
    rect(edge,49,30,26,'night')
    for(let i=0;i<32;i++) {
      const x=dir<0?i:159-i
      const top=30+Math.round(i*0.68)+random(3)
      rect(x,top,1,80-top,'night')
    }
    const root=dir<0?6:153
    tree(p,root,dir<0?-5:1,76,26,'night','blue','steel')
    tree(p,root-dir*14,33,39,13,'night','blue','shadow')
    tree(p,root-dir*22,64,21,8,'night','blue','shadow')
    // Drooping boughs break up the black edge around the track.
    for(let i=0;i<6;i++) {
      const x=dir<0?27+i%3:132-i%3, y=46+i*5,tip=x-dir*(3+i%3)
      line(x,y,tip,y+3,'night');line(x-dir,y+2,tip,y+4,'night')
      line(x+dir*6,y-2,tip,y+2,'blue')
      line(x+dir*3,y-2,tip,y+1,'steel')
      line(x-dir,y,tip,y+1,'shadow')
    }
    for(let i=0;i<7;i++) {
      const y=30+6*i
      line(root,y,root+dir*8,y+5,'bark')
      line(root,y,root-dir*11,y+7,'bark')
    }
    for(let i=0;i<22;i++) {
      const x=edge+random(29),y=51+random(17)
      line(x,y,x+dir*random(4),y+1,'blue')
    }
  }
  for(let x=0;x<width;x++) {
    const y=79+Math.round(4*Math.sin(x/21)+1.2*Math.sin(x/6))
    rect(x,y,1,14,'blue')
    rect(x,y,1,1+random(3),'shadow')
    if(random(3)) dot(x,y,'ice')
  }
  for(let i=0;i<30;i++) {
    const x=random(width),y=86+random(6)
    line(x,y,x-1-random(4),y-3-random(6),'night')
    line(x,y,x+1+random(3),y-1-random(6),'night')
  }
  rect(122,46,2,36,'night');rect(121,48,4,7,'night')
  rect(122,49,2,2,'red');rect(121,47,4,1,'snow')
}

export function nightTrain({light='#ffd384',flakes=14}={}) {
  if(typeof light!=='string'||!/^#[0-9a-f]{6}$/i.test(light)) throw Error('Expected light #RRGGBB')
  if(!Number.isInteger(flakes)||flakes<0||flakes>20) throw Error('Expected flakes in 0..20')
  let seed=812
  const random=n=>{ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*n/4294967296) }
  const layers=[
    {id:'sky',kind:'plate',rect:[0,0,width,height],color:palette.fir},
    {id:'platform',kind:'plate',rect:[0,53,width,height-53],color:palette.shadow}
  ]
  const p=paint(layers)
  landscape(p,random)
  tracks(p,random)
  halt(p)
  p.flush('aava',{roof:'roof-snow',brick:'station',rail:'rails',aqua:'northern-lights'})
  for(const x of [34,42,74,82]) {
    p.rect(x,41,4,8,light)
    p.rect(x,44,4,1,null)
    p.rect(x+2,41,1,8,null)
  }
  p.flush('room',{[light]:'waiting-room'})
  for(const x of [34,42,74,82]) {
    p.rect(x-1,55,6,1,'amber');p.rect(x,56,4,1,'amber')
    p.rect(x-2,57,4,1,'amber');p.rect(x+1,58,4,1,'amber')
  }
  p.flush('glint',{amber:'window-reflection'})
  for(const x of [34,42,74,82]) {
    p.rect(x-1,54,6,1,'amber')
    p.rect(x-2,56,2,1,'amber')
    p.rect(x+4,56,2,1,'amber')
    p.rect(x+2,57,3,1,'amber')
  }
  p.flush('edge',{amber:'window-spill'})
  const train={clock:'train',path:[0,0,0,0,0,0,11,35,60,85,110,130].map(x=>[x,0])}
  for(let x=0;x<30;x++) {
    const radius=Math.floor(x/7)
    if(x<25||x%3) p.rect(x,60-Math.floor(radius/2),1,1+radius,'amber')
    if(x%4!==1 && x>10) p.dot(x,63,'amber')
    if(x<13 || (x<18 && x%2)) p.dot(x,60,'cream')
    if(x>6 && x%5) p.dot(x,64,'cream')
    if(x>12 && x%3) p.dot(x,68,'amber')
  }
  p.flush('beam',{cream:'beam',amber:'headlamp-spill'})
  railcar(p,train)
  foreground(p,random)
  p.flush('front',{night:'spruce'},{},'night')
  if(flakes) {
    for(let i=0;i<flakes*4;i++) p.dot(random(width-4),random(height-6),i%3?'ice':'white')
    p.flush('weather',{ice:'snowfall',white:'flurries'},
      {clock:'weather',path:[[0,0],[1,1],[2,3],[2,5]]})
  }
  const scene={version:2,id:'night-train',width,height,layers,
    clocks:[{id:'train'},{id:'weather'}],events:[
      {id:'approach',clock:'train',start:[5,12],end:[6,12]},
      {id:'passing',clock:'train',start:[6,12],end:[11,12]}
    ]}
  const operations=[
    {op:'bindLight',id:'waiting-room',unlit:'#292739',intensity:1},
    {op:'bindReflection',id:'window-reflection',source:'waiting-room',receiver:'platform',
      attenuation:0.64,occludedBy:['carriage','spruce']},
    {op:'bindReflection',id:'window-spill',source:'waiting-room',receiver:'platform',
      attenuation:0.23,occludedBy:['carriage','spruce']},
    {op:'bindLight',id:'headlamp',unlit:'#38415a',intensity:1},
    ...['beam','headlamp-spill'].map(id=>({
      op:'bindReflection',id,source:'headlamp',receiver:'platform',projection:'spill',
      attenuation:id==='beam'?0.86:0.36,occludedBy:['carriage','spruce'],
      distortion:{clock:'train',path:[0,0,0,0,0,27,27,27,27,27,20,0].map(x=>[x,0])}
    }))
  ]
  return edit(scene,operations,[],{mode:'structure'})
}
