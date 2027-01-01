// The Last Reach. A skiff crosses a stepped river while a heron watches.
// The final strip of light is a headlamp footprint from another painting.
import {edit} from './composition.mjs'
import {capture} from './library.mjs'
import {nightTrain} from './night-train.mjs'

export function reachDraft(carried=capture(nightTrain(),'beam')) {
  const W=224,H=126,Y=65,L=151
  let state=35182
  function random(n){state=(Math.imul(state,1664525)+1013904223)>>>0;return Math.floor(state*n/4294967296)}
  function rng(lo,hi){return lo+random(hi-lo+1)}
  const inks={
   night:'#0d162d',ink:'#152542',navy:'#1b3353',dark:'#203f63',shadow:'#295277',
   denim:'#345e87',sea:'#32759a',jade:'#4090a7',mist:'#67b3be',foam:'#9fd5cf',
   glow:'#cfede1',ivory:'#fff0c8',pearl:'#fffbd2',honey:'#ffbf52',rust:'#bf573d',
   red:'#f0854f',light:'#ffcf7e',wine:'#733f4b',violet:'#4e557e',dusk:'#777c9d',
   pink:'#df9d8e',sand:'#f4c394',stone:'#547391',steel:'#6b91a4',plum:'#354366',
   pine:'#1a4557',fir:'#133447',black:'#091226',tint:'#a7c7c3',river:'#245880'
  }
  const color=x=>inks[x]||x
  const scene={version:2,id:'last-reach',width:W,height:H,clocks:[{id:'current'},{id:'boat'}],events:[],layers:[]}
  const layers=scene.layers
  let raster=Array(W*H).fill(null)
  function pixel(x,y,c){x=Math.round(x);y=Math.round(y);if(x>=0&&x<W&&y>=0&&y<H)raster[x+y*W]=c}
  function rect(x,y,w,h,c){for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)pixel(i,j,c)}
  function line(x0,y0,x1,y1,c){
   const n=Math.max(Math.abs(x1-x0),Math.abs(y1-y0))
   for(let i=0;i<=n;i++)pixel(x0+(x1-x0)*i/(n||1),y0+(y1-y0)*i/(n||1),c)
  }
  function outline(p,c){for(let j=1;j<p.length;j++)line(...p[j-1],...p[j],c)}
  function poly(p,c){
   const ys=p.map(([x,y])=>y)
   for(let y=Math.min(...ys);y<=Math.max(...ys);y++){
    const xs=[]
    for(let i=0;i<p.length;i++){
      const [x0,y0]=p[i],[x1,y1]=p[(i+1)%p.length]
      if((y0<=y&&y1>y)||(y0>y&&y1<=y)) xs.push(x0+(x1-x0)*(y-y0)/(y1-y0))
    }
    xs.sort((a,b)=>a-b)
    for(let j=0;j+1<xs.length;j+=2)for(let x=Math.ceil(xs[j]);x<=Math.floor(xs[j+1]);x++)pixel(x,y,c)
   }
   outline([...p,p[0]],c)
  }
  function disc(x,y,r,c){for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++)if(i*i+j*j<=r*r+.3*r)pixel(x+i,y+j,c)}
  function mask(id,c,indexes,clock,path){
   const xs=indexes.map(i=>i%W),ys=indexes.map(i=>Math.floor(i/W))
   const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)+1-x,h=Math.max(...ys)+1-y
   if(!indexes.length) throw Error(id+' empty')
   const bytes=Buffer.alloc(w*h);for(let i=0;i<xs.length;i++)bytes[(ys[i]-y)*w+xs[i]-x]=255
   const layer={id,kind:clock?'pose':'mask',rect:[x,y,w,h],color:color(c),coverage:bytes.toString('base64')}
   if(clock)Object.assign(layer,{clock,path})
   layers.push(layer)
  }
  function flush(prefix,clock,path,names={}){
   const byInk=new Map()
   for(let i=0;i<raster.length;i++){
    const ink=raster[i]
    if(ink==null) continue
    if(!byInk.has(ink))byInk.set(ink,[])
    byInk.get(ink).push(i)
   }
   for(const [ink,idx] of byInk)mask(names[ink]||prefix+'-'+ink.replace('#',''),ink,idx,clock,path)
   raster.fill(null)
  }
  function pine(x,y,h,c,lean=0){
   const apex=x+lean
   line(apex,y-h,x,y,c)
   const tiers=Math.max(2,Math.floor(h/3))
   for(let i=1;i<=tiers;i++){
    const v=i/tiers,t=Math.round(y-h+v*h*.82),center=Math.round(apex-lean*v)
    const arm=Math.max(1,Math.round(v*h*.20))
    const left=center-arm+random(2),right=center+arm-random(2)
    poly([[center,t-Math.max(2,Math.floor(h*.12))],[right,t+1],[center,t],[left,t+1]],c)
    if(arm>=3){pixel(left-1,t+1,c);pixel(right,t+2,c)}
   }
  }
  layers.push({id:'sky',kind:'plate',rect:[0,0,W,H],color:'#192c59'})
  layers.push({id:'air',kind:'plate',rect:[128,10,46,34],color:'#3e558b'})
  layers.push({id:'river',kind:'plate',rect:[0,Y,W,H-Y],color:inks.river})
  // Flat steps of fading sky. Long wind streaks break the gradient at cloud height.
  const bands=[[0,'#192c59'],[9,'#203967'],[16,'#2d4a7c'],[24,'#415e91'],[31,'#5877a8'],[37,'#7489b2'],[42,'#9b95b1'],[46,'#c79bab'],[51,'pink'],[55,'sand']]
  for(let i=1;i<bands.length;i++){
   const [y,c]=bands[i],prev=bands[i-1][1]
   rect(0,y,W,Y-y,c)
   for(let k=0;k<16;k++){
    const x=random(W),w=rng(2,15)
    if(k%2)rect(x,y-1,w,1,c)
    else rect(x,y,w,1,prev)
   }
  }
  for(let i=0;i<83;i++){
   const x=random(W),y=rng(1,37);pixel(x,y,['stone','steel','tint','glow'][random(4)])
  }
  for(const [x,y] of [[17,13],[89,10],[115,23],[188,11],[42,28]]){
   rect(x-1,y,3,1,'steel');rect(x,y-1,1,3,'steel');pixel(x,y,'ivory')
  }
  // A crescent with its dark side defined by the untouched sky.
  for(let y=-8;y<=8;y++)for(let x=-8;x<=8;x++)if(x*x+y*y<=65&&(x-3)**2+(y+3)**2>=65)pixel(59+x,19+y,'ivory')
  function cloud(x,y,w,c){
   for(let i=0;i<9;i++){
     const off=random(w),n=random(Math.max(1,w-off))+4
     rect(x+off,y-random(3),n,1,c)
   }
   rect(x,y,w,1,c)
  }
  cloud(1,35,48,'dusk');cloud(54,41,30,'pink');cloud(171,43,52,'pink')
  cloud(112,38,26,'#9b95b1');cloud(36,46,19,'sand')
  for(let i=0;i<9;i++)rect(random(W),rng(46,53),rng(3,14),1,'sand')
  for(const [x,y] of [[79,30],[87,27],[93,33]])outline([[x-2,y-1],[x,y],[x+2,y-1]],'ink')
  // Ridges, with asymmetric facets on the last sunlit slopes.
  poly([[0,42],[13,33],[28,43],[46,27],[67,48],[73,45],[93,54],[114,43],[133,51],[163,43],[183,25],[207,45],[224,32],[224,65],[0,65]],'violet')
  poly([[19,53],[46,27],[40,40],[34,42],[34,46],[28,47]],'dusk')
  poly([[30,42],[46,27],[56,37],[50,35],[46,32],[42,37],[42,34],[37,39]],'tint')
  poly([[162,44],[183,25],[178,39],[172,39],[167,44]],'dusk')
  poly([[166,39],[183,25],[193,34],[184,30],[182,33],[181,31],[176,36],[176,33],[170,39]],'tint')
  outline([[174,34],[183,25],[189,31]],'ivory')
  poly([[0,42],[15,34],[38,54],[51,44],[76,57],[84,53],[96,58],[112,52],[123,55],[139,47],[150,53],[168,48],[180,39],[191,45],[207,35],[224,47],[224,66],[0,66]],'denim')
  for(let x=0;x<W;x+=rng(1,3)){
   const h=Math.round(4+Math.abs(x-105)/10+2*Math.sin(x/8)+random(4))
   pine(x,66,h,'dark')
  }
  for(let i=0;i<40;i++)rect(random(W),rng(60,64),rng(4,17),1,'denim')
  rect(0,63,W,2,'steel')
  rect(0,65,W,8,'jade');rect(0,66,W,1,'mist')
  rect(0,73,W,6,'sea');rect(0,79,W,1,'foam')
  rect(0,86,W,10,'sea');rect(0,94,W,2,'jade')
  rect(0,102,W,8,'sea')
  for(let j=0;j<390;j++){
   let y=rng(65,125)
   let palette=y<76?['mist','jade','sea','foam']:y<107?['mist','jade','sea','shadow','dark']:['jade','sea','shadow','dark','navy']
   rect(random(W),y,rng(2,y<74?7:13),1,palette[random(palette.length)])
  }
  // Two broken weirs. The upper pool drops in pale vertical streaks.
  const ledges=[[0,80,130,6],[0,96,164,7]]
  for(const [x,y,w,h] of ledges){
   rect(x,y,w,h,'denim')
   rect(x,y-1,w,1,'foam')
   rect(x,y,w,1,'mist')
   for(let i=0;i<w;i+=rng(2,5)){
    const stripe=rng(1,3),height=rng(1,h-1)
    rect(i,y+1,stripe,height,['sea','jade','mist'][random(3)])
    if(random(3)===0)rect(i,y-1,stripe+2,1,'glow')
    if(random(3)===0)rect(i,y+3,1,2,'foam')
    rect(i,y+h-rng(1,2),rng(2,7),1,'jade')
    if(random(2)===0)rect(i,y+h,rng(2,7),1,'mist')
   }
   for(let i=w-5;i<w+6;i++){
     rect(i,y-1,1,h+1,'sea');rect(i,y+rng(-1,1),1,rng(2,h),'jade')
   }
  }
  // The near and far banks taper toward the centre channel.
  poly([[0,49],[18,57],[45,61],[60,68],[76,70],[89,72],[75,74],[51,74],[41,76],[0,77]],'fir')
  for(let x=0;x<=79;x+=rng(2,4))pine(x,Math.round(63+x/9),Math.floor((78-x)/4)+rng(3,12),'fir')
  for(let x=0;x<=59;x+=rng(4,8))pine(x,Math.round(67+x/9),Math.floor((65-x)/3)+rng(4,13),'pine')
  poly([[0,69],[17,66],[29,68],[40,72],[60,73],[67,75],[50,76],[0,76]],'navy')
  for(let i=0;i<13;i++)rect(random(60),rng(73,76),rng(2,11),1,'dark')
  poly([[117,74],[126,70],[137,67],[154,67],[171,62],[181,62],[196,53],[224,49],[224,78],[193,77],[188,76],[128,76]],'fir')
  for(let x=168;x<227;x+=rng(2,6))pine(x,Math.round(70-(x-170)/5),rng(6,14)+Math.floor((x-168)/3),'pine')
  for(let x=178;x<227;x+=rng(4,8))pine(x,Math.round(71-(x-170)/6),rng(10,21)+Math.floor((x-168)/3),'fir')
  for(let x=134;x>=123;x-=4)pine(x,71,rng(7,12),'fir')
  for(let i=0;i<28;i++)rect(rng(121,222),rng(76,80),rng(3,8),1,['dark','shadow','fir'][random(3)])
  poly([[115,75],[124,71],[135,71],[137,68],[148,66],[172,67],[181,64],[186,66],[201,64],[224,64],[224,76],[196,75],[185,77],[149,75],[130,76]],'ink')
  poly([[117,74],[129,71],[137,71],[141,68],[161,68],[168,71],[150,70],[149,72],[129,74]],'stone')
  poly([[126,75],[135,72],[143,72],[145,73],[152,71],[164,72],[171,69],[185,69],[199,73],[188,74],[161,74],[148,73]],'dark')
  for(let i=0;i<20;i++)rect(rng(119,204),rng(74,76),rng(1,5),1,'navy')
  // Tapered round tower with two bands, a gallery, an iron cupola and fine aerial.
  poly([[145,32],[157,32],[161,68],[141,68]],'ink')
  for(let y=34;y<68;y++){
   const r=5+Math.floor((y-34)/9),stripe=(y>=40&&y<=46)||(y>=56&&y<=61)
   rect(L-r,y,2*r+1,1,stripe?'wine':'stone')
   rect(L-r,y,r+3,1,stripe?'rust':'tint')
   rect(L-r,y,Math.ceil(r*.62),1,stripe?'red':'ivory')
   rect(L+r-1,y,2,1,stripe?'plum':'dark')
  }
  for(let y of [37,49,63]){
   rect(149,y,3,4,'ink');pixel(149,y,'stone');pixel(151,y,'stone')
   if(y!==63)rect(150,y+1,1,2,'navy')
  }
  rect(140,67,23,2,'ink');rect(140,67,9,1,'steel')
  rect(143,34,17,1,'dark');rect(141,32,21,2,'ink');rect(142,31,19,1,'wine')
  rect(142,28,19,1,'ink')
  for(let i=142;i<=160;i+=3)rect(i,28,1,4,'ink')
  rect(145,23,13,9,'ink')
  rect(143,22,17,2,'ink')
  poly([[144,21],[151,16],[158,21]],'ink')
  poly([[145,21],[151,16],[148,21]],'red')
  rect(151,12,1,5,'ink');rect(150,14,3,1,'ink')
  rect(146,24,11,7,'wine')
  // Isolated chunks of dark rock and cool stone along the banks.
  function rock(x,y,w,h){
   poly([[x,y],[x+Math.round(.22*w),y-h+1],[x+Math.round(.52*w),y-h],[x+Math.round(.8*w),y-h+2],[x+w,y],[x+w-2,y+2],[x+2,y+1]],'ink')
   poly([[x+2,y],[x+Math.round(.22*w),y-h+1],[x+Math.round(.52*w),y-h],[x+Math.round(.65*w),y-h+1],[x+Math.round(.41*w),y-h+2]],'stone')
  }
  for(const args of [[1,83,31,9],[22,81,12,5],[119,84,21,6],[132,85,11,5],[177,84,14,5],[189,82,24,8],[6,97,30,9],[70,100,12,4],[161,101,21,6],[176,99,31,9]])rock(...args)
  const skySpill={}
  for(const [id,r] of [['haze',15],['corona',11],['flare',8]]){
   const pts=[]
   for(let y=10;y<=43;y++)for(let x=129;x<=172;x++){
     const d=(x-L)**2+(y-27)**2
     if(!bands.some(t=>t[1]===raster[x+y*W]))continue
     if(d<r*r-10||d<r*r+5&&(x+y)%3!==0||y===27&&Math.abs(x-L)<r+4)pts.push(x+y*W)
   }
   skySpill[id]=pts
  }
  raster=raster.map(c=>({glow:'tint'}[c]||c))
  flush('valley')
  for(const [id,pts] of Object.entries(skySpill))mask(id,'honey',pts)
  // Independent moving groups. Short, differently phased steps let the water shiver without moving the banks.
  const current=(amp,phase=0,vertical=0)=>Array.from({length:12},(_,i)=>{
   const a=(i+phase)*Math.PI/6
   // Keep in-memory offsets identical to their JSON representation.
   const dx=Math.round(amp*Math.sin(a))-Math.round(amp*Math.sin(phase*Math.PI/6))
   return [dx||0,Math.round(vertical*Math.sin(a))||0]
  })
  for(let k=0;k<3;k++){
   for(let j=0;j<20;j++){
    const y=rng(68,124)
    const x=y<78?rng(86,110):y<88?rng(62,107):rng(57,186)
    if([79,80,81,82,83,84,95,96,97,98,99,100,101].includes(y))continue
    rect(x,y,rng(2,7),1,k===1?'jade':k===2?'mist':'shadow')
   }
   flush('ripple'+k,'current',current(k===0?2:1,4*k))
  }
  for(let k=0;k<3;k++){
   for(const [x,y,w,h] of ledges){
    for(let i=35+k*3;i<w-10;i+=rng(6,14)){
     if(y===80&&i>113)continue
     rect(i,y+1,1,rng(1,3),'foam')
     rect(i+rng(-2,3),y+h-2,rng(2,5),1,'foam')
    }
   }
   flush('cascade'+k,'current',current(0,k*4,1))
  }
  // Lamp and reflections are authored as separate, editable masks.
  // An uninterrupted area of river paint lies below every reflected mark.
  rect(146,24,11,7,'honey')
  for(let x of [148,154])rect(x,24,1,7,null)
  flush('lantern',null,null,{honey:'lantern'})
  const marks=[
   ['halo',.31,[[144,23,2],[157,23,2],[145,24,1],[157,24,1],[145,30,1],[157,30,1],[144,31,2],[157,31,2]]],
   ['lens',.62,[[146,24,2],[155,24,2],[146,25,1],[156,25,1],[146,29,1],[156,29,1],[146,30,2],[155,30,2]]],
   ['far-glow',.43,[[146,77,13],[156,78,3],[142,79,10],[153,80,8],[147,82,8],[150,83,2],[143,85,11],[156,86,3],[146,88,7],[156,89,6],[144,90,4],[147,92,9]]],
   ['far-gold',.91,[[149,77,5],[147,79,7],[151,80,5],[149,82,4],[150,84,6],[149,85,3],[146,87,7],[152,89,4],[145,91,9],[149,92,3]]],
   ['fall-gold',.69,[[145,95,14],[150,96,3],[151,97,2],[151,98,1],[147,99,2],[155,99,2],[146,101,4],[151,102,5],[142,103,7],[152,104,4]]],
   ['pool-gold',.51,[[143,106,11],[156,107,6],[146,109,4],[140,111,12],[154,111,6],[148,112,8],[143,115,8],[155,116,7],[150,118,5],[134,119,10],[145,120,7],[156,122,6],[149,124,5]]],
   ['pool-glints',.89,[[148,106,6],[145,110,4],[153,111,3],[147,114,10],[142,116,5],[152,117,6],[145,121,7],[158,123,3]]]
  ]
  for(const [id,,rows] of marks){
   for(const [x,y,w] of rows)rect(x,y,w,1,'honey')
   flush('spill',null,null,{honey:id})
  }
  // Skiff in the pool between the two drops. The oar, coat and hull share the same pivot.
  const bob=[[0,0],[1,0],[2,-1],[3,-1],[3,0],[2,0],[1,1],[0,1]]
  rect(92,93,15,1,'shadow');rect(94,94,5,1,'shadow');rect(103,94,6,1,'shadow')
  poly([[89,88],[98,90],[110,89],[106,92],[93,92]],'night')
  line(91,89,107,90,'rust');line(90,88,95,89,'red');rect(104,89,4,1,'red')
  rect(99,85,3,5,'ink');rect(98,86,2,3,'rust');rect(99,83,2,2,'night')
  rect(98,83,4,1,'night');rect(99,82,2,1,'red')
  line(98,87,108,93,'plum');pixel(108,93,'night')
  raster=raster.map(c=>({rust:'red',ink:'night',plum:'night'}[c]||c))
  flush('skiff','boat',bob,{night:'skiff'})
  // Frame the nearer pool with rocks and needles, leaving the heron against bright water.
  poly([[0,86],[15,90],[18,96],[26,100],[30,106],[40,109],[46,112],[55,114],[62,119],[81,124],[86,125],[0,125]],'black')
  poly([[224,77],[218,80],[207,99],[201,108],[189,110],[185,117],[168,121],[159,125],[224,125]],'black')
  poly([[15,107],[28,104],[42,106],[49,110],[53,114],[68,120],[18,122]],'black')
  for(const p of [[[0,93],[14,96],[20,104],[14,101],[9,102]],[[23,105],[41,105],[51,111],[44,109],[32,108]],[[44,113],[58,115],[65,120],[54,116]],[[186,118],[194,111],[204,110],[196,113],[193,117]],[[201,107],[211,95],[218,97],[208,102]]])poly(p,'ink')
  for(const p of [[[27,105],[39,105],[45,107]],[[47,113],[57,115]],[[188,115],[194,111],[199,111]],[[202,106],[207,98],[210,97]]])outline(p,'dark')
  poly([[32,108],[46,104],[55,104],[61,112],[64,117],[56,119]],'black')
  outline([[37,106],[46,104],[54,104],[58,108]],'dark')
  for(let x of [0,6,216,222])pine(x,108,rng(58,84),'black',rng(-4,4))
  for(let x of [12,205,212])pine(x,111,rng(34,58),'night',rng(-3,3))
  for(const [x,y] of [[15,107],[21,108],[24,109],[61,120],[66,124],[76,125],[176,124],[186,122],[191,116],[207,109]]){
   for(let i=0;i<6;i++)line(x,y,x+rng(-7,7),y-rng(3,10),'black')
   rect(x+1,y-12,1,11,'black');rect(x+1,y-13,2,4,'black')
  }
  flush('shore',null,null,{black:'shore'})
  // A motionless grey heron, folded wing back, chin drawn up, thin spearing bill.
  line(35,95,34,105,'black');line(38,95,40,105,'black')
  rect(33,104,4,1,'black');rect(39,104,4,1,'black')
  poly([[25,96],[31,91],[36,89],[40,90],[42,92],[40,96],[36,98],[32,97],[29,95]],'black')
  poly([[36,90],[41,88],[39,84],[39,80],[42,77],[47,77],[48,79],[44,80],[42,80],[42,83],[45,89],[43,93],[39,95]],'black')
  line(41,79,36,80,'black');line(41,78,37,78,'black')
  line(46,78,55,79,'black');line(46,79,53,79,'black')
  line(47,78,53,79,'honey');pixel(45,78,'honey')
  outline([[28,94],[34,91],[40,91],[36,92],[34,94]],'ink')
  outline([[43,84],[45,88],[45,90]],'stone')
  outline([[40,81],[43,78],[44,78]],'ink')
  raster=Array(14).fill(null).concat(raster.slice(0,-14))
  flush('bird',null,null,{black:'heron'})
  const light='lantern'
  const ops=[{op:'bindLight',id:light,intensity:1,unlit:'#352c40'}]
  for(const [id,attenuation] of [['haze',.075],['corona',.20],['flare',.49]]){
   ops.push({op:'bindReflection',id,source:light,receiver:'air',attenuation,projection:'spill'})
  }
  for(const [j,[id,attenuation]] of marks.entries()){
   const sky=j<2
   const b={op:'bindReflection',id,source:light,receiver:sky?'sky':'river',attenuation,projection:sky?'spill':'mirror',occludedBy:['shore','heron']}
   if(!sky)b.distortion={clock:'current',path:current([0,0,1,2,1,2,2][j],[0,0,1,4,0,6,9][j])}
   ops.push(b)
  }
  const glint={id:'waterline',source:light,receiver:'river',occludedBy:['shore','heron']}
  ops.push({op:'useMaterial',material:carried,at:[142,102],clock:'current',before:'skiff',...glint})
  // Keep the station's two rows, replacing its long train offset with a small eddy.
  ops.push({op:'set',id:glint.id,field:'distortion',value:{clock:'current',path:current(2,3)}})
  return {scene,operations:ops,protect:['heron','skiff','shore']}
}

export function lastReach() {
  const {scene,operations,protect}=reachDraft()
  return edit(scene,operations,protect,{mode:'structure'})
}
