// The Bells of Hestvik. Everything here runs in the authoring tool.
// The viewer receives colours, paths, geometry, clocks and a mirror plane.
export function painting(){
  let seed=846251
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const between=(a,b)=>a+(b-a)*rand()
  const pick=a=>a[Math.floor(rand()*a.length)]
  const S=40,W=1720,H=720,L=459
  const unit=v=>Math.round(v*S)
  const clocks=[['tide',257],['gloaming',1643],['clouds',5053],['birds',823],['chimney',599],
    ['boat',2341],['pennant',83],['smoke',233],['lanterns',173],['glitter',157],['bough',239]]
  const material=[],front=[],back=[]
  let groups=back,items
  function group(clock=-1,offset=0,path=[0,0]){
    items=[]
    groups.push([clock,offset,path.map(unit),items])
  }
  const styles=new Map()
  function paint(a,b=a,top=0,bottom=0,alpha=255,c=-1,offset=0){
    const row=[parseInt(a,16),parseInt(b,16),unit(top),unit(bottom),alpha,c,offset],key=row.join('/')
    if(!styles.has(key)){styles.set(key,material.length);material.push(row)}
    return styles.get(key)
  }
  const color=p=>typeof p==='string'?paint(p):p
  const wash=(hex,a)=>paint(hex,hex,0,0,a)
  const pulse=(a,b,alpha=255,offset=0,c=8)=>paint(a,b,0,0,alpha,c,offset)
  const polygon=(p,...pts)=>items.push([color(p),2,...pts.map(unit)])
  function box(p,x,y,w,h){items.push([color(p),0,unit(x),unit(y),unit(x+w),unit(y+h)])}
  function oval(p,x,y,w,h=w){items.push([color(p),1,unit(x-w),unit(y-h),unit(x+w),unit(y+h)])}
  function stroke(p,x,y,a,b,w){
    const dx=b-y,dy=x-a,d=Math.hypot(dx,dy)||1,u=dx/d*w*.5,v=dy/d*w*.5
    polygon(p,x+u,y+v,a+u,b+v,a-u,b-v,x-u,y-v)
  }
  function line(p,w,...pts){
    for(let i=2;i<pts.length;i+=2)stroke(p,pts[i-2],pts[i-1],pts[i],pts[i+1],w)
  }
  group()
  box(paint('252051','9b6094',0,174),-70,0,W+140,181)
  box(paint('9b6094','ff9c77',174,292),-70,174,W+140,119)
  box(paint('ff9c77','ffe099',292,425),-70,292,W+140,178)
  for(let i=0;i<118;i++){
    const x=rand()*W,y=rand()*170,r=between(.28,.92)
    oval(pulse('9f8ac3','fff5cc',pick([100,180,210]),i%13*105,1),x,y,r)
    if(i%17===0){box('f5dcc3',x-.28,y-2.6,.56,5.2);box('eed5c0',x-2.5,y-.23,5,.46)}
  }
  const sunX=926,sunY=321
  for(let i=10;i>=1;i--){
    const r=60+i*21
    oval(wash('ffcb73',9+Math.floor((10-i)*4.3)),sunX,sunY,r*1.35,r)
  }
  oval(wash('ffe79d',100),sunX,sunY,60)
  oval(pulse('ffe79a','fffacf',255,0,1),sunX,sunY,57.5)
  // Clouds are overlapping strips of differently lit vapour.
  function cloud(x,y,w,h,n){
    group(2,n*477,[0,0,40,1,71,0,40,-1])
    const parts=[]
    for(let i=0;i<16;i++){
      const u=rand()
      parts.push([x+w*u,y,w*between(.05,.21),h*between(.15,1)*Math.sin(Math.PI*u)])
    }
    const hot=y>220?'ffd392':'f5958d'
    for(const [a,b,r,s] of parts)oval(hot,a,b+1.55,r,s+.1)
    for(const [a,b,r,s] of parts)oval(y>220?'e78378':'875180',a,b,r,s+.1)
    for(let k=0;k<8;k++)box(wash(hot,170),x+w*rand(),y+between(.1,h+3),w*between(.05,.32),between(.3,1.3))
  }
  ;[[24,95,320,31],[245,195,330,24],[586,111,270,21],[810,127,119,5],
    [370,244,326,14],[726,296,145,3.8],[953,269,290,13],[835,343,294,3.8],
    [1233,87,492,41],[1155,160,301,17],[970,197,158,8],[1100,215,284,12]].forEach((a,i)=>cloud(...a,i))
  group()
  function jagged(points,r){
    const out=[points[0],points[1]]
    for(let i=2;i<points.length;i+=2){
      const x=points[i-2],y=points[i-1],u=points[i],v=points[i+1]
      const count=Math.ceil(Math.abs(x-u)/8)
      for(let j=1;j<count;j++){
        const s=j/count
        out.push(x+s*(u-x),y+s*(v-y)+between(-r,r))
      }
      out.push(u,v)
    }
    for(let i=0;i<out.length-2;i+=104){
      const pts=out.slice(i,i+106)
      polygon(ridge,...pts,pts.at(-2),L,pts[0],L)
    }
  }
  let ridge=paint('cc7680','ffbd7d',300,440)
  jagged([-50,368,540,356,700,322,779,346,816,329,884,363,927,398,956,372,1019,346,
    1073,357,1115,332,1365,358,1765,280],3)
  // Knife-edged valleys and the violet-blue twilight face of each peak.
  function peak(x,y,w,dir,dark,face,light,snow){
    const a=dir*w,h=L-y
    const px=u=>x+a*u,py=u=>y+h*u
    const shape=(c,...p)=>polygon(c,...p.map((v,i)=>i%2?py(v):px(v)))
    const ridge=[-1,1,-.77,.67,-.65,.63,-.52,.41,-.43,.43,-.29,.21,-.19,.18,-.08,.04,0,0,
      .16,.23,.19,.21,.33,.41,.42,.46,.59,.65,.66,.64,.94,.88,1,1]
    shape(dark,...ridge)
    shape(face,0,0,.16,.23,.19,.21,.33,.41,.42,.46,.59,.65,.66,.64,.94,.88,1,1,
      .36,1,.14,.67,.2,.71,.12,.43,.11,.5,.04,.29,.02,.4,-.01,.22)
    shape(light,0,0,.16,.23,.19,.21,.33,.41,.42,.46,.59,.65,.33,.51,.22,.33,
      .24,.44,.12,.31,.16,.35,.052,.23,.05,.16,.019,.19)
    shape(snow,0,0,.159,.229,.101,.19,.095,.216,.047,.124,.027,.145,.007,.063,-.043,.121,
      -.035,.088,-.134,.183,-.108,.122,-.192,.18,-.08,.04)
    shape(snow,.191,.21,.259,.31,.21,.27,.198,.32,.184,.259,.17,.256,.153,.29,.16,.23)
    shape(light,-.29,.21,-.24,.39,-.27,.35,-.29,.32,-.35,.49,-.337,.38,-.39,.45,-.36,.346)
    shape(face,-.52,.41,-.41,.63,-.45,.59,-.41,.73,-.528,.48,-.62,.65,-.593,.57)
    for(let i=0;i<53;i++){
      const u=between(-.57,.54),v=Math.abs(u)*1.19+between(.08,.27),d=between(.02,.15)
      if(v+d>.95)continue
      const k=u<0?-.64:.66
      shape(pick([face,light,face,dark]),u,v,u+k*d,v+d,u+k*d*.9-.009,v+d*.83)
    }
  }
  const far=[paint('925783','d8908b',270,450),'c77b87','fca17f','ffcf96']
  const mid=[paint('514274','937399',170,450),'8a5e8a','d97c81','ffb584']
  peak(691,272,236,1,...far)
  peak(1118,266,244,-1,...far)
  peak(413,188,362,1,...mid)
  peak(588,260,259,1,...mid)
  peak(1338,159,425,-1,...mid)
  peak(1537,228,394,-1,...mid)
  peak(135,99,472,1,paint('2c3060','605080',180,459),'5c4777','945374','e18689')
  ridge=paint('393364','73658c',312,450)
  jagged([-50,283,150,238,238,302,306,330,372,358,435,382,480,376,562,398,654,411,695,431,795,456],4)
  jagged([1015,455,1087,424,1182,390,1275,365,1367,342,1534,291,1572,275,1666,200,1765,230],5)
  ridge=paint('28294d','504467',319,456)
  jagged([-55,313,145,353,245,368,311,392,390,426,505,442,628,459],3)
  jagged([1352,458,1436,393,1512,360,1592,301,1655,318,1746,266],4)
  function pine(x,y,h,col){
    box(col,x-h*.012,y-h,h*.024,h)
    for(let j=0;j<4;j++){
      const r=h*(.084+j*.036)
      polygon(col,x,y-h*(1-j*.17),x-r,y-h*(.65-j*.19),x,y-h*(.69-j*.19),x+r,y-h*(.65-j*.19))
    }
  }
  for(let i=0;i<180;i++){
    const x=rand()*630
    pine(x,Math.min(L,350+127*x/630+between(-4,12)),between(9,53)*(1-x/860),'393359')
  }
  for(let i=0;i<130;i++){
    const x=1440+rand()*297
    pine(x,405-(x-1440)*.32+between(0,20),between(16,65),'272746')
  }
  // Firelight caught on the headland.
  polygon('30233f',913,L,991,440,1080,426,1210,402,1315,380,1488,396,1611,365,1760,351,1760,L)
  polygon('613550',948,L,1186,406,1355,377,1488,399,1554,388,1491,427,1341,426,1211,441)
  polygon('332547',1129,438,1145,399,1239,373,1318,358,1420,391,1550,392,1670,350,1750,338,1750,453)
  for(let i=0;i<94;i++){
    const x=1143+rand()*590
    pine(x,414-38*Math.sin((x-1143)*.008),between(25,62),pick(['332547','3b2a49','432948']))
  }
  function smoke(x,y,i){
    group(i%2===0?4:7,22*i,[0,0,-.55,-.4,-.79,.02,-.5,.4])
    for(let j=0;j<13;j++){
      const d=j*j*.19,k=(j+1)*(j+1)*.19,w=.66+j*.37
      const u=x-d,v=y-j*2.65
      polygon(wash('ffd593',60-j*4),u-w,v,u+w,v,x-k+w+.52,v-2.65,x-k-w-.52,v-2.65)
    }
    group()
  }
  let chimneys=0
  function cabin(x,y,w,h,roof,lit=true){
    const a=w*.39,r=w*.23
    const wall=pick(['713442','973739','934539','593451'])
    box(wall,x,y-h,w,h)
    polygon('e57248',x,y,x,y-h,x+a*.5,y-h-r,x+a,y-h,x+a,y)
    for(let i=1;i<13;i++)box(wash('281c38',47),x+w*i/13,y-h,w*.01,h)
    box('f39057',x,y-h,.7,h)
    box('341e3c',x+a-.5,y-h,.7,h)
    box(wash('d7876d',120),x+a,y-h*.86,w-a,.55)
    polygon(roof,x+a*.5,y-h-r,x+w-a*.5,y-h-r,x+w+1,y-h+1,x+a-1,y-h+1)
    line('ffbe78',1.25,x-1,y-h+1,x+a*.5,y-h-r,x+w-a*.5,y-h-r)
    const capY=y-h-r-3,cx=x+w*.735
    box('40213e',x+w*.7,capY,w*.07,r*.8+3)
    box('2c1e39',x+w*.691,capY,w*.092,1.1)
    box('d98355',x+w*.691,capY,w*.092,.25)
    if(lit&&chimneys++%3===1)smoke(cx,capY,chimneys)
    box('50233a',x+a*.27,y-h*.96,a*.46,1)
    oval('742d39',x+a*.5,y-h*.9,w*.049,w*.051)
    oval(lit?'ffcc78':'30203e',x+a*.5,y-h*.9,w*.031,w*.033)
    line('9a4037',.38,x,y-h,x+a,y-h)
    for(let i=0;i<4;i++){
      const u=x+a*.5+(w-a)*i/4
      line('4c2b49',.38,u,y-h-r+.7,u+a*.5,y-h+.23)
    }
    box('50233a',x+a*.35,y-h*.51,a*.28,h*.51)
    for(let j=0;j<3;j++){
      const u=x+w*(.47+.175*j),v=y-h*.71,b=w*.084
      box('281f39',u-1,v-1,b+2,h*.45)
      if(lit){
        const c=pulse('ffab49','fff3a1',255,pick([0,24,90,120]))
        box(c,u,v,b,h*.39);box(wall,u+b*.42,v,b*.15,h*.39)
        box(wall,u,v+h*.145,b,h*.05)
        if(j===1&&w>38){
          oval('6d343b',u+b*.26,v+h*.22,b*.131)
          polygon('6d343b',u+b*.25,v+h*.226,u+b*.04,v+h*.39,u+b*.46,v+h*.39)
        }
        box('cf7350',u-1,v+h*.44,b+2,.55)
      }
    }
    box('35233b',x-1,y-1,w+2,2)
  }
  for(let i=0;i<16;i++){
    const x=1000+i*40+rand()*18
    cabin(x,450-Math.min(63,(x-1000)*.20)+Math.max(0,(x-1290)*.104),between(21,46),between(11,24),'382341',i%3!==0)
  }
  // Timber chapel with bell arches, shingles, copper spire and clock face.
  const spire=1323
  box('522743',spire-16,322,32,63)
  box('df7346',spire-16,321,11,63)
  box('261f39',spire-19,312,38,10)
  box('f1a662',spire-19,312,38,1.4)
  polygon('2e2043',spire-20,312,spire-10,294,spire,238,spire+10,294,spire+20,312)
  polygon('bb6261',spire-20,312,spire-10,294,spire,238,spire-4,294,spire-6,312)
  line('251d3d',1.6,spire,248,spire,228)
  line('ffa054',1,spire,229,spire+14,232,spire,234)
  oval('ffb26a',spire,244,2)
  for(const x of [spire-13,spire-3,spire+7]){
    oval('211a37',x+2.7,332,3.3,5)
    box('211a37',x-.6,332,6.6,10)
    oval('f5ad65',x+2.7,332,1.95,3)
    box('ffae5d',x+1,332,3.6,8.5)
  }
  line('ffa05a',1,spire-16,345,spire+16,345)
  oval('251931',spire+5,355,8)
  oval('ffcc7a',spire+5,355,6)
  line('56313c',1,spire+3,350,spire+5,355,spire+9,355)
  cabin(1292,397,70,17,'34213e')
  for(let i=0;i<11;i++)cabin(1094+i*49,447-9*Math.sin(i*.48),between(29,53),between(17,26),'35203a',i%4!==1)
  box('241c37',1030,446,570,13)
  for(let i=0;i<130;i++)box(pick(['4a2d49','6b3645','311e39']),between(1007,1621),between(445,456),between(4,17),between(.5,2))
  group(6,0,[0,0,0,.7,0,-.7])
  polygon('ffae54',1324,230,1338,232,1324,234)
  group()
  line('231b32',2,901,455,1060,455)
  for(let i=0;i<8;i++)box('231b32',903+i*17,455,2.4,4)
  box('231b32',914,431,2,24)
  oval(wash('ff9229',53),915,431,11)
  oval('ffe788',915,431,2.5)
  // A pair of lateen sails against the brightest water.
  group(5,0,[0,0,38,-1,68,0,31,1])
  polygon('331d38',620,448,739,448,714,458,638,458)
  polygon('ca5c42',622,448,739,448,730,451,634,451)
  line('3a1e35',2.2,675,451,675,331)
  polygon('9c3142',672,344,672,440,609,443,638,409)
  polygon('da4c37',670,349,636,414,614,438,669,431)
  polygon('ffc275',679,352,730,438,681,433)
  polygon('ffdf98',681,359,725,433,718,430)
  for(let i=0;i<5;i++)line('eb7750',.7,672,354+i*16,671-(i+1)*11,367+i*16)
  line('552335',.8,675,335,609,443,675,450,730,438,675,337)
  polygon('f07643',675,331,701,335,675,339)
  box('311932',693,439,20,9)
  box('eb9a46',695,441,5,4)
  oval('1c1931',650,434,2.6)
  polygon('28132e',647,437,653,437,655,448,645,448)
  stroke('261633',652,439,659,444,2)
  for(let i=0;i<9;i++){
    const x=526+rand()*244,y=191+rand()*78,w=between(4,10)
    group(3,3*i,[0,0,44,-13,75,-10,42,2])
    line('642f51',1.1,x-w,y-w*.24,x-w*.43,y-w*.23,x,y+1,x+w*.52,y-w*.42,x+w,y-w*.4)
  }
  groups=front
  group()
  box(paint('442c61','182446',L,720,128),0,L,W,H-L)
  box(paint('e47874','755b99',L,L+220,46),0,L,W,H-L)
  for(let i=0;i<8;i++){
    group(0,32*i,[0,0,9,0,13,0,4,0])
    for(let j=0;j<90;j++){
      const y=between(L,H),s=(y-L)/260
      const w=between(1,38)*(.5+s)
      const c=pick(['533767','2b274d','f7aa84','b47a9d'])
      box(wash(c,pick([54,85,107,130])),rand()*W,y,w,between(.35,1+s*1.3))
    }
  }
  for(let i=0;i<10;i++){
    group(9,i*15,[0,0,4,-.4,-5,1])
    const p=pulse('ce6458','fff497',236,i*14,9)
    for(let j=0;j<17;j++){
      const u=rand(),v=between(-.7,.7)
      const x=sunX+v*(50+u*150),y=L+u*235
      box(p,x,y,between(1,17)*(1+u),between(.35,1.42))
    }
  }
  group()
  // Dark broken basalt and shore pines frame the warm centre.
  polygon('161632',-15,470,113,502,223,555,324,580,382,619,489,640,548,690,732,720,-15,740)
  polygon('17172f',1150,720,1264,695,1326,669,1477,654,1562,608,1662,571,1740,535,1740,730)
  for(let i=0;i<53;i++){
    const x=rand()*520, y=489+x*.38+between(-15,36),w=between(17,64)
    polygon('241c3d',x-w,y+26,x-w*.4,y,x+w*.42,y-6,x+w,y+32)
    line('844052',1.75,x-w*.4,y,x+w*.42,y-6,x+w*.57,y-1)
  }
  function fir(x,y,h,col){
    const tx=x-h*.043
    polygon(col,x-h*.026,y,tx-h*.004,y-h,tx+h*.002,y-h,x+h*.023,y)
    polygon(col,tx,y-h,tx-h*.078,y-h*.33,x,y-h*.27,tx+h*.12,y-h*.33)
    for(let i=0;i<21;i++){
      const f=i/22,a=tx+f*(x-tx),b=y-h+f*h*.89
      const span=h*(.039+.175*f)*between(.68,1.12)
      for(const d of [-1,1]){
        const endX=a+d*span*between(.78,1.15),endY=b+span*between(.22,.62)
        const shade=d>0?'5b304b':'352447'
        polygon(col,a,b-span*.35,endX,endY,a,b+span*.43)
        line(shade,h*.0025,a,b-span*.28,endX,endY)
        for(let j=0;j<9;j++){
          const frac=(j+rand())/9
          const u=a+(endX-a)*frac,v=b+(endY-b)*frac
          const len=span*between(.105,.44)
          polygon(col,u-len*.28,v-len*.30,u+len*d*.97,v+len,u+len*.27,v-len*.43)
        }
      }
    }
  }
  for(let i=0;i<19;i++){
    const x=rand()*352
    pine(x,560+x*.23,between(87,223),pick(['282045','181731','39244b']))
  }
  group(10,0,[0,0,1.4,0,.2,0,-1,0])
  fir(110,653,611,'15172f')
  fir(268,635,359,'18152e')
  fir(409,682,208,'17172e')
  group(10,93,[0,0,1,0,0,0,-1,0])
  fir(1694,630,435,'17162f')
  fir(1577,679,283,'19172e')
  group()
  for(const [x,y,w] of [[510,607,55],[543,613,18],[1362,607,76],[1414,612,38],[1468,590,18]]){
    polygon('241c3c',x-w*.5,y,x-w*.3,y-w*.12,x+w*.2,y-w*.16,x+w*.5,y)
    line('e47d67',1,x-w*.46,y-1,x-w*.3,y-w*.12,x+w*.2,y-w*.16)
    box('52294c',x-w*.58,y,w*1.45,2)
  }
  return new TextEncoder().encode('PN01'+JSON.stringify(['The Bells of Hestvik',unit(W),unit(H),24,clocks,material,back,[unit(L),0,unit(5),unit(1.37)],front]))
}
