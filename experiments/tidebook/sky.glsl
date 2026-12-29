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
    c+=vec3(.46,.22,.07)*exp(-solar/3150.)*(1.-overcast())*(1.-night);
    if(solar<1870.)c=mix(ink(0xffe78b),ink(0xfffee4),1.-solar/1870.);
    c+=vec3(.17,.24,.31)*night*exp(-r/2090.);
    // Planted lights rise a second time. Their order follows water depth.
    if(y<.226){


        for(int j=0;j<12;j++){
            if(j>=count)break;
            vec4 l=lamps[j];
            vec2 star=vec2(l.x,1200.+(l.y-.64*WORLD.y)*.5);
            float strength=.72*smoothstep(.04,.44,l.z+l.w)*(.53+.47*night);
            c+=starlight(p-star,strength,.95);
        }
    }
    if(r<1920. && night>.01){
        vec2 d=delta/1920.;
        float z=sqrt(max(0.,1.-dot(d,d)));
        // Ink-blue earthshine and a gilt limb around the bright highlands.
        float ore=fb(delta/670.+8.);
        float crater=fb(delta/113.+ore);
        float maria=smoothstep(.49,.57,ore+.18*(crater-.5));
        float relief=.91+.13*crater-.16*maria+.07*noise2(delta/35.);
        float phase=TAU*lunar;
        float sunward=dot(vec3(d,z),vec3(sin(phase),-.21,-cos(phase)));
        float rim=smoothstep(.952,1.,length(d));
        vec3 shade=mix(ink(0x233359),ink(0x586884),ore)*relief;
        vec3 ivory=mix(ink(0xffca80),ink(0xfff8d7),z)*relief;
        vec3 face=mix(shade,ivory,smoothstep(-.014,.026,sunward+.055*(crater-.5)));
        face=mix(face,ink(0xffdf97),rim*(.33+.63*smoothstep(-.18,.18,sunward)));
        c=mix(c,face,night*(1.-smoothstep(1904.,1920.,r)));
    }
    c=clouds(p,c);
    if(y<.158)return c;
#ifdef PAINTED
    vec4 peaks=brush(ridgePlate,vec2(x+.092,(y-.177)/.435));
    vec3 rock=crags(p,vec2(x+.092,(y-.177)/.435),peaks.rgb)*mix(vec3(.91,1.,1.05),vec3(1.15,.84,.73),dusk);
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
    // Sample the same moving cloud bank a little above each land pixel.
    // Its gaps admit warm low sunlight; rain and snow soften the broad shade.
    if(y>.158 && y<.68){
        vec2 overhead=p-vec2(0.,WORLD.y*.115);
        vec2 cloudQ=vec2((overhead.x-seconds*(34.+99.*wind))/9200.,overhead.y/1720.);
        float broad=fb(cloudQ+vec2(0.,seconds*.0008));
        float detail=fb(cloudQ*vec2(2.15,3.8)+vec2(-seconds*.002,4.7));
        float fine=fb(cloudQ*vec2(5.2,8.4)+vec2(-seconds*.003,12.));
        float cover=cloudCover(overhead,broad,detail,fine);
        float daylight=(1.-night)*(.42+.58*(1.-dusk));
        float shade=smoothstep(.18,.76,cover)*daylight*cloud*(1.-.45*rain-.30*snow);
        float opening=(1.-smoothstep(.22,.78,cover))*daylight*cloud*(1.-.62*rain-.48*snow);
        c=mix(c,c*ink(0x7584a4),shade*.20);
        c+=ink(0xffc28e)*opening*(.035+.045*dusk);
    }
    return mix(c,mix(ink(0xd0d5c6),ink(0x526387),night),fog*.74*smoothstep(.18,.57,y));
}
