// A turning, old sky: star dust, a braided galactic river and wandering worlds.
float hvHash(vec2 q){
    return hash21(q);
}
float hvStar(vec2 q,vec2 cell,float scale){
    vec2 g=q*cell;
    vec2 id=floor(g),f=fract(g);
    float h=hvHash(id+scale*vec2(91.7,37.1));
    if(h<.81)return 0.;
    vec2 at=.17+.66*vec2(hvHash(id+13.2),hvHash(id+71.8));
    float d=length(f-at);
    float r=mix(.023,.102,pow((h-.81)/.19,2.));
    float core=1.-smoothstep(r*.35,r,d);
    vec2 v=abs(f-at);
    return core+step(.992,h)*.8*(1.-smoothstep(.0,.017,min(v.x,v.y)))*(1.-smoothstep(.0,.17,d));
}
vec3 hvPlanet(vec2 uv,vec2 center,float radius,float phase,vec3 lit,vec3 shade,float tilt,float ring){
    radius*=.31;
    vec2 d=(uv-center)*vec2(1.,WORLD.y/WORLD.x);
    float cs=cos(tilt),sn=sin(tilt);
    vec2 local=vec2(cs*d.x+sn*d.y,-sn*d.x+cs*d.y);
    float rr=length(local)/radius;
    if(rr>1.8)return vec3(0.);
    float disk=1.-smoothstep(.965,1.015,rr);
    float nz=sqrt(max(0.,1.-rr*rr));
    float terminator=dot(normalize(vec3(local.x/radius,local.y/radius,nz)),normalize(vec3(cos(phase),.22,sin(phase))));
    float day=smoothstep(-.16,.22,terminator);
    float bands=.5+.5*sin(local.y/radius*20.+sin(local.x/radius*7.+phase)*1.8);
    vec3 surface=mix(shade,lit,day);
    surface*=.82+.18*floor(bands*4.)/3.;
    surface+=lit*.28*pow(max(terminator,0.),6.);
    float limb=pow(max(0.,1.-rr),.22);
    surface=mix(surface,lit*1.42,.24*(1.-limb));
    vec3 outc=surface*disk;
    if(ring>.5){
        float ellipse=length(vec2(local.x/radius,local.y/(radius*.22)));
        float band=(1.-smoothstep(1.38,1.48,ellipse))*smoothstep(1.02,1.1,ellipse);
        float rear=step(local.y,0.);
        vec3 rc=mix(vec3(.32,.23,.38),lit, .42+.12*sin(ellipse*25.+phase));
        outc=mix(outc,rc,band*(.26+.32*rear)*(1.-disk));
        outc=mix(outc,rc,band*.42*disk*(step(0.,local.y)));
        outc+=disk*lit*.09*(1.-smoothstep(.92,1.,rr));
    }
    return outc;
}
vec3 heavens(vec2 p,vec3 c){
    vec2 uv=p/WORLD;
    if(night<.001)return c;
    float angle=TAU*sidereal;
    float seasonAngle=TAU*season;
    float lunarAngle=TAU*lunar;
    vec2 pole=vec2(.51,.43);
    vec2 dome=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*((uv-pole)*vec2(WORLD.x/WORLD.y,1.))+.3;
    float dark=night*(1.-smoothstep(.38,.57,uv.y));
    vec3 sky=vec3(0.);

    // The Milky Way is a luminous, broken river, veined with warm and cool dust.
    float bandY=.295+.105*sin(dome.x*TAU*1.15+.7)+.035*sin(dome.x*TAU*2.7+1.4);
    float across=(dome.y-bandY)/(.072+.025*sin(dome.x*TAU*2.));
    vec2 dustP=vec2(dome.x*15.+seconds*.000012,dome.y*67.);
    float cloud=fb(dustP+vec2(3.2,1.7));
    float threads=fb(dustP*vec2(2.4,1.5)+vec2(8.1,-seconds*.00002));
    float mw=(1.-smoothstep(.24,1.2,abs(across)))*smoothstep(.34,.58,cloud+.21*threads);
    mw*=.40+.60*fb(dustP*vec2(4.1,2.8)+17.);
    sky+=mix(vec3(.12,.19,.39),vec3(.39,.30,.48),smoothstep(.35,.8,cloud))*mw*.40;
    sky+=vec3(.31,.17,.19)*mw*smoothstep(.53,.73,threads)*.25;

    // Three nested star fields make the far dome feel deep without a repeating grid.
    float stars=hvStar(dome,vec2(31.),1.)*.48;
    stars+=hvStar(dome,vec2(81.),2.)*.38;
    stars+=hvStar(dome,vec2(173.),3.)*.28;
    float twinkle=.73+.27*sin(seconds*(.18+stars*1.7)+dome.x*91.+dome.y*57.);
    vec3 starcol=mix(vec3(.42,.64,.92),vec3(1.,.72,.47),hvHash(floor(dome*vec2(81.))+29.));
    sky+=starcol*stars*twinkle*(.65+mw*.45);

    // Planet paths are deliberately offset in latitude and speed: close, slow wandering.
    float orbit=TAU*sidereal;
    vec2 a=vec2(.54,.32)+vec2(.29,.21)*vec2(cos(orbit+lunarAngle),sin(orbit+lunarAngle));
    vec2 b=vec2(.4,.26)+vec2(.23,.135)*vec2(cos(orbit+seasonAngle),sin(orbit+seasonAngle));
    vec2 d=vec2(.67,.23)+vec2(.24,.17)*vec2(cos(orbit-2.*seasonAngle),sin(orbit-2.*seasonAngle));
    vec2 e=vec2(.36,.33)+vec2(.33,.21)*vec2(cos(orbit-lunarAngle),sin(orbit-lunarAngle));
    float ph=lunarAngle;
    vec3 planet=hvPlanet(uv,a, .0062,ph,vec3(.89,.46,.34),vec3(.25,.19,.35),-.19,0.);
    planet+=hvPlanet(uv,b, .0093,ph+2.2,vec3(.68,.75,.73),vec3(.23,.36,.48),.17,1.);
    planet+=hvPlanet(uv,d, .0043,ph+4.1,vec3(.98,.77,.48),vec3(.43,.30,.38),-.08,0.);
    planet+=hvPlanet(uv,e, .0031,ph+1.1,vec3(.49,.74,.76),vec3(.18,.27,.39),.28,0.);
    float planetHalo=exp(-length(uv-a)*165.)*.11+exp(-length(uv-b)*145.)*.10;
    sky+=planetHalo*vec3(.31,.22,.35)+planet;

    return c+sky*dark;
}
