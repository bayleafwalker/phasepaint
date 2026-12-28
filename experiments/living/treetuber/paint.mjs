// An ABGR pixel plate. All geometry is in portrait space, including the perches.
export const W=384,H=288
const {round,floor,sin,cos,min,max,sqrt,abs}=Math
function seed(n){
  return ()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)
}
function rgb(s){
  const n=parseInt(s,16)
  return (0xff000000|(n&255)<<16|n&65280|n>>16)>>>0
}
const ramp=s=>s.split(' ').map(rgb)
function mix(a,b,t){
  t=min(1,max(0,t))
  return (0xff000000|round((a&255)*(1-t)+(b&255)*t)|
    round((a>>8&255)*(1-t)+(b>>8&255)*t)<<8|
    round((a>>16&255)*(1-t)+(b>>16&255)*t)<<16)>>>0
}
const seasons=[
  ramp('102438 153648 174854 1e5d59 287462 47905e 76aa64 abc565 d9db75 ffee9a'),
  ramp('251e37 402341 692f40 90353c b54b32 d6662d ef8c38 ffb748 ffd96c fff3ab'),
  ramp('192137 252840 343951 41516d 50657d 678199 819eb4 abc6d5 cde2eb ffead1')
]
const bark=ramp('161a30 262034 402839 633641 874944 b56349 e08c58 ffb967')
const snow=rgb('fff1da'),gold=rgb('ffdd7c')
function palette(mood){
  const i=mood<.5?0:1
  return seasons[i].map((c,k)=>mix(c,seasons[i+1][k],2*mood-i))
}

