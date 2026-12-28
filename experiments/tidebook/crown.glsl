// Layered pine foliage. p is the normalized tree coordinate and needles is
// the tapered spray field from the branch scaffold.
vec3 pineCrown(vec2 p,float needles,vec3 under){
  vec3 c=under;
  vec3 deep=ink(0x0b202e), teal=ink(0x17413f), jade=ink(0x28604e);
  vec3 lit=ink(0x518064), tip=ink(0x9ab27b);
  vec3 coral=ink(0xd75853), petal=ink(0xf28a68), warm=ink(0xffc078);
  float g=fb(floor(p*WORLD/21.)*.31);
  float broad=fb(p*vec2(84.,45.)+vec2(.1*wind*sin(seconds*.72+p.y*27.),0.));
  float edge=needles-.020-(broad-.5)*.043-(g-.5)*.008;
  if(edge<0.){
    float wash=floor((g*.56+broad*.44)*7.)/7.;
    c=mix(deep,teal,wash);
    if(edge>-.015 && g>.48)c=mix(c,jade,.72);
    if(edge>-.006 && g>.57)c=lit;
    // Warm blossoms are tucked into the upper faces of connected foliage.
    float bloomMask=smoothstep(.53,.73,broad)*smoothstep(.34,.62,g);
    float seasonTint=mix(.83,1.,smoothstep(.08,.70,age));
    if(edge>-.020 && bloomMask*seasonTint>.25)
      c=mix(c,mix(coral,petal,smoothstep(.56,.78,g)),.88);
  }

  // Fine, tapered needle strokes follow each spray, with a tiny breeze-driven
  // shimmer across the foliage surface. The trunk and branch framework stay still.
  float phase=seconds*.8+p.y*31.+p.x*17.;
  float drift=wind*.0012*sin(phase);
  for(int i=0;i<18;i++){
    float f=float(i);
    float row=floor(f/3.);
    float col=mod(f,3.);
    vec2 a,b;
    if(row<1.5){
      a=vec2(.024+col*.009,.582-col*.013);
      b=vec2(.073+col*.007,.558-col*.009);
    }else if(row<3.5){
      a=vec2(.039+col*.012,.519-col*.012);
      b=vec2(.098+col*.008,.491-col*.009);
    }else if(row<5.5){
      a=vec2(.069+col*.014,.451-col*.012);
      b=vec2(.132+col*.008,.414-col*.008);
    }else{
      a=vec2(.110+col*.014,.379-col*.011);
      b=vec2(.174+col*.008,.347-col*.008);
    }
    float h=hash21(vec2(f, floor(p.y*260.)));
    float sway=drift*(.35+h);
    a+=vec2(sway,0.);
    b+=vec2(sway+wind*.00045,wind*.00012*sin(phase+f));
    float hit=stroke(p,a,b,.00068+(.00028*h));
    if(hit>.5 && needles<.025){
      float glint=step(.63,h);
      c=mix(jade,glint>.5?tip:lit,glint*.72);
    }
  }

  // Small blossom clusters sit on the sprays, never detached from the crown.
  for(int j=0;j<7;j++){
    float f=float(j);
    vec2 center=vec2(.035+f*.025,.570-f*.047);
    center.x+=wind*.00055*sin(seconds*.65+f*1.7);
    float d=length((p-center)*vec2(1.15,.85));
    float shelter=1.-smoothstep(.010,.027,needles);
    if(d<.0034 && shelter>.4){
      float petals=step(.0018,d);
      c=mix(warm,petal,petals);
      if(d<.00115)c=warm;
    }
  }
  if(edge<0. && g>.48)c=mix(c,ink(0xd0dfeb),snow*.82);
  return c;
}
