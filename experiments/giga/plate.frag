precision highp float;
precision highp int;
uniform ivec2 originPixel;
uniform ivec2 extent;
uniform ivec2 resolution;
uniform int margin;
uniform float time;
uniform float dusk;
uniform int drift;
uniform sampler2D inks;
out vec4 pixel;

const float TAU=6.28318530718;
const vec3 ink=vec3(.035,.058,.131),slate=vec3(.115,.151,.262);
const vec3 brass=vec3(.99,.53,.27),sun=vec3(1.,.92,.59);
vec3 light(int row,float key){return texelFetch(inks,ivec2(int(key)&15,row),0).rgb;}
float hash(vec2 p){
  uvec2 v=uvec2(ivec2(floor(p)));
  uint n=v.x*1597334677u+v.y*3812015801u;
  n=(n^(n>>16))*2246822519u;
  n=(n^(n>>13))*3266489917u;
  return float(n^(n>>16))*(1./4294967296.);
}
float noise(float x){
  float t=fract(x);
  return mix(hash(vec2(x,0)),hash(vec2(x+1.,0)),t*t*(3.-2.*t));
}
float ridge(float x){
  return .54*noise(x)+.25*noise(x*3.1)+.14*noise(x*8.6)+.05*noise(x*30.)+.02*noise(x*96.);
}
float glow(vec2 p,float radius){return radius*radius/(radius*radius+dot(p,p));}
float tri(float x){return abs(fract(x)-.5)*2.;}
vec3 sky(vec2 p){
  float x=p.x,y=p.y;
  vec2 s=p-vec2(1164,254);
  vec3 c=mix(vec3(.032,.086,.20),vec3(.43,.32,.50),smoothstep(-50.,225.,y));
  c=mix(c,vec3(.99,.42,.29),smoothstep(122.,314.,y));
  c+=vec3(.53,.29,.07)*glow(s*vec2(.55,1.),132.);
  vec2 star=p/5.;
  float seed=hash(star);
  if(seed>.92 && length(fract(star)-.5)<.029+.035*seed)c=light(0,seed*860.);
  if(length(s)<73.)c=mix(sun,brass,smoothstep(-48.,78.,s.y));
  // Long bands of cloud, with a second layer of moving copper rims.
  for(int j=0;j<2;j++){
    float cloudX=x-dusk*(63.+float(j)*41.);
    float q=cloudX*.003+float(j)*23.;
    float crest=64.+103.*float(j)+220.*(ridge(q)-.5);
    float v=y-crest;
    float f=hash(vec2(floor(cloudX/22.)+floor(y/.77),floor(y/.77)));
    if(v>0. && v<40.+f*4. && f>.05+.012*v){
      vec3 vapour=mix(vec3(.15,.16,.32),vec3(.69,.31,.38),smoothstep(50.,245.,y));
      if(v<2.)vapour=light(15,9.*q);
      c=mix(c,vapour,.62-.009*v);
    }
  }
  return c;
}
float line(vec2 p,vec2 a,vec2 b){
  vec2 d=b-a;
  return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));
}
bool box(vec2 p,vec2 centre,vec2 radius){
  return all(lessThan(abs(p-centre),radius));
}
float beat(float t,float a,float b,float hold,float end){
  return smoothstep(a,b,t)*(1.-smoothstep(hold,end,t));
}
// Small shadow plays. Local coordinates span a six-unit pane from the
// upper left. Draw the sash and curtain last so gestures stay indoors.
vec3 room(vec2 p,vec3 c,float id,bool home){
  float t=fract(time*(3.+mod(id,4.))+hash(vec2(id,3)));
  float role=mod(id,6.);
  float reach=beat(t,.12,.28,.57,.76),nod=beat(t,.44,.55,.68,.78);
  vec3 coat=mix(ink,slate,hash(vec2(id,7.)));
  c*=1.-.19*distance(p,vec2(2.5,2.4))/4.;
  if(home){
    if(box(p,vec2(.55,3.),vec2(.38,2.6))){
      if(mod(p.y,.92)<.10)c=slate;
      else if(mod(p.y,.92)>.19+hash(vec2(floor(p.x*7.),floor(p.y/.92)))*.5)
        c=mix(slate,vec3(.39,.17,.21),tri(p.x*8.));
    }
    if(box(p,vec2(3.35,4.9),vec2(.61,.11)) || box(p,vec2(3.37,5.5),vec2(.07,.6)))c=ink;
  }
  if(role==5.){
    // A pendant lamp, stacked luggage and a cat turning its head.
    float lamp=1.81+.21*sin(TAU*t);
    if(line(p,vec2(1.81,0),vec2(lamp,1.97))<.035)c=ink;
    if(p.y>1.82 && p.y<2.32 && abs(p.x-lamp)<.19+(p.y-1.82)*.72)c=slate;
    if(length(p-vec2(lamp,2.36))<.15)c=sun;
    if(box(p,vec2(1.2,5.74),vec2(1.08,.61))||box(p,vec2(1.3,4.96),vec2(.73,.18)))c=coat;
    vec2 h=p-vec2(2.55+.25*reach,4.62+.1*nod);
    if(length(h)<.33 || (h.y<0. && abs(abs(h.x)-.22)<.18+h.y*.37)
        || length((p-vec2(2.52,5.55))*vec2(1.,.57))<.49)c=ink;
  }else{
    // One traveller crosses the compartment. The others sit at the sill.
    float walk=role==4.?mix(-1.,5.,smoothstep(.15,.83,t)):1.57;
    float base=role==4.?2.02:3.58;
    vec2 head=vec2(walk+.22*nod,base+.14*nod);
    vec2 d=p-head;
    if(length(d*vec2(1.,.83))<.46 || line(d,vec2(.32,0),vec2(.52,.11))<.085
        || box(d,vec2(-.04,.59),vec2(.19,.28)))c=ink;
    if(role==0. || role==4.){
      if(box(d,vec2(.04,-.34),vec2(.67,.07)) || box(d,vec2(-.03,-.52),vec2(.39,.19)))c=coat;
    }else if(role==2. && length(d+vec2(.45,.24))<.29)c=ink;
    vec2 shoulder=vec2(walk+.17,base+1.);
    if(length((p-vec2(walk,base+2.35))*vec2(1.,.42))<.71)c=coat;
    if(line(p,shoulder-vec2(.57,.21),shoulder+vec2(.31,.03))<.105)c=vec3(.59,.19,.16);
    vec2 elbow=shoulder+vec2(.53,.69);
    vec2 hand=elbow+vec2(.44,-.41);
    if(role==0.){
      elbow+=vec2(.24,-.91)*reach;
      hand=mix(hand,elbow+vec2(.31*sin(t*TAU*6.),-1.),reach);
    }else if(role==1.){
      hand=mix(hand,head+vec2(.76,.38),reach);
      if(box(p,hand+vec2(.01,-.19),vec2(.23,.2)))c=ink;
      if(abs(length(p-hand-vec2(.26,-.21))-.13)<.046)c=coat;
    }else if(role==2.){
      hand.y-=.53*reach;
      vec2 book=p-hand;
      if(abs(book.x)<.54 && abs(book.y+.32+.41*abs(book.x))<.33)c=vec3(.19,.30,.34);
      if(line(book,vec2(0,-.67),vec2(.47-.91*nod,-.9))<.036)c=sun;
    }else if(role==3.){
      hand.y-=.32*nod;
      if(length((p-hand+vec2(.05,.46))*vec2(1.,.69))<.46)c=vec3(.34,.15,.22);
      if(line(p,hand+vec2(-.36,-.84+.51*reach),hand+vec2(.65,-.16+.51*reach))<.048)c=ink;
    }
    if(line(p,shoulder,elbow)<.18 || line(p,elbow,hand)<.13 || length(p-hand)<.17)c=coat;
  }
  float curtain=.34+.12*tri(p.y/6.)+(home?.96*reach:.0);
  if(p.x<curtain || p.x>3.74-.65*curtain)c=vec3(.40,.15,.20)+.055*tri(p.x*7.);
  if(p.x<.18 || abs(p.y-1.)<.08 || p.x>3.43 || (home && abs(p.x-1.92)<.045))c=ink;
  return c;
}
vec3 town(vec2 p,vec3 c){
  if(p.x<310. || p.x>399. || p.y<391.)return c;
  float house=floor((p.x-310.)/18.);
  float x=mod(p.x-310.,18.);
  float y=p.y-412.-mod(house*7.,13.)+(house==2.?11.:0.);
  if(x>17.6 || y< -8.+abs(x-8.8)*.88)return c;
  if(y<0.){
    c=slate*(.78+.22*tri(x*2.));
    if(y< -7.65+abs(x-8.8)*.88 || y>-.37)c=ink;
    vec2 clock=vec2(x-8.8,y+2.84);
    if(length(clock)<1.5)c=ink;
    if(abs(length(clock)-1.46)<.17 || line(clock,vec2(0),vec2(.64,.36))<.062
      || line(clock,vec2(0),vec2(sin(TAU*time),-cos(TAU*time))*1.12)<.04)c=brass;
    return c;
  }
  float floorId=floor(y/11.);
  vec2 pane=vec2(mod(x,9.)-1.5,mod(y,11.)-1.6);
  float id=floorId*11.+2.*house+floor(x/9.);
  c=slate*(.69+.22*hash(vec2(house,floorId)))+.017*tri(y*2.);
  if(mod(y,11.)<.36 || x<.45 || x>17.23)c=ink;
  if(box(pane,vec2(3,3.8),vec2(3.4,4.1))){
    c=ink;
    if(box(pane,vec2(3,3.8),vec2(3.,3.8))){
      vec3 lamp=light(1,3.*id)*.79+.15*brass;
      if(mod(id,5.)==0.)lamp=light(3,id)*.5;
      c=room(pane*vec2(.6,.79),lamp,id,true);
    }
    if(pane.y>7.72)c=vec3(.30,.20,.25);
  }
  return c;
}
vec3 shore(vec2 p){
  float x=p.x,y=p.y;
  vec3 c=sky(p);
  for(int i=0;i<4;i++){
    float j=float(i);
    float u=.004*x+7.13*j;
    float valley=clamp(abs(x-1090.)*.0012,0.,1.);
    float h=355.+j*44.-valley*(175.-j*22.)-161.*ridge(u);
    float z=y-h;
    if(z>0.){
      vec3 rock=mix(vec3(.55,.29,.40),vec3(.095,.116,.216),j*.31);
      float cleft=ridge(u*5.+.008*y);
      if(z<9.+cleft*19. && cleft>.54 && i<2)rock=mix(rock,brass,.58);
      c=rock+vec3(.16,.095,.105)*(smoothstep(5.,125.,z)+cleft-.62);
    }
  }
  // Indigo shoreline, steep firs, distant tiled roofs and harbour lights.
  float h=453.-133.*pow(abs(x-920.)/1024.,2.)-29.*ridge(.011*x);
  float tree=hash(vec2(x/3.,0));
  if(y>h-(.6-tri(x/3.)*.55)*(6.+29.*tree))c=slate;
  if(y>h+3.){
    float cell=x/9.,r=hash(vec2(cell,3)),top=h+10.+31.*r+tri(cell)*4.;
    c=ink+.05;
    if(y>top && fract(cell)<.93){
      c=slate*(.5+.6*r);
      if(mod(y,3.)<.85 && mod(x,2.)<.73 && hash(vec2(x/2.,y/3.))>.56)c=light(1,317.*r);
    }
  }
  return town(p,c);
}

