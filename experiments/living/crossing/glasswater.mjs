// Glasswater • the bird at the ferry gate. Pixel coordinates include both endpoints.
const W=160,H=96
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i))
const min=Math.min,max=Math.max,abs=Math.abs,round=Math.round
function sheet(){
  const ink=new Map()
  function dot(x,y,c){if(x>=0&&y>=0&&x<W&&y<H)ink.set(x+y*W,c)}
  function box(x,y,r,b,c){for(let j=y;j<=b;j++)for(let i=x;i<=r;i++)dot(i,j,c)}
  function line(x,y,r,b,c){
    const steps=max(abs(r-x),abs(b-y),1)
    for(let i=0;i<=steps;i++)dot(round(x+(r-x)*i/steps),round(y+(b-y)*i/steps),c)
  }
  function disk(x,y,a,b,c){
    for(let j=-b;j<=b;j++){
      const d=Math.floor(a*Math.sqrt(1-(j/b)**2))
      box(x-d,y+j,x+d,y+j,c)
    }
  }
  function layers(prefix,motion={}){
    const bands=new Map()
    for(const [k,c] of ink){
      if(!bands.has(c))bands.set(c,[])
      bands.get(c).push([k%W,Math.floor(k/W)])
    }
    return [...bands].map(([color,pts],i)=>({id:prefix+'-'+i,kind:'mask',color:'#'+color,...cut(pts),...motion}))
  }
  return {dot,box,line,disk,ink,layers}
}

