// The last copper eclipse. Serrated peaks retain snow along the warm faces.
float ridgeLine(float x,float layer){
    float a=abs(x-.39);
    float ridge=fb(vec2(x*19.,layer*1.72));
    float stone=fb(vec2(x*94.,layer*7.9));
    float serration=abs(fract(x*(64.+layer*21.)+ridge*2.)-.5);
    float mass=max(0.,1.-abs(x-.184-layer*.041)*6.5)
              +max(0.,1.-abs(x-.637+layer*.036)*6.6);
    float peak=pow(mass,1.6)*(.158-layer*.027);
    return .507+layer*.037-peak-(ridge-.5)*.136-(stone-.5)*.037-serration*.013
           +.032*(1.-smoothstep(0.,.21,a));
}
vec3 sky(vec2 p){
    vec2 uv=p/WORLD;
    float x=uv.x,y=uv.y;
    float light=1.-night;
    float dusk=.74+.26*light;

    float dust=fb(floor(p/12.)*vec2(.0009,.006));
    float altitude=y+.013*(dust-.5);
    vec3 blue=mix(ink(0x073557),ink(0x101232),night);
    vec3 violet=mix(ink(0x896294),ink(0x3c4776),night);
    vec3 low=mix(ink(0xff8664),ink(0xde5979),night);
    vec3 c=mix(blue,violet,smoothstep(-.04,.34,altitude));
    c=mix(c,low,smoothstep(.22,.49,altitude));
    c=mix(c,ink(0xffdb87),smoothstep(.38,.57,altitude)*dusk);
    vec2 m=vec2(.39+.013*sin(TAU*hour),.298-.023*cos(TAU*season))*WORLD;
    vec2 delta=p-m;
    float r=length(delta);
    c+=vec3(.44,.16,.056)*exp(-r/6110.);
    if(y<.36){
        vec2 cell=floor(p/268.);
        float n=hash21(cell);
        vec2 z=mod(p,268.)-vec2(48.+169.*hash21(cell+530.),48.+169.*hash21(cell+43.));
        float amp=.69+.31*sin(seconds*(n+.42)+343.*n);
        if(n>.934 && (length(z)<7.+10.*amp || (n>.994 && min(abs(z.x),abs(z.y))<6. && length(z)<65.*amp)))
            c=mix(c,ink(0xffecbd),amp);
    }
    // Planted lights rise a second time. Their order follows water depth.
    if(y<.226){
        vec2 prior=vec2(0.);
        float before=0.;
        for(int j=0;j<12;j++){
            if(j>=count)break;
            vec4 l=lamps[j];
            vec2 star=vec2(l.x,1200.+(l.y-.64*WORLD.y)*.5);
            float strength=smoothstep(.04,.44,l.z+l.w)*(.53+.47*night);
            vec2 d=abs(p-star);
            if(j>0)c+=vec3(.39,.27,.12)*min(before,strength)*stroke(p,prior,star,17.);
            c+=ink(0xffc15e)*strength/(1.+dot(d,d)/91000.);
            if(d.x+d.y<118.+130.*l.w || (min(d.x,d.y)<24. && max(d.x,d.y)<370.))
                c=mix(c,ink(0xfff8ac),strength);
            prior=star;
            before=strength;
        }
    }
    if(r<2950.){
        vec2 d=floor(delta/12.)*12.;
        float ore=fb(d/1160.+8.);
        float v=fb(d/267.+ore);
        float relief=floor(ore*8.+v*1.5)/9.;
        float lit=smoothstep(.04,.98,delta.y/5900.+.55);
        vec3 face=mix(ink(0xffefa7),ink(0xff8549),lit);
        face+=vec3(.25,.36,.15)*(relief-.5);
        if(ore>.57 && v>.36)face-=vec3(.02,.07,.07);
        float eclipse=length(delta+vec2(-1220.,-780.));
        if(eclipse<2480.)
            face=mix(ink(0xb64952),ink(0xff985b),relief)*(.88+.12*lit);
        if(abs(eclipse-2480.)<27.)face=ink(0xffce73);
        c=r>2890.?ink(0xffe98a):face;
    }
    // Long filaments share a wind, with a warmer edge below each shelf.
    if(y<.55){
        vec2 d=floor(p/vec2(34.,16.))*vec2(34.,16.);
        float sweep=sin(x*15.+.72)*.045+sin(x*4.+.91)*.082;
        vec2 q=vec2(d.x/7630.-seconds*.0041,d.y/1070.+sweep*12.);
        float broad=fb(q);
        float wisps=fb(q*vec2(3.1,7.)+vec2(seconds*.001,2.1));
        float n=broad+.27*(wisps-.5);
        float window=1.-smoothstep(.067,.18,abs(y-.24-sweep));
        float cutoff=.73-.17*window+.12*(1.-smoothstep(2550.,4650.,r));
        if(n>cutoff){
            vec3 cloud=mix(ink(0x41385e),ink(0xec7365),smoothstep(.04,.46,y));
            float sun=clamp(1.36-r/20300.,0.,1.);
            cloud=mix(cloud,ink(0xff985c),sun*.47);
            if(n<cutoff+.044)cloud=mix(ink(0xe96977),ink(0xffce70),sun);
            if(n>cutoff+.12)cloud*=.84;
            c=mix(c,cloud,.86);
        }
    }
    if(y<.158)return c;
    for(int j=0;j<3;j++){
        float f=float(j);
        float line=ridgeLine(x,f);
        float dy=y-line;
        if(dy<0.)continue;
        float slope=ridgeLine(x+.0014,f)-line;
        float flank=fb(vec2((x+dy*.102)*131.,y*16.+f*2.7));
        float crags=fb(floor(p/12.)*vec2(.0021,.00072));
        float shade=flank+clamp(slope*23.,-.18,.18)+.16*(crags-.5);
        vec3 shadow=j==0?ink(0x544672):j==1?ink(0x233d60):ink(0x0e354b);
        vec3 sunlit=j==0?ink(0xaf6b87):j==1?ink(0x526482):ink(0x19555d);
        c=mix(shadow,sunlit,floor(clamp(shade,0.,.99)*5.)*.25);
        float cap=.028+(.014*cos(TAU*season))+.136*(shade-.5)+.028*(crags-.5);
        if(j<2 && dy<cap && y<.49+f*.035){
            vec3 snow=mix(ink(0x866c98),ink(0xffc28c),step(.51,shade));
            if(dy<.003 && shade>.44)snow=ink(0xffeeaf);
            c=mix(c,snow,.87-.19*f);
        }
        float mist=clamp((y-.38-f*.045)*5.,0.,.84);
        c=mix(c,j==0?ink(0xf39288):ink(0x689ba1),mist*.69);
    }
    if(y>.48){
        // Two belts of individual irregular pines between the fog and the sea.
        for(int j=0;j<2;j++){
            float k=float(j);
            float width=81.+k*59.;
            float cell=floor(p.x/width);
            float n=hash21(vec2(cell,k+808.));
            float coast=.563+k*.033+.012*sin(18.*x+.8)+.045*(fb(vec2(x*16.,k+27.))-.5);
            float height=(.005+.028*n)*(1.+k*.52);
            float h=(coast-y)/height;
            float w=abs(fract(p.x/width)-.5);
            if(h<0. || (h<1. && w<(1.-h)*.59+.14*fract(h*6.))){
                c=mix(ink(0x0a2939),ink(0x2d6872),.23+.6*(1.-k)+.15*n);
                c+=vec3(.25,.20,.18)*smoothstep(.566,.606,y)*(1.-k);
            }
        }
    }
    return c;
}
