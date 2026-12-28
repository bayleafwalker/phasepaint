// The painted planes are always sampled in the same world coordinates,
// including from a reflected ray. Nearest sampling preserves ink contours.
uniform vec3 readers;
uniform sampler2D islandPlate;
uniform sampler2D pinePlate,wardenPlate;
vec3 patina(vec3 rgb,float lamp,float flicker){
    vec3 day=rgb*mix(vec3(.94,1.04,1.08),vec3(1.09,.91,.85),dusk);
    vec3 moonlight=rgb*vec3(.23,.36,.58)+vec3(.009,.013,.046);
    vec3 c=mix(day,moonlight,night);
    c=mix(c,c*vec3(.69,.78,.88),rain*.64);
    vec3 lit=mix(rgb,vec3(1.,.72,.31),.21*flicker);
    return mix(c,lit,clamp(lamp*(.46+.76*night+.45*dusk)*flicker,0.,1.));
}
vec3 harbour(vec2 p,vec3 under){
    vec2 uv=vec2((p.x-36400.)/32400.,(p.y-1080.)/16200.);
    if(min(uv.x,uv.y)<0.)return under;
    vec2 v=uv*vec2(1774.,887.);
    vec4 paint=texture(islandPlate,uv);
    if(paint.a<.02)return under;
    vec3 rgb=paint.rgb;
    float amber=smoothstep(.48,.83,rgb.r)*smoothstep(.15,.43,rgb.r-rgb.b);
    float key=hash21(floor(v/vec2(34.,39.)));
    float pulse=.9+.07*sin(seconds*1.35+key*63.)+.06*sin(seconds*3.1+key*19.);
    float lit=amber*(.35+.65*smoothstep(.13,.25,.5+.5*cos(hour*TAU+key*3.)));
    vec3 c=patina(rgb,lit,pulse);
    if(snow>.01){
        float ledge=max(0.,rgb.r-texture(islandPlate,uv+vec2(0.,.003)).r);
        c=mix(c,mix(ink(0xe4eff5),ink(0x5983b8),night),snow*smoothstep(.04,.31,ledge)*(1.-lit));
    }
    // Paper-screen interiors along the staircase, main hall and upper study.
    if(v.x>1050. && v.x<1330. && v.y>120. && v.y<345.){
        float row=floor((v.y-119.)/82.);
        vec2 center=vec2(1227.-row*1.6,151.+row*84.);
        vec2 q=vec2(v.x-center.x,center.y-v.y+(v.x-center.x)*-.087);
        if(abs(q.x)<31. && abs(q.y)<16.){
            float room=floor((q.x+31.)/20.67);
            vec2 a=vec2(mod(q.x+31.,20.67)-10.3,27.+q.y*1.25);
            float mask=smoothstep(.26,.65,rgb.r);
            float present=mix(1.,readers[int(clamp(row,0.,2.))],night);
            if(abs(a.x)<9.7 && (room==row || (row==1. && room==2.))){
                if(row==1. && room==2.)present=1.;
                c*=1.-mask*.37*(1.-present);
                c=mix(c,readingRoom(a,hash21(vec2(row,room)),c),mask*.89*present);
            }
        }
    }
    float haze=.07+fog*.67+rain*.14;
    c=mix(c,mix(ink(0xa6c9cd),ink(0x334773),night),haze*(1.-.72*lit));
    return mix(under,c,smoothstep(.1,.82,paint.a));
}
vec3 tree(vec2 p,vec3 under){
    vec2 uv=(p+vec2(2100.,0.))/vec2(25700.,28800.);
    if(uv.x>=1.)return under;
    vec4 paint=texture(pinePlate,uv);
    vec2 v=uv*1254.;
    vec3 rgb=paint.rgb;
    float warm=smoothstep(.56,.9,rgb.r)*smoothstep(.13,.42,rgb.r-rgb.b);
    float bulb=min(length(v-vec2(246,413)),min(length(v-vec2(980,332)),length(v-vec2(843,602))));
    float flicker=.90+.08*sin(seconds*2.7+bulb*.032)+.04*sin(seconds*.9);
    vec3 c=patina(rgb,warm*(1.-smoothstep(42.,130.,bulb)),flicker);
    c+=night*rgb*vec3(.075,.067,.078);
    // Sun flecks pass over contiguous sprays. Bark and stone keep their contour.
    float herbs=smoothstep(.01,.12,rgb.g-rgb.b)*step(rgb.r*.91,rgb.g);
    float breeze=noise2(v/vec2(88.,39.)-vec2(.48*seconds,0.));
    c+=herbs*rgb*(breeze-.45)*wind*.31;
    if(v.y<545.)c=mix(c,ink(0xa9d0db),snow*herbs*.51);
    c=mix(under,c,smoothstep(.06,.83,paint.a));
    c+=vec3(1.,.43,.10)*(.16+.27*night)*flicker/(1.+bulb*bulb*.001);
    vec2 local=p-vec2(12690.,24500.);
    vec2 actor=local/vec2(1880.,2820.)+vec2(.5,1.);
    vec2 sh=(local-vec2(-340.,-20.))/vec2(880.,109.);
    c*=1.-.54*exp(-dot(sh,sh));
    float fire=.9+.07*sin(3.7*seconds)+.03*sin(seconds*11.);
    if(min(actor.x,actor.y)>0. && max(actor.x,actor.y)<1.){
        vec4 coat=texture(wardenPlate,actor);
        float lamp=smoothstep(.83,.9,actor.x)*smoothstep(.45,.87,coat.r);
        c=mix(c,patina(coat.rgb,lamp,fire),coat.a);
    }
    vec2 wick=local-vec2(800.,-1950.);
    return c+vec3(1.,.48,.13)*fire*(.23+.46*night)/(1.+dot(wick,wick)/68000.);
}