function cut(pts){
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1])
  const x=min(...xs),y=min(...ys),w=max(...xs)-x+1,h=max(...ys)-y+1
  const pixels=new Uint8Array(w*h)
  for(const [i,j] of pts)pixels[i-x+(j-y)*w]=255
  return {rect:[x,y,w,h],coverage:btoa(String.fromCharCode(...pixels))}
}
const night='15162c',pine='242442',blue='334262',slate='555379',mist='866886'
const rose='c57b85',ember='fc935e',apricot='ffbc83',gold='ffe4a0',foam='fff6cb'
const lake='30516a',green='508082',jade='8fb9a2'
const wave=seq(36,i=>[-round(23*Math.cos(i*Math.PI/18)),round(Math.sin(i*Math.PI/9))])
// The bird disappears behind the two massive gate piers. Reset while entirely covered.
const fly=seq(36,i=>[i<26?36-i*4:i===26?-66:66-round((i-27)*30/9),-round(6*((i<27?i-9:i-45)/17)**2)])
export const drivers=[
  {id:'boat',seconds:[9,1],offset:[0,1]},
  {id:'flight',seconds:[3,1],offset:[1,2]},
  {id:'glint',seconds:[4,3],offset:[0,1]},
]
export function glasswater(){
  let seed=59422
  const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*n/4294967296)}
  const bg=sheet(),{dot,box,line,disk}=bg
  const layers=[{id:'air',kind:'plate',rect:[0,0,W,H],color:'#413963'}]
  // Twilight. Broken edges at band changes, a sliver of air behind the far snow.
  for(const [y,c] of [[6,slate],[12,mist],[17,rose],[22,'e88875'],[26,apricot],[32,gold]]){
    box(0,y,159,47,c)
    for(let x=0;x<W;x++)if(rnd(4)===0)dot(x,y-1,c)
  }
  for(let i=0;i<34;i++)dot(rnd(160),rnd(13),rnd(4)?rose:foam)
  disk(98,22,12,12,apricot);disk(98,22,10,10,foam)
  for(const [x,y,w] of [[25,15,28],[35,14,9],[39,16,30],[48,17,7],[79,24,16],[104,21,30],[116,20,13],[89,28,21]]){
    box(x,y,x+w,y,y>18?apricot:'e88875')
  }
  function ridge(points,base,lit){
    for(let i=1;i<points.length;i++){
      const [x,y]=points[i-1],[r,b]=points[i]
      for(let j=x;j<r;j++){
        const top=round(y+(b-y)*(j-x)/(r-x))+rnd(2)
        box(j,top,j,48,base)
        if((b>y)===(j<98))box(j,top,j,top+rnd(4),lit)
        if(rnd(4)===0)dot(j,top+4,lit)
      }
    }
  }
  ridge([[0,37],[38,20],[46,26],[56,19],[60,23],[63,22],[78,34],[89,29],[97,36],[122,24],[154,28],[160,16]],mist,apricot)
  ridge([[0,20],[39,33],[46,30],[66,38],[77,35],[96,41],[118,32],[130,33],[160,15]],slate,rose)
  for(let i=0;i<143;i++){
    const x=rnd(W),y=45-round(abs(x-89)/9)-rnd(4)
    line(x,y,x,46,blue)
    box(x-1,y+3,x+1,46,blue)
  }
  for(const [x,y,w] of [[36,33,10],[43,37,8],[110,38,10],[119,30,7],[128,35,12],[66,41,7]]){
    box(x,y,x+w,y+8,pine)
    for(let i=0;i<4;i++)box(x-2+i,y-i,x+w+2-i,y-i,pine)
    line(x-2,y,x+1,y-3,ember)
    for(let i=1;i<w;i+=3)box(x+i,y+2,x+i+1,y+3,rnd(2)?apricot:rose)
  }
  line(122,18,122,32,pine)
  for(let i=0;i<6;i++)box(122-i,22+i,122+i,22+i,pine)
  box(120,27,124,30,pine);line(122,28,122,29,gold)
  box(0,47,159,95,lake)
  for(let y=47;y<96;y++){
    const drift=rnd(7)-3
    for(let x=0;x<160;x++){
      const c=bg.ink.get(x+drift+W*(46-Math.floor((y-47)*.76)))
      if(y%3===0&&c!==pine&&c!==blue)dot(x,y,green)
      if(y%4!==0&&(c===pine||c===blue))dot(x,y,blue)
      if(abs(x-98+drift)<10+rnd(3)&&y%3!==1)dot(x,y,y<62?apricot:rose)
    }
  }
  for(let i=0;i<260;i++){
    const x=rnd(155),y=47+rnd(49)
    box(x,y,x+rnd(8),y,[lake,blue,green,slate][rnd(4)])
  }
  layers.push(...bg.layers('valley'))
  // A ferryman leans against the pole. Keep every colour on the same path.
  const boat=sheet(),shadow=sheet()
  boat.line(55,51,89,51,night)
  for(let i=0;i<5;i++)boat.box(56+i,52+i,89-i,52+i,night)
  boat.line(55,51,60,55,slate);boat.line(88,52,93,48,night)
  boat.line(61,52,87,52,'a05351');boat.line(71,51,88,51,ember)
  boat.line(84,51,84,38,night);boat.line(85,38,79,38,night)
  boat.box(80,39,80,40,night)
  boat.disk(80,44,4,5,'a05351');boat.disk(80,44,3,4,ember)
  boat.disk(80,44,2,3,gold);boat.line(80,42,80,45,foam)
  boat.line(78,40,82,40,night);boat.line(78,48,82,48,night)
  boat.line(80,49,80,50,ember);boat.line(82,53,78,53,ember)
  boat.box(63,46,68,51,night);boat.box(64,43,69,46,pine)
  boat.box(66,41,69,43,night);boat.box(68,42,69,43,apricot)
  boat.line(69,44,72,48,night);boat.line(66,44,69,45,ember)
  boat.line(67,39,60,42,night);boat.line(63,41,72,41,night);boat.line(67,39,72,41,ember)
  boat.line(70,41,76,59,night);boat.dot(72,47,apricot)
  boat.line(59,57,90,57,green);boat.line(88,56,94,56,apricot)
  for(const [k,c] of boat.ink){
    const x=k%W,y=Math.floor(k/W)
    if(y>=57||y%5===0)continue
    shadow.dot(x+((y%3)-1),114-y,[gold,foam,ember].includes(c)?ember:pine)
  }
  for(let i=0;i<11;i++)shadow.box(77+rnd(5),62+2*i,82+rnd(4),62+2*i,i%2?rose:apricot)
  layers.push(...shadow.layers('lamp-echo',{kind:'pose',clock:'boat',path:wave.map(([x,y])=>[x,-y])}))
  const paint=boat.layers('punt',{kind:'pose',clock:'boat',path:wave})
  paint.find(l=>l.color==='#'+foam).id='lamp'
  layers.push(...paint)
  // The wings fold by overlapping the shoulder and extending the primaries.
  const bird=(mirror)=>{
    const dir=mirror?-1:1
    const part=(joint,x,y,art)=>{
      const points=[]
      art.forEach((row,j)=>[...row].forEach((ch,i)=>{
        if(ch==='#')points.push([x+i+12,12+dir*(y+j)])
      }))
      return {id:joint,joint,...cut(points)}
    }
    const root=fly.map(([x,y])=>[x,y*dir,0])
    const lift=[-2,-2,-1,0,1,1,0,-1,-2]
    const wing=seq(36,i=>[0,lift[i%9]*dir,0])
    return {id:mirror?'egret-echo':'egret',kind:'articulated',clock:'flight',
      color:mirror?'#8fb9a2':'#f3ffff',rect:[68,mirror?59:31,24,25],
      joints:[{id:'breast',parent:null,pivot:[12,12],path:root},
        {id:'elbow',parent:'breast',pivot:[12,12],path:wing},
        {id:'tips',parent:'elbow',pivot:[14,10],path:wing}],
      parts:[part('breast',-8,-2,['.###','###.#..####..###','...############','.....#######']),
        part('elbow',-2,-3,['..#####','.#####','######','#####','####','###']),
        part('tips',0,-6,['......###','....####','..#######','.######','######','####'])]}
  }
  layers.push(bird(true),bird(false))
  const detail=sheet()
  detail.line(69,42,72,42,apricot);detail.dot(74,41,night)
  detail.line(85,43,91,44,pine);detail.line(78,44,82,44,'c4c6de')
  layers.push(...detail.layers('bill',{kind:'pose',clock:'flight',path:fly}))
  const surface=sheet()
  for(let i=0;i<93;i++){
    const x=27+rnd(99),y=54+rnd(34)
    if(y<61&&x<116)continue
    surface.box(x,y,x+rnd(7),y,abs(x-98)<9?gold:rnd(3)?lake:jade)
  }
  layers.push(...surface.layers('glint',{kind:'pose',clock:'glint',path:[[0,0],[1,0],[2,0],[1,0]]}))
  // Two piers hide the reset. A toothed stone arch and vines frame the valley.
  const gate=sheet()
  for(let x=0;x<W;x++){
    const d=min(x,159-x)
    if(d<27){
      gate.box(x,0,x,95,night)
      if(d>22)gate.box(x,0,x,74,d===26?'a05351':pine)
    }
    const edge=round(37-Math.sqrt(max(0,55**2-(80-x)**2))*.67)
    gate.box(x,0,x,edge,night)
    if(d>=27)gate.box(x,edge,x,edge+1,d%8?pine:slate)
    const foot=round(93-max(0,49-d)**2/55)-rnd(3)
    gate.box(x,foot,x,95,night)
    if(d<39)gate.dot(x,foot-1,slate)
  }
  for(let i=0;i<68;i++){
    const x=rnd(34),y=rnd(67)
    gate.line(x%2?155-x:4+x,y,x%2?151-x:8+x,y+1,pine)
  }
  for(const side of [-1,1]){
    const x=side<0?27:132
    for(let i=0;i<22;i++){
      const j=x-side*rnd(32),start=max(0,round(16-abs(j-x)*.6))
      const end=start+2+rnd(16)
      gate.line(j,start,j,end,night)
      for(let y=start;y<end;y+=2)gate.line(j,y,j+side,y+1,rnd(2)?night:pine)
    }
    for(let i=0;i<36;i++){
      const j=x-side*rnd(27),y=87-rnd(13)
      gate.line(j,90,j+rnd(9)-4,y,night)
      if(i%3===0)gate.dot(j,y,ember)
    }
  }
  // Uneven masonry and warm reflected edges belong to the pier, not the bird.
  for(const sign of [-1,1]){
    const x=i=>sign===1?i:159-i
    for(let i=0;i<8;i++){
      const y=4+i*9+rnd(2)
      gate.line(x(2),y+1,x(23),y,pine)
      gate.line(x(20),y,x(24),y,slate)
      gate.line(x(21),y+1,x(24),y+1,night)
      const cut=4+rnd(15)
      gate.line(x(cut),y+1,x(cut),y+6,pine)
    }
    for(const y of [26,29,69,72]){
      gate.line(x(2),y,x(28),y,pine)
      gate.line(x(16),y,x(28),y,slate)
      gate.line(x(23),y-1,x(28),y-1,'a05351')
      gate.line(x(12),y+1,x(28),y+1,night)
    }
    for(let i=0;i<11;i++){
      const j=31+rnd(18),h=1+rnd(4)
      gate.line(x(j),89,x(j+h),88-h,night)
      gate.line(x(j),89,x(j-3),86,night)
    }
  }
  // Trailing vines with spear-shaped leaves and a cluster of last berries.
  for(const [x,y,t] of [[48,16,6],[43,19,9],[120,17,7],[124,23,12],[117,13,6]]){
    gate.line(x,t,x,y,pine)
    for(let j=t;j<y;j+=3){
      const dx=j%2===0?1:-1
      gate.line(x,j,x+dx*2,j+2,pine)
      gate.dot(x+dx,j+2,blue)
    }
    gate.dot(x,y,ember)
  }
  for(const x of [18,141]){
    gate.line(x,35,x,49,night)
    gate.disk(x,45,5,7,night)
    gate.disk(x,45,4,5,'733947')
    gate.disk(x,45,2,4,ember)
    gate.line(x,43,x,46,foam)
    gate.line(x-4,41,x+4,41,pine)
    gate.line(x-4,49,x+4,49,pine)
    gate.line(x-2,50,x+2,50,'a05351')
    gate.line(x,51,x,55,night)
    gate.dot(x,56,ember)
  }
  layers.push(...gate.layers('gate'))
  return {version:2,id:'glasswater',width:W,height:H,clocks:drivers.map(({id})=>({id})),layers,
    events:[{id:'lantern-pause',clock:'boat',start:[17,36],end:[20,36]}]}
}
