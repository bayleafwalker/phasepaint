// Old estuary pine, rooted in a tapering shelf. Coordinates are normalized
// world space; the silhouette is deliberately asymmetric and wind-combed.
float trLine(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 v=b-a;
  float t=clamp(dot(p-a,v)/max(dot(v,v),.0000001),0.,1.);
  return length(p-a-v*t)-mix(ra,rb,t);
}
float trNeedle(vec2 p, vec2 a, vec2 b, float width) {
  vec2 v=b-a;
  float t=clamp(dot(p-a,v)/max(dot(v,v),.0000001),0.,1.);
  vec2 d=p-a-v*t;
  float taper=mix(width,width*.16,t);
  return length(d)-taper;
}
float trStone(vec2 p, vec2 c, vec2 r, float k) {
  vec2 d=(p-c)/r;
  float a=atan(d.y,d.x);
  float edge=1.+k*(.55*sin(3.*a+.4)+.30*sin(5.*a+1.1)+.15*sin(9.*a));
  return length(d)-edge;
}
vec3 tree(vec2 p, vec3 under) {
  vec2 q=p/WORLD;
  float x=q.x,y=q.y;
  if(x>.335)return under;
  vec3 c=under;
  vec3 stone=ink(0x302638), stoneFace=ink(0x554052), stoneWarm=ink(0x81514d);
  vec3 bark=ink(0x302438), barkMid=ink(0x573b47), barkGold=ink(0x80504a);
  vec3 pine=ink(0x183139), pineMid=ink(0x245044), pineLight=ink(0x47715a);
  vec3 blossom=ink(0xe88768), gold=ink(0xffbd66), cream=ink(0xffe6a3);

  // The rocky shelf breaks into a low tongue that sinks below the frame;
  // its shore has a soft crown and a ragged, narrowing outer end.
  vec2 grid=floor(p/14.);
  float seam=fb(grid*vec2(.014,.019));
  float grain=fb(grid*vec2(.099,.171));
  float shore=.752+.136*pow(x/.31,2.)+.085*(seam-.54)+.019*(grain-.5);
  float lower=1.07-.165*pow(x/.308,1.3)+.045*(grain-.5);
  if(y>shore && y<lower){
    float bevel=fb((grid+vec2(grid.y*.21,0.))*vec2(.031,.011));
    float face=floor((bevel*.76+grain*.24)*7.)/7.;
    c=mix(ink(0x110f25),ink(0x795061),face);
    if(face>.66 && y<shore+.076)c=ink(0xab665c);
    if(y<shore+.019+seam*.025){
      c=mix(ink(0x102937),ink(0x628260),floor(grain*5.)/5.);
      if(grain>.62)c=mix(ink(0xc55132),ink(0xffc054),seam);
    }
    if(y>lower-.009)c=ink(0x0b1628);
  }
  // Twisted trunk: each section narrows toward the crown; roots flare out
  // and braid over the stone before joining the central stem.
  float trunk=trLine(q,vec2(.074,.838),vec2(.087,.787),.020,.015);
  trunk=min(trunk,trLine(q,vec2(.087,.787),vec2(.081,.721),.015,.012));
  trunk=min(trunk,trLine(q,vec2(.081,.721),vec2(.105,.641),.012,.010));
  trunk=min(trunk,trLine(q,vec2(.105,.641),vec2(.128,.555),.010,.008));
  trunk=min(trunk,trLine(q,vec2(.128,.555),vec2(.161,.472),.008,.006));
  trunk=min(trunk,trLine(q,vec2(.161,.472),vec2(.195,.391),.006,.004));
  trunk=min(trunk,trLine(q,vec2(.195,.391),vec2(.217,.314),.004,.002));
  float root=min(trLine(q,vec2(.077,.829),vec2(.049,.847),.011,.0015),
                 trLine(q,vec2(.080,.832),vec2(.116,.850),.009,.001));
  root=min(root,trLine(q,vec2(.080,.835),vec2(.088,.855),.008,.001));
  if(trunk<0. || root<0.) {
    c=bark;
    float grainB=fb(vec2((x+y*.22)*389.,y*78.));
    c=mix(ink(0x1b1429),ink(0x79404a),floor(grainB*6.)/6.);
    if(min(trunk,root)>-.0013 && grainB>.42)c=ink(0xc97154);
  }

  // Branch framework bends in a succession of curves and forks. The outer
  // limbs turn upward at their tips, like old Japanese pine arms.
  float limb=1e3;
  limb=min(limb,trLine(q,vec2(.104,.638),vec2(.079,.586),.008,.005));
  limb=min(limb,trLine(q,vec2(.079,.586),vec2(.048,.557),.005,.002));
  limb=min(limb,trLine(q,vec2(.079,.586),vec2(.028,.579),.004,.0015));
  limb=min(limb,trLine(q,vec2(.130,.559),vec2(.102,.501),.007,.004));
  limb=min(limb,trLine(q,vec2(.102,.501),vec2(.064,.475),.004,.0015));
  limb=min(limb,trLine(q,vec2(.102,.501),vec2(.043,.506),.003,.001));
  limb=min(limb,trLine(q,vec2(.160,.475),vec2(.137,.422),.005,.003));
  limb=min(limb,trLine(q,vec2(.137,.422),vec2(.094,.398),.003,.001));
  limb=min(limb,trLine(q,vec2(.137,.422),vec2(.077,.428),.0025,.001));
  limb=min(limb,trLine(q,vec2(.192,.398),vec2(.173,.345),.004,.002));
  limb=min(limb,trLine(q,vec2(.173,.345),vec2(.135,.324),.002,.001));
  limb=min(limb,trLine(q,vec2(.173,.345),vec2(.118,.354),.002,.001));
  limb=min(limb,trLine(q,vec2(.209,.346),vec2(.210,.291),.003,.0015));
  limb=min(limb,trLine(q,vec2(.210,.291),vec2(.188,.260),.0018,.0008));
  limb=min(limb,trLine(q,vec2(.210,.291),vec2(.224,.250),.0015,.0006));
  if(limb<0.)c=barkMid;

  // Needle sprays are long, tapered and swept horizontally off each branch.
  // A pair of overlapping tiers makes a connected crown rather than oval pads.
  float needles=1e3;
  needles=min(needles,trNeedle(q,vec2(.020,.576),vec2(.079,.557),.018));
  needles=min(needles,trNeedle(q,vec2(.031,.592),vec2(.078,.574),.013));
  needles=min(needles,trNeedle(q,vec2(.043,.550),vec2(.091,.568),.014));
  needles=min(needles,trNeedle(q,vec2(.037,.509),vec2(.101,.488),.018));
  needles=min(needles,trNeedle(q,vec2(.051,.526),vec2(.108,.509),.013));
  needles=min(needles,trNeedle(q,vec2(.057,.468),vec2(.126,.415),.018));
  needles=min(needles,trNeedle(q,vec2(.076,.444),vec2(.137,.430),.013));
  needles=min(needles,trNeedle(q,vec2(.092,.392),vec2(.163,.342),.018));
  needles=min(needles,trNeedle(q,vec2(.111,.374),vec2(.176,.357),.013));
  needles=min(needles,trNeedle(q,vec2(.133,.321),vec2(.198,.287),.016));
  needles=min(needles,trNeedle(q,vec2(.156,.333),vec2(.207,.314),.013));
  needles=min(needles,trNeedle(q,vec2(.181,.267),vec2(.222,.235),.012));
  // small lifted curls at the ends dissolve into pointed needle tufts
  needles=min(needles,trNeedle(q,vec2(.028,.578),vec2(.018,.562),.008));
  needles=min(needles,trNeedle(q,vec2(.043,.507),vec2(.030,.493),.008));
  needles=min(needles,trNeedle(q,vec2(.077,.428),vec2(.064,.414),.007));
  needles=min(needles,trNeedle(q,vec2(.118,.354),vec2(.108,.340),.006));
  needles=min(needles,trNeedle(q,vec2(.188,.260),vec2(.184,.241),.005));
  float cluster=fb(grid*vec2(.019,.032));
  float crown=needles-.019-(cluster-.5)*.045-(grain-.5)*.011;
  if(crown<0.){
    float fleck=floor((grain*.53+cluster*.47)*8.)/8.;
    c=mix(ink(0x091c2c),ink(0x387366),fleck);
    if(crown>-.014 && grain>.47)c=ink(0x77a06e);
    if(cluster>.58 && grain>.52-.11*age)
        c=mix(ink(0xa73546),ink(0xffb060),smoothstep(.52,.79,grain));
  }
  // Four finely ribbed lanterns hang close to their branches. Their warmth
  // spills only a few pixels and never washes out the pine silhouette.
  for(int k=0;k<4;k++) {
    float f=float(k);
    vec2 anchor=vec2(.044+f*.043,.558-f*.067);
    float sway=.0007*sin(seconds*.65+f*1.8);
    vec2 lc=anchor+vec2(-.004+sway,.065+.003*sin(f*2.));
    if(trLine(q,anchor,lc,.00055,.00045)<0.)c=ink(0x261e31);
    vec2 d=(q-lc)/vec2(.0046,.012);
    float r=dot(d,d);
    float halo=exp(-length((q-lc)*vec2(95.,69.)))*(.06+.025*sin(seconds+f));
    c+=gold*halo;
    if(r<1.)c=gold;
    if(r<.34)c=cream;
    if(abs(q.y-lc.y)<.00055 && abs(q.x-lc.x)<.002)c=ink(0xd8864e);
  }

  // Keeper tends a lantern on the sheltered rock shelf. Coordinates are
  // stable except for a subtle breathing stance: center x=.103, y=.795.
  vec2 d=(p-vec2(8610.,23116.))/14.;
  float handY=-55.+sin(seconds*.82)*4.;
  vec2 lamp=vec2(33.,handY+19.);
  if(length(d-vec2(1.,-67.))<9.)c=ink(0xffbf87);
  if(abs(d.x)<14. && d.y> -76.+abs(d.x)*.48 && d.y< -67.+abs(d.x)*.17)c=ink(0x3c1b31);
  if(abs(d.x)<8.+.12*(d.y+55.) && d.y> -59. && d.y< -9.)c=d.x<2.?ink(0x762039):ink(0xf46839);
  if(abs(abs(d.x)-6.)<3. && d.y> -11. && d.y<1.)c=ink(0x271323);
  if(stroke(d,vec2(1,-54),vec2(33,handY),3.)>.5)c=ink(0xdb5637);
  if(stroke(d,vec2(33.,handY),lamp,.8)>.5)c=bark;
  float r=length((d-lamp)*vec2(1.,.72));
  c+=gold*.5/(1.+r*r/210.);
  if(r<7.)c=r<5.?cream:gold;
  // fireflies stay near the figure and the root hollow
  for(int m=0;m<5;m++) {
    float f=float(m);
    vec2 fc=vec2(.057+f*.012+.0025*sin(seconds*.3+f*2.),.774-.009*mod(f,3.));
    float d=length((q-fc)*vec2(1.1,.9));
    float blink=.25+.75*max(0.,sin(seconds*2.+f*2.4));
    c+=ink(0xffd77e)*(.045*blink/(1.+d*d*35000.));
    if(d<.0008 && blink>.4)c=cream;
  }
  return c;
}
