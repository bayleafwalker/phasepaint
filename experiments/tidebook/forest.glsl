// Two wind-combed forest lines soften the far shore. Coordinates use the
// world-height as their unit, so crowns keep their shape at every viewport.
float foHash(vec2 p) {
  return hash21(p);
}
float foCrown(vec2 p, float h, float halfw, float gust, float phase) {
  // A tapered, irregular silhouette with overlapping windswept skirts.
  float t=clamp(p.y/h,0.,1.);
  float drift=halfw*t*(gust*.42+.09*sin(phase+t*4.2));
  float edge=halfw*(1.-t)*(.68+.32*smoothstep(.03,.24,t));
  float scallop=.10*sin(t*24.+phase)+.055*sin(t*39.-phase*1.7);
  float side=abs(p.x-drift)-edge*(1.+scallop);
  float d=max(side,-p.y);
  d=max(d,p.y-h);
  // Short bough tips break the outline in connected, changing clusters.
  for(int i=0;i<5;i++) {
    float f=float(i);
    float yy=h*(.18+.155*f);
    float reach=halfw*(.91-.115*f);
    float row=abs(p.y-yy)-h*.043;
    float wing=max(abs(p.x-drift)-reach,row);
    d=min(d,wing);
  }
  return d;
}
vec3 forest(vec2 p, vec3 under) {
  if(p.y<.46*WORLD.y)return under;
  vec2 q=p/WORLD.y;
  float x=q.x, y=q.y;
  // Warm fog threads the open spaces and erases the remote tree line softly.
  float haze=fb(vec2(x*15.3+seconds*.0012,y*34.))+fb(vec2(x*38.,y*79.))*.24;
  float mistBand=exp(-pow(abs(y-.592)/.023,2.));
  vec3 mistDay=ink(0xa9a6ad), mistNight=ink(0x33465a);
  vec3 mist=mix(mistDay,mistNight,night);
  vec3 c=mix(under,mist,clamp(mistBand*(.12+.30*haze),0.,.36));
  float gust=sin(seconds*.19+x*2.7)+.42*sin(seconds*.071-x*5.1);

  // A continuous, uneven bank closes the tree feet into one distant shore.
  // Its low profile stays soft in the haze instead of reading as a hard fence.
  float bank=.556+.0035*sin(x*19.+.7*sin(x*7.))+.0015*sin(x*47.);
  if(y>bank-.012) {
    vec3 soil=mix(ink(0x243d43),ink(0x1d2c3d),night);
    float bankGrain=fb(vec2(x*132.,y*247.));
    soil=mix(soil,mix(ink(0x38524f),ink(0x303e50),night),bankGrain*.18);
    c=mix(c,soil,smoothstep(bank-.012,bank+.004,y)*.78);
  }

  // Distant conifers grow in two overlapping, wind-shaped bands.
  for(int layer=0;layer<2;layer++) {
    float L=float(layer);
    float stepX=layer==0?.009:.013;
    float base=.557+L*.027;
    float cell=floor(x/stepX);
    for(int near=-1;near<=1;near++) {
      float id=cell+float(near);
      float a=foHash(vec2(id,41.+L*91.));
      float b=foHash(vec2(id,73.+L*91.));
      float d=foHash(vec2(id,119.+L*91.));
      float cx=(id+.5+(a-.5)*.54)*stepX;
      float width=stepX*(.72+.31*b);
      float h=(.009+.027*d)*(layer==0?1.:1.22)*(.48+.84*noise2(vec2(cx*8.,L)));
      float ground=base+.008*sin(cx*13.+L)+.006*(foHash(vec2(id,208.+L))-.5);
      float bend=(.0010+.0017*L)*gust*wind;
      vec2 local=vec2(x-cx-bend*(ground-y)/max(h,.001),ground-y);
      float crown=foCrown(local,h,width,.58*wind*gust,seconds*.39+a*6.28);
      float visible=1.-smoothstep(.62,.675,y)*(.24+.20*haze);
      float fogFade=1.-smoothstep(.64,.705,y)*(layer==0?.62:.24);
      if(crown<0. || (id==cell && y>=ground)) {
        vec3 deep=mix(ink(0x102d36),ink(0x101d31),night);
        vec3 mid=mix(ink(0x285149),ink(0x26374d),night);
        vec3 light=mix(ink(0x52735f),ink(0x52647a),night);
        float grain=fb(floor(p/vec2(19.,13.))*vec2(.004,.006)+vec2(id*.7,L));
        float facet=floor(clamp(grain+.11*(local.x/width)+.10*gust,0.,.99)*4.)/3.;
        vec3 pine=mix(deep,mid,clamp(facet,0.,1.));
        pine=mix(pine,light,smoothstep(.45,.84,facet)*.25);
        // Fine snow rests on the upper, windward edges of the boughs.
        float crownTop=local.y/h;
        float edgeLight=step(.24,facet)*step(.25,crownTop)*step(crownTop,.94);
        float dust=snow*(.55+.45*foHash(vec2(id,311.+L)));
        pine=mix(pine,mix(ink(0xb6c4c6),ink(0x71899a),night),edgeLight*dust*.38);
        c=mix(c,pine,visible*fogFade*(.43+.22*L));
      }
      // Sparse birch stems glow through gaps, with broken dark bark scars.
      if(layer==1 && d>.79 && abs(x-cx)<width*.095 && y<ground && y>ground-h*.72) {
        float stemY=(ground-y)/h;
        float barkMark=step(.68,foHash(vec2(floor(stemY*13.),id+509.)));
        vec3 birch=mix(ink(0xd9d3c5),ink(0x7d91a3),night);
        vec3 bark=mix(ink(0x514951),ink(0x29354a),night);
        c=mix(c,mix(birch,bark,barkMark*.58),visible*fogFade*.13);
      }
    }
  }
  return c;
}
