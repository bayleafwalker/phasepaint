// Last Ferry • cut paper in a winter sound
export const ferryDrivers = [
  {id:'crossing', seconds:[8,1], offset:[0,1]},
  {id:'current', seconds:[5,3], offset:[0,1]},
  {id:'wind', seconds:[3,1], offset:[0,1]},
]

const width=160, height=80
const ink='111831', fir='17304a', sea='215571', ice='63c2bf'
const ember='f65348', amber='ffa350', lamp='fff2ac'
const count=(n,fn)=>Array.from({length:n},(_,i)=>fn(i))
const drift=x=>x.map(dx=>[dx,0])

export function ferry(){
  const layers=[]
  function plate(id,color,y,h){
    layers.push({id,color:'#'+color,kind:'plate',rect:[0,y,width,h]})
  }
  // Draw in scene coordinates, then trim each colour separation for the editor.
  function cut(id,color,draw,clock,path){
    const dots=new Set()
    function box(x,y,w=1,h=1){
      for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)
        if(i>=0&&i<width&&j>=0&&j<height)dots.add(j*width+i)
    }
    function line(x,y,a,b){
      const steps=Math.max(Math.abs(a-x),Math.abs(b-y),1)
      for(let i=0;i<=steps;i++)box(Math.round(x+(a-x)*i/steps),Math.round(y+(b-y)*i/steps))
    }
    draw(box,line)
    let l=width,t=height,r=0,b=0
    for(const p of dots){
      l=Math.min(l,p%width); r=Math.max(r,p%width)
      t=Math.min(t,Math.floor(p/width)); b=Math.max(b,Math.floor(p/width))
    }
    const w=r-l+1,h=b-t+1
    const bytes=new Uint8Array(w*h)
    for(const p of dots)bytes[(Math.floor(p/width)-t)*w+p%width-l]=255
    const mask={id,color:'#'+color,rect:[l,t,w,h],coverage:btoa(String.fromCharCode(...bytes))}
    layers.push(clock?{...mask,kind:'pose',clock,path:path.map(pair=>[...pair])}:{...mask,kind:'mask'})
  }
  function strokes(id,color,marks,clock,path){
    cut(id,color,box=>marks.forEach(mark=>box(...mark)),clock,path)
  }
  function disc(id,color,x,y,r){
    cut(id,color,box=>{
      for(let j=-r;j<=r;j++){
        const d=Math.floor(Math.sqrt(r*r-j*j+2))
        box(x-d,y+j,2*d+1); if(d>2)box(x-d-1,y+j+1,2*d+3)
      }
    })
  }
  function ripple(id,color,seed,...rect){
    layers.push({id,kind:'ripple',clock:'current',color:'#'+color,seed,poses:6,rect})
  }
  plate('midnight','17264c',0,height)
  ;['1d3a61','245277','2c6986','38869a','4ba6ac','76cbbd','bde1bb'].forEach(
    (color,i)=>plate('air-'+i,color,7+i*5,6))
  cut('stars','c9eddd',box=>{
    for(let i=1;i<44;i++)box((i*73)%157,1+(i*i*11+i*5+Math.floor(i/3))%17)
    box(61,5,1,5); box(60,7,3)
  })
  disc('aureole','69bfba',106,24,18)
  disc('halo','a5ddbf',106,24,16)
  disc('harvest-moon','ffedac',106,24,14)
  strokes('high-cloud','346789',[[0,11,26],[4,10,14],[9,9,6],[20,12,17],[42,12,6],
    [127,8,33],[137,7,11],[132,9,28],[120,10,17]])
  const breeze=drift([0,1,2,3,3,2,1,0,-1,-2,-3,-3,-2,-1])
  strokes('vapour','82d3c3',[[63,19,33],[75,18,14],[81,20,19],[58,21,15],[112,25,38],[123,24,18],[108,27,19]],'wind',breeze)
  strokes('silver-lining','ffe2a0',[[90,21,15],[103,28,30],[128,26,19],[46,25,8]])
  function ridge(id,color,points,base){
    cut(id,color,box=>{
      for(let i=1;i<points.length;i++){
        const [x,y]=points[i-1],[a,b]=points[i]
        for(let j=x;j<a;j++){
          const top=Math.round(y+(j-x)*(b-y)/(a-x))+((j*7)%11===0?1:0)
          box(j,top,1,base-top)
        }
      }
    })
  }
  ridge('pass','47879a',[[0,29],[30,25],[46,34],[69,22],[85,32],[94,29],[103,36],[120,30],[160,23]],44)
  ridge('fells','31577a',[[0,26],[17,14],[29,24],[34,21],[59,38],[76,31],[95,40],[113,35],[135,17],[160,30]],44)
  cut('snow-fields','95d4cb',(box,line)=>{
    for(const [x,y,a,b] of [[17,14,24,20],[34,21,43,27],[135,17,121,29],[69,22,78,28]]){
      line(x,y,a,b); line(x,y+1,a,y+2); line(x,y+1,a-2,y+4); line(x,y,x-5,y+4)
    }
  })
  function pine(box,x,y,h){
    box(x,y,1,h)
    for(let j=2;j<h-1;j++){
      const d=Math.floor(j*.31*(1-(j%5)*.11))
      box(x-d,y+j,2*d+1); if(d>2)box(x-d-1,y+j+1,2*d+3)
    }
  }
  cut('wooded-spit','233e60',box=>{
    for(let x=0;x<160;x++){
      const h=4+Math.floor(Math.abs(91-x)*.15)+Math.floor(2*Math.sin(x*.37)+2)
      box(x,45-h,1,h); pine(box,x,45-h-x*17%5,9)
    }
  })
  cut('village',fir,(box,line)=>{
    box(0,40,78,5)
    for(let x=1;x<62;x+=8){
      const y=34+x%3
      box(x,y,7,6); line(x-1,y,x+3,y-3); line(x+3,y-3,x+7,y)
      box(x+2,y-2,3,2)
    }
    box(28,27,4,10); box(29,23,2,4); box(30,20,1,5)
  })
  const windows=count(21,i=>[2+i*3,37+i%3,1+i%2])
  strokes('hearths',amber,[...windows,[30,29,1,2],[68,41,2],[74,42]])
  strokes('quay-lamps',lamp,[[11,39],[25,38],[43,37],[59,38],[67,40]])
  plate('sound',sea,45,35)
  plate('shallows','2a8494',45,7)
  plate('deep-water','1a3958',64,16)
  cut('shore-shadow','203f60',box=>{
    for(let i=0;i<78;i++)box(i*29%160,45+i%6,3+i%15)
  })
  cut('town-reflected','d07856',box=>{
    windows.forEach(([x],i)=>{box(x,46+i%4,2); box(x-1,51+i%5,1+i%3)})
  })
  ripple('town-glints',amber,81,12,46,24,2)
  cut('moon-road','55b8b2',box=>{
    for(let i=0;i<32;i++){
      const w=12+(i*19)%23
      box(106-Math.floor(w/2)+i%4,45+i,w)
    }
  })
  for(let i=0;i<6;i++)ripple('moon-glints-'+i,['ffe6a1','ffdc83','ffd688','ebc585','eeab73','c47f61'][i],
    615+i,96-i*2,45+i*5,21+i*4,4)
  const waves=count(66,i=>[4+i*43%141,48+i*17%31,2+i%10])
  strokes('wave-tops','429199',waves,'current',drift([0,-1,-2,-2,-1,0,1,1]))
  strokes('troughs','193351',count(51,i=>[3+i*53%139,54+i*19%25,3+i%13]),
    'current',drift([0,1,2,3,2,1,0,-1]))
  // Double-ended ferry eases to a stop at each end. Two little lifts per trip.
  const path=[0,1,2,3,4,5,6,7,8,8,7,6,5,4,3,2,1,0,-1,-2,-3,-4,-5,-6,-7,-7,-6,-5,-4,-3,-2,-1]
    .map((x,i)=>[x,[0,0,-1,-1,-1,0,0,0,1,1,1,0,0,0,0,0][i%16]])
  const boat=(id,color,draw)=>cut(id,color,draw,'crossing',path)
  boat('keel-shadow',ink,box=>{
    box(50,52,49,2); box(51,54,47,2); box(53,56,43,2); box(56,58,37)
    box(55,46,38,7); box(53,45,42); box(62,40,23,6); box(60,39,27)
    box(71,33,6,6); box(70,32,8); box(84,32,1,8); box(82,34,5)
    box(57,59,34,2); box(54,62,41); box(60,64,28); box(56,66,21); box(70,68,16)
  })
  boat('vermilion',ember,box=>{
    box(52,55,45); box(71,34,6,3); box(85,32,6,2); box(89,34,5)
    box(64,61,23); box(59,63,12); box(75,63,15); box(52,61,6); box(91,61,5)
  })
  boat('saloon',amber,box=>{
    for(let x=57;x<92;x+=4){
      box(x,47,3,4); box(x,65+x%3,3); box(x-2,69+x%4,4)
    }
    box(64,41,19,3); box(55,52,38)
  })
  boat('lamplight',lamp,box=>{
    for(let x=57;x<92;x+=4){
      box(x,47,2,2); box(x,64+x%3,2)
    }
    box(54,45,39); box(61,39,25); box(84,31); box(97,51,2); box(98,60,2)
  })
  boat('passengers',fir,box=>{
    for(const x of [59,69,76,86]){
      box(x,48,1,2); box(x-1,50,3,2)
    }
    for(let x=66;x<82;x+=4)box(x,41,1,3)
    box(73,34,2,3); box(56,57,38)
  })
  boat('steam','dbedcd',box=>{
    box(73,30,2,2); box(72,29,3,2); box(69,28,5,2); box(66,26,6,2); box(61,25,8,2)
    box(55,23,9,2); box(56,22,5); box(49,23,4); box(45,22,3)
  })
  strokes('whitecaps',ice,[[38,58,12],[44,60,9],[51,61,8],[89,62,15],[101,58,6],[81,67,7],[92,73,11],[68,70,6],[59,63,5],[76,66,7],[66,67,4]],
    'current',drift([0,1,2,2,1,0,-1,-1]))
  cut('headland',ink,box=>{
    for(let x=119;x<160;x++)box(x,79-Math.floor((x-119)*.38)-x%3,1,20)
    for(const [x,h] of [[134,19],[142,37],[155,61],[149,25]])pine(box,x,74-h,h)
  })
  cut('landing',ink,(box,line)=>{
    box(0,65,41,4)
    for(const x of [4,18,36]){box(x,61,3,19);line(x,77,x+9,68)}
    line(0,58,18,59); line(18,59,37,62); box(4,57,2,9); box(18,58,2,9)
  })
  strokes('wet-timber','427282',[[0,65,41],[4,57,2],[18,58,2],[36,61,3],[37,70,1,5]])
  strokes('traveller',ink,[[27,60,2,5],[31,60,2,5],[26,55,7,7],[27,52,5,5],[28,48,4,4],[32,57,3,5]])
  strokes('red-coat',ember,[[27,54,5,5],[26,57,7,3],[28,48,4,2],[29,47,2]])
  strokes('scarf',amber,[[27,52,5],[23,53,6],[20,52,4],[19,51,2]],'wind',[[0,0],[0,-1],[0,-1],[0,0]])
  strokes('rim-light',lamp,[[31,50],[32,50],[31,51],[32,56,1,3],[34,57],[37,61]])
  return {version:2,id:'last-ferry',width,height,layers,clocks:ferryDrivers.map(({id})=>({id})),
    events:[{id:'east-turn',clock:'crossing',start:[1,4],end:[5,16]}]}
}
