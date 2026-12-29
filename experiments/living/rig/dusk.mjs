import {encode,linked,project} from './model.mjs'

function mask(rect,paint){
  const [x,y,w,h]=rect, bytes=new Uint8Array(w*h)
  for(let i=0;i<bytes.length;i++) if(paint(i%w+x,y+Math.floor(i/w))) bytes[i]=255
  return {rect,coverage:encode(bytes)}
}

export function dusk(){
  const layers=[]
  const plate=(id,color,rect)=>layers.push({id,color,kind:'plate',rect})
  const ink=(id,color,rect,paint)=>layers.push({id,color,kind:'mask',...mask(rect,paint)})
  plate('sky','#786899',[0,0,128,80])
  plate('dusk','#be8199',[0,12,128,68])
  plate('glow','#f2a58b',[0,23,128,57])
  plate('horizon','#ffcd98',[0,32,128,48])
  ink('moon','#fff2c2',[78,6,36,36],(x,y)=>(x-96)**2+(y-24)**2<=17**2)
  ink('clouds','#fac3a0',[0,0,128,40],(x,y)=>
    (y===18&&x>102)||(y===16&&x>111)||(y===26&&x>67&&x<87)||(y===28&&x>58&&x<79))
  ink('stars','#fff2c2',[0,0,128,20],(x,y)=>(x*37+y*13)%197===0)
  ink('ridge','#8b6684',[0,20,128,20],(x,y)=>y>=34+3*Math.sin(x/11)+2*Math.cos(x/5))
  ink('pines','#473e63',[0,23,128,17],(x,y)=>y>=38-(x%4===0?1:0)-
    Math.floor(Math.max(0,Math.abs(x-78)-28)/6)*(1+Math.cos(x*1.6)*0.4))
  plate('water','#524d79',[0,40,128,40])
  plate('deep','#363b60',[0,58,128,22])
  ink('wake','#ae7997',[0,40,128,40],(x,y)=>y%3===1&&(x+13*y)%51<16)
  ink('moonlight','#ffbc91',[71,40,49,40],(x,y)=>y%2===0&&Math.abs(x-96+Math.round(4*Math.sin(y)))<16-(y-40)/4&&(x+7*y)%17>2)
  const branch={id:'willow',kind:'articulated',clock:'wind',color:'#211f39',rect:[0,0,72,40],
    joints:[
      {id:'bough',parent:null,pivot:[12,10],path:[0,0,1,2,2,1,0,0,-1,-2,-2,-1].map(y=>[0,y,0])},
      {id:'lamp',parent:'bough',pivot:[51,11],path:Array.from({length:12},(_,i)=>i===4?[3,3,0]:[0,0,0])}
    ],
    parts:[
      {id:'wood',joint:'bough',...mask([0,2,66,21],(x,y)=>{
        const line=7+Math.floor(x/10)+Math.round(1.7*Math.sin(x/10))
        return y>=line-2&&y<=line+Math.max(1,6-Math.floor(x/6))||
          x<26&&y>=10&&y<=20-Math.floor(x/2)||x>20&&x<41&&Math.abs(y-21+x/2)<1.5||
          x>43&&x<62&&Math.abs(y-34+x/2)<1.2
      })},
      {id:'leaves',joint:'bough',...mask([0,1,68,31],(x,y)=>
        (x<18||x>23&&x<37||x>=59&&x<65)&&y>=10&&y<20+7*Math.cos(x*.7)&&
        (x%5===0||x%5===1&&y%4<2||x%5===4&&y%4>=2))},
      {id:'lantern',joint:'lamp',...mask([41,11,21,27],(x,y)=>{
        const d=Math.abs(x-51)
        return y<=18&&d===0||y>=18&&y<=21&&d<=2+(y-18)*2||
          y>21&&y<=31&&(d===6||d===2||d<6&&(y===23||y===30))||
          y===32&&d<=8||y===33&&d<=5||y>=34&&y<=36&&d===0
      })}
    ]}
  const link={source:'willow',target:'echo',mode:'reflection',color:'#292843',dx:0,dy:40}
  layers.push(linked(branch,link),branch)
  ink('rushes','#211f39',[0,49,128,31],(x,y)=>y>76+4*Math.sin(x/20)-
    Math.max(0,Math.abs(x-72)-39)*(.45+.35*Math.cos(x+y/6)))
  return project({rig:1,scene:{version:2,id:'evening-bell',width:128,height:80,clocks:[{id:'wind'}],layers,events:[]},links:[link]})
}
