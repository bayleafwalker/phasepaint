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
#ifdef PAINTED
uniform sampler2D ridgePlate;
#endif
vec3 sky(vec2 p){
    vec2 uv=p/WORLD;
    float x=uv.x,y=uv.y;
    float altitude=y+.009*(fb(floor(p/12.)*vec2(.0009,.006))-.5);
    vec3 high=mix(ink(0x1767a0),ink(0x070b26),night);
    vec3 middle=mix(ink(0x77c8df),ink(0x1b2a57),night);
    vec3 low=mix(ink(0xffedb5),ink(0x58638c),night);
    high=mix(high,ink(0x192442),dusk);
    middle=mix(middle,ink(0xad5681),dusk);
    low=mix(low,ink(0xff995d),dusk);
    vec3 c=mix(high,middle,smoothstep(-.04,.41,altitude));
    c=mix(c,low,smoothstep(.285,.55,altitude));
    c=heavens(p,c);
    if(night>.01)c=ribbons(p,c);
    vec2 delta=p-moonPoint();
    float r=length(delta);
    float solar=length(p-sunPoint());
    c+=vec3(.46,.22,.07)*exp(-solar/6100.);
    if(solar<1870.)c=mix(ink(0xffe78b),ink(0xfffee4),1.-solar/1870.);
    c+=vec3(.17,.24,.31)*night*exp(-r/3470.);
    // Planted lights rise a second time. Their order follows water depth.
    if(y<.226){
        vec2 prior=vec2(0.);
        float before=0.;
        for(int j=0;j<12;j++){
            if(j>=count)break;
            vec4 l=lamps[j];
            vec2 star=vec2(l.x,1200.+(l.y-.64*WORLD.y)*.5);
            float strength=.72*smoothstep(.04,.44,l.z+l.w)*(.53+.47*night);
            vec2 d=abs(p-star);
            if(j>0)c+=vec3(.39,.27,.12)*min(before,strength)*stroke(p,prior,star,17.);
            c+=ink(0xffc15e)*strength/(1.+dot(d,d)/91000.);
            if(d.x+d.y<69.+65.*l.w || (min(d.x,d.y)<24. && max(d.x,d.y)<210.))
                c=mix(c,ink(0xfff8ac),strength);
            prior=star;
            before=strength;
        }
    }
    if(r<1920. && night>.01){
        vec2 d=delta/1920.;
        float z=sqrt(max(0.,1.-dot(d,d)));
        float ore=fb(delta/500.+8.);
        float crater=fb(delta/143.+ore);
        float relief=.61+.30*ore+.14*crater-.11*smoothstep(.57,.69,ore);
        float sunward=dot(vec3(d,z),normalize(vec3(.67,-.41,.63+.55*cos(TAU*lunar))));
        vec3 face=mix(ink(0x53608c),ink(0xffedbf),smoothstep(-.25,.25,sunward))*relief;
        c=mix(c,face,night*(1.-smoothstep(1880.,1920.,r)));
    }
    c=clouds(p,c);
    c=mix(c,mix(ink(0x465b73),ink(0x1b263c),night),rain*.73+snow*.25);
    if(y<.158)return c;
#ifdef PAINTED
    vec4 peaks=texture(ridgePlate,vec2(x+.092,(y-.177)/.435));
    vec3 rock=peaks.rgb*mix(vec3(.91,1.,1.05),vec3(1.15,.84,.73),dusk);
    rock=mix(rock,rock*vec3(.21,.33,.61),night);
    float haze=.15+.22*rain+.19*snow+.17*smoothstep(.35,.60,y);
    c=mix(c,mix(rock,mix(low,middle,.52),haze),smoothstep(.05,.93,peaks.a));
#else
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
    float shade=smoothstep(.23,.54,y);
    c=mix(c,c*vec3(.37,.52,.79),shade*night);
#endif
    c=forest(p,c);
    return mix(c,mix(ink(0xd0d5c6),ink(0x526387),night),fog*.74*smoothstep(.18,.57,y));
}