vec3 crossing(vec2 p,vec3 c){
  float x=p.x,y=p.y-352.,u=mod(x-12.,137.)-68.5;
  float outer=length(vec2(u,max(0.,55.-y)));
  if(y>=0. && outer>53.){
    float row=floor(y/2.5),block=floor(x/6.+.5*mod(row,2.));
    float stone=hash(vec2(row,block));
    c=ink+vec3(.078,.06,.073)*stone;
    if(mod(y,2.5)<.13 || fract(x/6.+.5*mod(row,2.))<.027)c=ink;
    if(outer<57. || y<4.)c=slate;
    if(outer<54. || y<.7)c=mix(c,brass,.67);
    if(abs(u)>64. && y>32.)c=ink;
    if(mod(y,47.)<2.)c*=.68;
  }
  if(y<0. && y>-4. && (y< -3.4 || mod(x,3.)<.3))c=ink;
  float pole=mod(x-12.,137.)-3.;
  if(y<0. && y> -22. && abs(pole)<.63)c=ink;
  if(y< -20. && y> -24. && abs(pole)<1.4)c=sun;
  c+=light(6,x/137.)*.48*glow(vec2(pole,y+22.),3.);
  return c;
}
vec3 mail(vec2 p,vec3 c){
  float x=mod(1060.+2320.*time-p.x,2320.),y=p.y-352.;
  if(x>474. || y>0. || y< -113.)return c;
  if(x>11. && x<274.){
    vec2 d=vec2(x-11.,y+26.);
    float cloud=mod(d.x-240.*time,10.)-5.;
    float top=d.y+sqrt(d.x)*4.7;
    float r=3.+sqrt(d.x)*.82;
    if(abs(top)<r+sqrt(25.-cloud*cloud))c=mix(c,slate,.91*(1.-d.x/265.));
  }
  float k=mod(x-60.,46.);
  if(y> -4. && (x<60. || k<44.))c=ink;
  if(x<60.){
    if(y> -16. || (x>8. && x<14. && y> -28.) || (x>40. && y> -22.))c=ink;
    if(y> -19. && y< -13. && x>44. && x<54.)c=light(2,2.);
    if(abs(y+12.)<1.6 && x<2.)c=sun;
  }else if(k<44. && y> -19.){
    c=y< -16.?slate:ink;
    float pane=mod(k,5.);
    float id=floor(k/5.)+9.*floor((x-60.)/46.);
    if(y< -16.)c+=.035*tri(k*3.)+.04*tri(y);
    if(abs(y+15.6)<.12 || abs(y+5.25)<.08)c=brass;
    if(k<1.6 || k>42.5)c+=.045;
    if(y< -8. && y> -14. && k>2. && k<42. && pane<3.6){
      c=light(14,floor(x/5.))*(.96-.14*tri(pane/4.));
      c=room(vec2(pane,y+14.),c,id,false);
    }
    if(y> -7.6 && y< -4.4 && pane>.31 && pane<4.7)c+=.056;
    if(abs(y+6.)<.32)c=brass;
    if(abs(y+4.1)<.1 && fract(k*1.25)<.17)c=brass;
    if(y> -4. && length(vec2(mod(k,11.)-5.5,y+2.))<1.84)c+=.08*tri(atan(y+2.,mod(k,11.)-5.5)*1.27324+time*120.);
  }
  return c;
}
vec3 fleet(vec2 p,vec3 c){
  for(int j=0;j<3;j++){
    float i=float(j),stepX=313.+92.*i;
    float cell=(p.x+time*stepX*(i+1.)+i*141.)/stepX;
    cell+=.18*sin(TAU*cell+5.*i)/TAU;
    float k=hash(vec2(mod(floor(cell),i+1.),i));
    float x=(fract(cell)-.5)*stepX;
    float y=p.y-505.-i*66.-k*22.-9.*sin(TAU*p.x/683.+i)-sin(TAU*(time*9.+k));
    float s=.51+i*.38;
    x/=s;y/=s;
    if(abs(x)>67. || y>64. || y< -77.)continue;
    // The local hull waterline, independent of the distant shoreline.
    if(y>1.){
      float skip=hash(vec2(floor(x/4.+.55*sin(time*TAU*8.)),floor(y*2.)));
      float v=-(y-1.)*1.35;
      float u=x+(skip-.5)*y*.29;
      if(skip>.34){
        if(v> -8. && abs(u)<32.-v*.97)c=mix(c,ink,.74);
        if(v> -67. && v< -14. && u>1. && u<(v+67.)*.56+2.)c=mix(c,vec3(.66,.22,.21),.39);
        if(v> -56. && v< -12. && u< -1. && u> -(v+56.)*.52)c=mix(c,brass,.35);
        if(abs(u+25.)<2.9 && y<23.)c=mix(c,light(12,k*51.),.74);
      }
      continue;
    }
    if(y> -8. && y<1. && abs(x)<32.-y*.97)c=ink;
    if(abs(x)<.69 && y<0. && y> -71.)c=ink;
    if(y> -67. && y< -14. && x>1. && x<(y+67.)*.56+2.)c=vec3(.54,.18,.18)+.08*tri(x*.16);
    if(y> -56. && y< -12. && x< -1. && x> -(y+56.)*.52)c=vec3(.88,.52,.33);
    if(y> -8. && y<1. && abs(x)<32.-y*.97 && mod(y,1.4)<.18)c=slate;
    if(y> -67. && y< -14. && x>1. && x<(y+67.)*.56+2. && (mod(x,5.)<.1 || mod(y,9.)<.22))c=ink;
    if(y> -11. && y< -9. && abs(x)<30.)c=slate;
    if(y> -9. && y< -7.9 && abs(x)<39.)c=slate;
    if(abs(y+12.)<.12 && abs(x)<31.)c=ink;
    if(abs(x)<31. && y> -12. && y< -8. && mod(x,4.)<.22)c=ink;
    if(abs(y+5.9)<.19 && abs(x)<36.)c=brass;
    if(y> -5. && y< -3.2 && abs(x)<22. && abs(mod(x,4.)-2.)<.82)c=light(1,3.*floor(x/4.));
    if(line(vec2(x,y),vec2(0,-69),vec2(33,-9))<.085
      || line(vec2(x,y),vec2(0,-64),vec2(-31,-9))<.085)c=ink;
    if(x>0. && x<8. && abs(y+69.-.6*sin(.75*x-TAU*time*11.))<(8.-x)*.21)c=brass;
    if(abs(x+25.)<.25 && y> -13. && y< -8.)c=ink;
    vec2 lamp=vec2(x+25.,y+13.);
    if(length(lamp)<1.6)c=sun;
    c+=light(12,k*51.)*glow(lamp,3.)*.68;
  }
  return c;
}
void main(){
  ivec2 at=ivec2(gl_FragCoord.xy);
  at-=ivec2(margin);
  at.y=resolution.y-1-at.y;
  // Floor centre samples on both sides of the viewport, including the apron.
  ivec2 d=2*resolution;
  // Split quotient and remainder before multiplying at terapixel scale.
  ivec2 n=(2*at+1)*(drift<0 ? extent%d : extent);
  ivec2 grid=originPixel+(n+min(sign(n),ivec2(0))*(d-1))/d;
  if(drift<0)grid+=(2*at+1)*(extent/d);
  if(drift!=0){
    // Sample one drifting window of a 1000 × 1000 tile noise field.
    // Keep contrast low and transport each sample instead of strobing.
    ivec2 origin=ivec2(250003+drift*391,757006-drift*83);
    // Negative offsets address the full field in the static exhibit.
    if(drift<0)origin=ivec2(-drift-1,0);
    vec2 sampleAt=vec2(origin+(drift<0 ? grid : at));
    float v=.0;
    for(int i=0;i<32;i++){
      v+=hash(sampleAt+vec2(i*773,i*3511));
    }
    pixel=vec4(mix(light(8,3.),light(10,6.),clamp(.5+(v-16.)*.13,0.,1.)),1.);
    return;
  }
  vec2 p=(vec2(grid)+.5)/40.;
  float grain=hash(vec2(grid))-.5;
  vec2 q=p;
  float z=p.y-472.;
  float rip=hash(vec2(p.x/10.,floor(p.y/.8)));
  if(z>0.){
    q.y=472.-z*.73+4.*(rip-.5);
    q.x+=z*.042*(rip-.5);
  }
  vec3 c=mail(q,crossing(q,shore(q)));
  if(z>0.){
    float t=z/250.,f=hash(vec2(p.x/(3.+16.*t),p.y/(.24+t)));
    c=mix(c,ink,.45+t*.28);
    int row=8+int(3.*rip);
    float key=rip*72.+p.y*.65;
    if(f>.66)c=mix(c,light(row,key),.44);
    if(abs(p.x-1164.)<(26.+t*131.)*rip && f>.26)c=light(11+int(2.*f),key);
    if(f>.978)c=light(5,key);
  }
  if(p.y>447.)c=fleet(p,c);
  // Needle-cut foreground frames the distant crossing.
  float bank=764.-.41*max(0.,abs(p.x-860.)-330.)+47.*ridge(p.x*.008);
  if(p.y>bank)c=ink;
  for(int i=0;i<3;i++){
    float cell=p.x/(39.+float(i)*12.)+18.47*float(i);
    float seed=hash(vec2(cell,float(i)));
    float h=bank-p.y;
    float height=(95.+260.*seed)*smoothstep(485.,890.,abs(p.x-860.));
    if(h>0. && h<height){
      float a=1.-h/height;
      float needle=hash(vec2(floor(cell),p.y*2.));
      if(tri(cell)<.042+a*(.52+.32*tri(p.y/16.)+.16*needle))c=ink*(1.21-.26*float(i));
    }
  }
  // Keep the lamp cores amber as the cool evening closes over the bay.
  float lamp=smoothstep(.71,.97,c.r)*smoothstep(.48,.83,c.g);
  c=mix(c,c*vec3(.39,.55,.81)+vec3(.018,.012,.055),dusk*(1.-.86*lamp));
  pixel=vec4(c+.036*grain,1.);
}
