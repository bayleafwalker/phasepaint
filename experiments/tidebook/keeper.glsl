// The keeper is drawn in a compact local loom: one unit is fourteen world
// pixels.  The feet stay planted at the marked shelf while cloth and light move.
float kpSeg(vec2 p, vec2 a, vec2 b, float r) {
  vec2 v=b-a;
  float t=clamp(dot(p-a,v)/max(dot(v,v),.0001),0.,1.);
  return length(p-a-v*t)-r;
}
float kpEllipse(vec2 p, vec2 c, vec2 r) {
  return (length((p-c)/r)-1.)*min(r.x,r.y);
}
float kpBox(vec2 p, vec2 c, vec2 h) { return max(abs(p.x-c.x)-h.x,abs(p.y-c.y)-h.y); }

vec3 keeper(vec2 p, vec3 under) {
  vec2 d=(p-vec2(8610.,23116.))/14.;
  if(abs(d.x)>210. || abs(d.y)>175.)return under;
  d.y=-d.y;
  float t=seconds;
  float gust=wind*(.55*sin(t*.71)+.24*sin(t*1.17+1.4));
  float breathe=sin(t*.82)*1.25;
  vec3 c=under;
  vec3 shadow=ink(0x271b30), robe=ink(0x8c2941), robeLit=ink(0xd94e3d);
  vec3 plum=ink(0x54243a), seam=ink(0xe28a59), cloth=ink(0xf0c98c);
  vec3 skin=ink(0xc87861), skinLight=ink(0xf2ad78);
  vec3 gold=ink(0xffbd66), cream=ink(0xffedb0), jade=ink(0x6a9c83);

  // A soft, broken shadow and a few floor stones anchor the small silhouette.
  float shadowD=length(vec2(d.x/25.,(d.y-1.)/3.));
  if(shadowD<1.) c=mix(ink(0x302438),ink(0x664451),.22*(1.-shadowD));
  if(abs(d.y-2.)<.6 && abs(d.x)<19. && sin(d.x*1.3)>.15)c=ink(0x81514d);

  // Wind-combed scarf trails left in three folded, connected ribbons.
  float lift=gust*5.;
  vec2 a=vec2(-3.,69.+breathe*.25), b=vec2(-15.+gust*3.,72.+lift*.30);
  vec2 e=vec2(-28.+gust*7.,69.+lift), f=vec2(-38.+gust*9.,73.+lift*1.5);
  float scarf=min(kpSeg(d,a,b,3.8),kpSeg(d,b,e,3.1));
  scarf=min(scarf,kpSeg(d,e,f,1.9));
  if(scarf<0.) {
    c= d.y>70.+lift*.3 ? ink(0xd85b48):ink(0x7d2942);
    if(abs(d.y-(70.+.12*d.x+lift*.55))<.55)c=seam;
  }
  // A second narrow tail flicks independently, like a painted calligraphic stroke.
  vec2 tail=vec2(-8.,68.), tip=vec2(-24.+gust*6.,63.+lift*.8);
  if(kpSeg(d,tail,tip,1.25)<0.)c=ink(0xf0a05f);

  // Long layered coat: broad shoulders taper into a pleated, weighted hem.
  float coat=kpBox(d,vec2(0.,39.+breathe*.18),vec2(12.,25.));
  coat=max(coat,abs(d.x)-mix(14.,8.,clamp((d.y-16.)/47.,0.,1.)));
  if(d.y>15. && d.y<64. && coat<0.) {
    c= d.x<0. ? robe : robeLit;
    float fold=abs(d.x-(2.1+1.4*sin(d.y*.13)));
    if(fold<1.05)c=plum;
    if(abs(d.x+7.5)<.65 && mod(floor((64.-d.y)/7.),2.)<1.)c=seam;
    if(d.y<22. && (mod(floor((d.x+14.)/4.),2.)<1.))c=ink(0xb83c43);
    // Narrow woven edging and a small embroidered tide mark.
    if(d.x>9.2 && d.x<10.1)c=ink(0xf2a36a);
    if(abs(d.y-(34.+2.4*sin(d.x*.24)))<.7 && abs(d.x)<6.)c=jade;
  }
  // Feet and wrapped gaiters peek below the skirt, one foot easing forward.
  float step=.8*sin(t*.82);
  if(kpBox(d,vec2(-6.3+step,5.),vec2(3.1,5.))<0.)c=ink(0x442438);
  if(kpBox(d,vec2(5.5-step,5.7),vec2(3.2,5.5))<0.)c=ink(0x633044);
  if(abs(d.y-8.)<.7 && abs(d.x+6.3+step)<3.)c=seam;
  if(abs(d.y-8.5)<.7 && abs(d.x-5.5+step)<3.)c=seam;

  // Sleeves angle toward the lantern; inset bands make their folds legible.
  if(kpSeg(d,vec2(-8.,57.),vec2(-14.,49.),5.2)<0.)c=robe;
  if(kpSeg(d,vec2(-14.,49.),vec2(-10.,43.),4.2)<0.)c=robeLit;
  if(kpSeg(d,vec2(8.,57.),vec2(17.,48.),5.4)<0.)c=robeLit;
  if(kpSeg(d,vec2(17.,48.),vec2(26.,47.),3.8)<0.)c=robe;
  if(kpSeg(d,vec2(10.,55.),vec2(17.,49.),.8)<0.)c=seam;
  if(kpSeg(d,vec2(-14.,49.),vec2(-11.,45.),.85)<0.)c=seam;

  // Neck, cheek and a quiet profile turned toward the lamp.
  if(kpBox(d,vec2(-1.,64.),vec2(4.,5.))<0.)c=skin;
  float face=kpEllipse(d,vec2(1.,72.),vec2(7.2,8.7));
  if(face<0.) {
    c=skin;
    if(d.x>3.7 && d.y>69. && d.y<75.)c=skinLight;
    if(d.x<-3.5 && d.y>72.)c=ink(0xa85955);
    if(abs(d.x-5.7)<1.0 && abs(d.y-71.5)<1.2)c=ink(0x39263a); // attentive eye
    if(d.x>6.1 && d.y>68.5 && d.y<70.)c=ink(0xf3b27e); // nose catchlight
    if(abs(d.y-66.)<.65 && d.x>0. && d.x<4.)c=ink(0x814451);
  }
  // Dark hair frames the face beneath the hat, with a single silver tie.
  if(kpEllipse(d,vec2(-1.5,77.),vec2(7.6,5.2))<0. && d.y>73.)c=shadow;
  if(kpSeg(d,vec2(-5.,76.),vec2(-7.,66.),2.1)<0.)c=ink(0x302438);
  if(kpSeg(d,vec2(-5.,68.),vec2(-8.,64.),1.2)<0.)c=ink(0xc79b76);

  // Broad reed hat, asymmetrical brim and visible concentric straw stitching.
  float crown=kpEllipse(d,vec2(-1.,80.),vec2(9.2,5.));
  if(crown<0.)c=ink(0x6d433f);
  if(kpEllipse(d,vec2(-1.,82.),vec2(7.,3.2))<0.)c=ink(0xb98251);
  float brim=kpEllipse(d,vec2(-1.,78.5),vec2(16.5,3.2));
  if(brim<0.)c=ink(0xd19a5c);
  if(brim<0. && abs(d.y-(78.5+.075*d.x))<.75)c=ink(0x593644);
  if(abs(d.y-(79.2+.07*d.x))<.55 && abs(d.x)<14.)c=ink(0xf1c47b);
  if(abs(d.x+1.)<.65 && d.y>80. && d.y<84.)c=ink(0xf6d697);

  // Extended arm, visible hand and carefully folded square lantern.
  if(kpSeg(d,vec2(20.,47.),vec2(29.,45.),2.0)<0.)c=skin;
  if(kpEllipse(d,vec2(30.,45.),vec2(3.2,2.4))<0.)c=skinLight;
  float sway=wind*(1.2*sin(t*.9)+.55*sin(t*.47+1.));
  vec2 lamp=vec2(38.+sway,42.+1.4*sin(t*.56));
  if(kpSeg(d,vec2(30.,45.),lamp+vec2(0.,8.),.75)<0.)c=ink(0x573a3e);
  vec2 ld=d-lamp;
  // glow is bounded and warm; the faceted paper body remains crisp at fit.
  float glow=exp(-length(ld*vec2(.45,.34))*.22)*(.22+.06*sin(t*1.6));
  c+=gold*glow;
  float lantern=kpBox(d,lamp,vec2(6.6,9.));
  if(lantern<0.) {
    c= (abs(ld.x)>5.2 || abs(ld.y)>7.5) ? ink(0x653447):ink(0xf1a64f);
    if(abs(ld.x)<4.5 && abs(ld.y)<6.8)c=mix(ink(0xffb95e),ink(0xffdf8d),.55);
    if(abs(ld.x)<1.0)c=ink(0xffedb0);
    if(abs(ld.x-4.8)<.7 || abs(ld.x+4.8)<.7)c=ink(0x9b5145);
    if(abs(ld.y-7.5)<.6 || abs(ld.y+7.5)<.6)c=ink(0x7d3b3e);
    if(abs(ld.y)<.45)c=ink(0xffe6a3);
  }
  if(kpSeg(d,lamp+vec2(0.,-9.),lamp+vec2(0.,-12.),.7)<0.)c=ink(0xd7864f);
  if(abs(d.y-(lamp.y-13.))<.7 && abs(d.x-lamp.x)<3.)c=ink(0x71434a);

  // Three patient fireflies keep close to the hem and the root hollow.
  for(int i=0;i<3;i++) {
    float fi=float(i);
    vec2 fp=vec2(-20.+fi*11.+2.1*sin(t*.31+fi*2.1),
                 13.+fi*5.+1.7*cos(t*.27+fi*1.7));
    float fd=length(d-fp);
    float blink=.35+.65*max(0.,sin(t*1.8+fi*2.3));
    c+=gold*(.06*blink/(1.+fd*fd*.075));
    if(fd<1.05 && blink>.48)c=cream;
  }
  return c;
}
