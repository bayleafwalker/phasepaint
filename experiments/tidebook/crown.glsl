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

  // Fine needle strokes and blossoms ride the same hinged sprays as the
  // silhouette, while the bough framework remains fixed to the trunk.
  for(int i=0;i<18;i++){
    float f=float(i);
    float row=floor(f/3.);
    float col=mod(f,3.);
    vec2 a,b,hinge;
    float phase,reach;
    if(row<1.5){
      a=vec2(.024+col*.009,.582-col*.013);
      b=vec2(.073+col*.007,.558-col*.009);
      hinge=vec2(.079,.586);phase=.2;reach=1.00;
    }else if(row<3.5){
      a=vec2(.039+col*.012,.519-col*.012);
      b=vec2(.098+col*.008,.491-col*.009);
      hinge=vec2(.102,.501);phase=1.4;reach=.92;
    }else if(row<5.5){
      a=vec2(.069+col*.014,.451-col*.012);
      b=vec2(.132+col*.008,.414-col*.008);
      hinge=vec2(.137,.422);phase=2.6;reach=.83;
    }else{
      a=vec2(.110+col*.014,.379-col*.011);
      b=vec2(.174+col*.008,.347-col*.008);
      hinge=vec2(.173,.345);phase=3.7;reach=.74;
    }
    vec2 sampleP=frondSource(p,hinge,phase,reach);
    float h=hash21(vec2(f, floor(p.y*260.)));
    float hit=stroke(sampleP,a,b,.00068+(.00028*h));
    if(hit>.5 && needles<.025){
      float glint=step(.63,h);
      c=mix(jade,glint>.5?tip:lit,glint*.72);
    }
  }

  // Small blossom clusters sit on the sprays, never detached from the crown.
  for(int j=0;j<7;j++){
    float f=float(j);
    vec2 center=vec2(.035+f*.025,.570-f*.047);
    vec2 hinge=f<.5?vec2(.079,.586):f<1.5?vec2(.102,.501):f<2.5?vec2(.137,.422):f<3.5?vec2(.173,.345):f<4.5?vec2(.210,.291):vec2(.224,.250);
    float phase=f<.5?.2:f<1.5?1.4:f<2.5?2.6:f<3.5?3.7:f<4.5?4.8:5.5;
    float reach=f<.5?1.:f<1.5?.92:f<2.5?.83:f<3.5?.74:f<4.5?.66:.58;
    float d=length((frondSource(p,hinge,phase,reach)-center)*vec2(1.15,.85));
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