export function paint(p,{overlay=false,water=true,effects=true,cycle}={}){
  const a=new Uint32Array(W*H), leaves=palette(p.mood)
  const {wind:t,voice:v}=p
  function dot(x,y,c){
    x=round(x);y=round(y)
    if(x>=0&&x<W&&y>=0&&y<H)a[y*W+x]=c
  }
  function bar(x,y,w,c){
    x=round(x);y=round(y)
    if(y>=0&&y<H&&x<W&&x+w>0)a.fill(c,y*W+max(0,x),y*W+min(W,x+round(w)))
  }
  function oval(x,y,w,h,c){
    for(let i=-floor(h);i<=h;i++){
      const d=round(w*sqrt(1-i*i/(h*h)))
      bar(x-d,y+i,d*2+1,c)
    }
  }
  function line(x,y,X,Y,c){
    const n=max(1,Math.ceil(max(abs(X-x),abs(Y-y))))
    for(let i=0;i<=n;i++)dot(x+(X-x)*i/n,y+(Y-y)*i/n,c)
  }
  const lake=218
  function landscape(){
    const rng=seed(57)
    const sky=ramp('272948 514369 925a7c e5897c ffba83 ffd99a')
    for(let y=0;y<lake;y++){
      const f=min(4.99,y/33),k=floor(f)
      const row=mix(sky[k],sky[k+1],f-k)
      for(let x=0;x<W;x++){
        const d=sqrt((x-39)**2+(y-136)**2)
        a[y*W+x]=mix(row,gold,max(0,12-floor(d/10))*.045)
      }
    }
    for(let i=0;i<110;i++){
      const x=rng()*W,y=rng()*96
      dot(x,y,mix(a[floor(y)*W+floor(x)],snow,rng()*.65))
    }
    oval(39,136,20,20,rgb('fff6c1'))
    for(let i=0;i<36;i++){
      const x=rng()*440-35,y=55+rng()*110
      for(let j=0;j<12;j++){
        const yy=floor(y+rng()*6)
        bar(x+rng()*50,yy,5+rng()*60,mix(a[yy*W+max(0,floor(x))],j<8?rgb('c06c78'):gold,.36))
      }
    }
    for(let k=0;k<4;k++){
      const shade=ramp('b06b7d 80587a 524968 2a3653')[k]
      let noise=0
      for(let x=0;x<W;x++){
        noise=noise*.91+2*rng()-1
        const base=158+16*k
        const y0=round(base+noise+sin(x*.037+k*7)*6+cos(x*.089+k)*2-
          (1-x/W)*6-max(0,x-285)*.22+sin(x*.013+k*4)*10)
        const tree=k>1?rng()**3*(k===3?19:8):0
        for(let y=y0-floor(tree);y<lake;y++){
          const c=mix(shade,k===3?rgb('36546a'):rgb('ffc3a0'),(y-base+4)/44)
          if(y<y0)bar(x-floor((y-y0+tree)*.18),y,1+floor((y-y0+tree)*.36*rng()),c)
          else dot(x,y,c)
        }
      }
    }
    for(let y=lake;y<H;y++)bar(0,y,W,mix(rgb('986280'),rgb('132f4a'),(y-lake)/62))
  }
  if(!overlay)landscape()

  // Every branch and twig shares the same continuous deformation at its joints.
  function pose(x,y){
    const u=max(0,(169-y)/140)
    return [x+u*(19*p.yaw+9*p.tilt+(x-192)*.021*p.breath),
      y+u*((x-190)*.105*p.tilt-3*p.breath)]
  }
  function limb(points,id){
    const rng=seed(id+399)
    const path=points.map(([x,y,r])=>[...pose(x,y),r])
    const samples=[]
    for(let j=1;j<path.length;j++){
      const b=path[j-1],c=path[j],d=path[j+1]||c,e=path[j-2]||b
      const n=Math.ceil(Math.hypot(c[0]-b[0],c[1]-b[1])*1.6)
      for(let i=0;i<n;i++){
        const f=i/n
        samples.push(b.map((z,k)=>z+.5*f*(c[k]-e[k]+f*(2*e[k]-5*z+4*c[k]-d[k]+f*(3*(z-c[k])+d[k]-e[k])))))
      }
    }
    samples.push(path.at(-1))
    for(const [x,y,r] of samples)oval(x,y,r+.85,r+.85,bark[0])
    // Broken longitudinal flutes run along the grain.
    const grooves=Array.from({length:18},()=>[rng()*20,rng()*.08,rng()*.5])
    for(let j=0;j<samples.length;j++){
      const [x,y,r]=samples[j],prev=samples[max(0,j-2)],next=samples[min(samples.length-1,j+2)]
      if(r<.55)continue
      const dx=next[0]-prev[0],dy=next[1]-prev[1],l=Math.hypot(dx,dy)||1
      for(let h=-r;h<=r;h+=.65){
        const q=h/r, g=(q+1)*6+1+sin(j*.052+id)*.86+sin(j*.013)*.7
        const [phase,freq,depth]=grooves[floor(g)]
        const lit=.5+.5*(dy*.92-dx*.4)/l*q
        const ridge=g-floor(g)+sin(j*freq+phase)*.24
        const shade=1+floor(lit*4.7+sin(phase+j*.03)*.9+(ridge<depth?-1:ridge>.88?.9:0))
        dot(x-dy*h/l,y+dx*h/l,bark[min(7,max(1,shade))])
      }
    }
  }
  const limbs=[
    [[188,147,10],[212,121,8],[220,90,6],[216,60,3],[205,40,.4]],
    [[216,104,6],[242,86,5],[255,62,3],[270,67,.4]],
    [[202,132,9],[237,117,6],[265,110,5],[293,86,3],[316,98,.4]],
    [[267,108,3],[300,106,2],[320,112,.3]],
    [[177,117,8],[146,92,6],[118,83,4],[97,61,.4]],
    [[153,96,6],[126,100,4],[97,90,3],[74,94,.3]],
    [[190,130,7],[162,127,5],[128,118,3],[109,124,1],[93,120,.2]],
    [[177,110,7],[173,77,5],[143,55,3],[116,51,.4]],
    [[172,83,4],[190,53,3],[187,43,.5]],
    [[189,151,7],[224,146,4],[253,135,2],[263,114,.3]],
    [[213,147,3],[240,152,1],[250,150,.2]],
    [[175,128,4],[151,140,2],[139,138,.2]]
  ]
  const groups=[
    [150,80,40,61,1],[226,81,39,62,0],[103,91,36,81,1],[270,97,46,74,1],
    [192,46,58,66,2],[132,50,53,78,3],[248,59,48,75,3],[303,87,38,86,2],
    [85,86,28,101,4],[164,36,39,50,5],[207,45,36,57,4],
    [117,68,31,76,5],[269,74,27,54,4],[164,79,22,31,4]
  ]
  const bare=min(1,max(0,(p.mood-.56)/.44))
  const stems=[[146,92],[220,90],[97,90],[265,110],[190,53],[143,55],[255,62],
    [293,86],[74,94],[143,55],[205,66],[118,83],[265,110],[173,77]]
  const tips=[]
  function crown([cx,cy,w,length,level],id){
    const [ax,ay]=pose(...stems[id])
    const rng=seed(385+id*7999)
    const count=floor(w*.62)
    for(let i=0;i<count;i++){
      const u=i/count*2-1
      const x=cx+w*u,y=cy+u*u*16+6*sin(8*u+id)+rng()*8
      const [X,Y]=pose(x,y)
      const len=min(204-Y,(.43+.58*rng())*length*(1+.18*sin(u*7+id)))
      const side=u*7+3*sin(i), phase=rng()*6, tone=rng()*2.6
      const rank=rng()
      const grain=seed(6789*id+745611*i)
      const junction=.38+.2*(i%4)/3
      const mx=ax+(X-ax)*junction,my=ay+(Y-ay)*junction-6
      const h=len*(.13+.34*rank)
      if(rank<bare){
        if(i%3!==1){
          line(ax,ay,mx,my,bark[1])
          line(mx,my,X,Y+5,bark[1])
          line(X,Y+5,X+side,Y+h,bark[2])
          if(i%3===0)line(mx,my-1,X,Y+4,leaves[4])
        }
        tips.push(null)
        continue
      }
      const light=level+tone-1.6*u
      const pos=(f)=>[X+side*sin(f*2.7)+f*(6*p.sway+2.7*sin(t*1.1+phase+f*3)+2*sin(t*.71+x*.035))+sin(f*9+phase)*1.5,Y+len*f]
      let [lx,ly]=[X,Y]
      for(let j=0;j<=len;j+=2){
        const f=j/len,[xx,yy]=pos(f)
        const glow=effects?max(0,1-abs(p.shimmer*1.35-.13-f-.06*sin(phase))*9)*p.glow:0
        const k=min(9,max(1,floor(light+1.4-3*f+sin(phase+f*11)*.85+glow*6)))
        const radius=(1-f)**2*(5+tone)*min(1,.15+j/6)+.4
        line(lx,ly,xx,yy,leaves[max(0,k-2)])
        bar(xx-radius,yy,radius*2+1,leaves[max(0,k-1)])
        bar(xx-radius,yy+1,radius*2+1,leaves[max(0,k-2)])
        for(let b=0;b<3;b++){
          const s=b%2?1:-1, dx=s*(radius*grain()+1),h=grain()*3+1
          const c=leaves[min(9,max(0,k+(s<0?1:-1)+floor(grain()*2)-1))]
          line(xx+dx*.5,yy,xx+dx+s,yy+h,c)
          dot(xx+dx,yy+h+1,c)
        }
        lx=xx;ly=yy
      }
      tips.push([lx,ly])
    }
  }
  groups.slice(0,4).forEach(crown)
  limbs.forEach(limb)
  ;[
    [[178,199,13],[156,208,8],[135,210,4],[120,219,.6]],
    [[183,202,15],[211,206,10],[227,215,5],[251,218,1]],
    [[177,202,14],[162,214,9],[141,219,1]],
    [[181,203,17],[193,188,16],[199,175,15],[198,151,12],[177,119,10],[184,90,6],[205,66,2],[209,48,.5]],
    [[161,215,6],[180,193,10],[186,179,8],[183,154,6],[192,137,2],[208,124,.5]],
    [[180,217,5],[193,199,8],[194,185,4],[209,155,.6]],
    [[215,218,4],[204,206,7],[200,192,3],[203,175,.4]]
  ].forEach((path,i)=>limb(path,60+i))
  for(let i=4;i<groups.length;i++)crown(groups[i],i)
  // Flower clusters open from the sunlit bank towards the far limb.
  const flowers=[[84,107],[107,81],[117,91],[139,61],[155,104],[159,56],[186,47],[212,70],[238,89],[265,101],[286,81],[302,119],[317,109]]
  flowers.forEach(([x,y],i)=>{
    const [X,Y]=pose(x,y)
    for(let j=0;j<4;j++){
      const r=min(1,(p.bloom*15-i-j*.39)*(1-bare))
      if(r<=0)continue
      const xx=X+sin(j*4+i)*5,yy=Y+j*3
      oval(xx,yy,r*3,r*2,rgb('b94e66'))
      oval(xx,yy-1,r*2,r*2,rgb('ffaba1'))
      dot(xx-1,yy-2,snow);dot(xx,yy-1,gold)
    }
  })
  if(effects&&p.drop<1&&tips.length){
    const rng=seed(98)
    for(let i=0;i<24;i++){
      const tip=tips[floor(rng()*tips.length)]
      const f=p.drop*1.35-rng()*.35
      if(!tip)continue
      const [x,y]=tip
      const xx=x+f*16+sin(f*13+i)*f*13,yy=y+f**1.18*(lake-y)
      if(f<0||f>1)continue
      line(xx-2*cos(i+f*22),yy,xx+2*cos(i+f*22),yy+3,leaves[7])
      dot(xx,yy,gold)
    }
  }
  if(p.bird){
    const [x,y]=pose(...[[139,138],[240,152],[224,146],[162,127]][p.bird%4])
    const f=1-p.landing,d=x<190?1:-1
    const X=x-d*f*180,Y=y-7-74*f-22*sin(f*3.14)
    const coat=ramp('53d2d3 f68258 bba1ff ffe477')[floor(p.bird/4)%4]
    const wing=f>0?sin(38*f)*6-3:0
    line(X,Y+3,X,Y+7,bark[0])
    line(X-d*9,Y+3,X,Y-1,bark[0])
    oval(X,Y,6,4,bark[0]);oval(X,Y,4,3,snow)
    oval(X+d*3,Y-3,4,4,bark[0]);oval(X+d*3,Y-3,3,3,coat);bar(X+d*6-1,Y-3,3,gold)
    oval(X-d*2,Y-1+wing/2,4,2+abs(wing/2),coat)
    dot(X+d*4,Y-4,bark[0]);dot(X+d*3,Y-5,snow)
  }
  const rng=seed(111)
  for(let i=0;i<120;i++){
    const x=184+(rng()-.5)*118,y=216+rng()*3
    oval(x,y,rng()*8,1+rng()*2,bark[0])
    const h=rng()*10
    line(x,y,x+rng()*7-4,y-h,leaves[1+floor(rng()*6)])
    if(i%8===0)dot(x,y-h,gold)
  }
  if(!water&&overlay&&v>.02){
    // A dry cutout retains direct voice expression at the roots.
    oval(184,216,7+v*16,1+v*3,bark[0])
    oval(184,216,6+v*15,1+v*2,mix(leaves[3],gold,v))
  }
  if(water||!overlay){
    for(let y=lake;y<H;y++){
      const z=y-lake
      for(let x=0;x<W;x++){
        const dx=round((sin(z*2.7+t+x*.049)+sin(z*.76-t*.64)+.5*sin(z*9+t*2))*z*.09)
        const c=a[(lake-1-floor(z*1.45))*W+min(W-1,max(0,x+dx))]
        const idx=y*W+x
        if(overlay){
          if(abs(x-184)<78-z*.65&&z<32&&c&&z%5!==4)a[idx]=(c&0xffffff)|round(180-5*z)<<24
        }else{
          a[idx]=mix(a[idx],c,.77-z*.005)
          if(abs(x-39)<(2+sin(z*12+t)*7+z*.2)&&z%3)a[idx]=mix(a[idx],gold,.65)
        }
      }
    }
    for(let j=0;j<300;j++){
      const x=rng()*W,y=lake+rng()*70
      if(!overlay)bar(x+sin(t+y)*3,y,rng()*22,mix(a[floor(y)*W+floor(x)],j%3?rgb('183151'):rgb('eb9c89'),.38))
    }
    for(let i=0;i<3;i++){
      const w=22+i*18+v*21,h=1+v*(4+i*2)+i*2
      for(let s=0;s<320;s++){
        const angle=s*.02
        if(sin(angle*5+t+i)<-.58)continue
        const x=184+w*cos(angle),y=lake+9+h*sin(angle)
        bar(x,y,2,mix(rgb('779da8'),gold,v+i*.07))
      }
    }
  }
  if(effects){
    const offsets=[],keys=[]
    for(let i=0;i<36;i++){
      const x=round(50+rng()*284+sin(t*.72+i)*7),y=round(102+rng()*109+cos(t*.91+i)*5)
      offsets.push(y*W+x);keys.push(i%16)
    }
    const colors=Array.from({length:16},(_,i)=>mix(rgb('897665'),snow,(1+cos(i*Math.PI/8))/2))
    const step=floor(t*3)%16
    if(cycle)cycle(a,offsets,keys,colors,step)
    else offsets.forEach((offset,i)=>a[offset]=colors[(keys[i]+step)%16])
  }
  return a
}
