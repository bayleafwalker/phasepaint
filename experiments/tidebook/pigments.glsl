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
    vec4 paint=brush(islandPlate,uv);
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
    // At close range, pick out broken tile lips only on the painted cool,
    // dark roof material. Staggered, irregular marks inherit the plate's
    // roof contours, so they read as glaze and brushwork rather than a grid.
    float roof=smoothstep(.018,.105,rgb.b-rgb.r)*smoothstep(.075,.23,rgb.b)
              *(1.-smoothstep(.31,.47,rgb.r));
    vec2 tileP=vec2(v.x+.18*v.y,v.y);
    vec2 tile=floor(tileP/vec2(5.2,3.6));
    vec2 tileF=fract(tileP/vec2(5.2,3.6));
    float tileBreak=hash21(tile+floor(v/vec2(23.,17.)));
    float glaze=(1.-smoothstep(.10,.38,tileF.y))*step(.27,tileBreak)
                *step(tileF.x,.79+.18*hash21(tile+vec2(7.,19.)));
    float roofEdge=max(0.,texture(islandPlate,uv+vec2(0.,.0022)).b-rgb.b);
    c=mix(c,ink(0x72909a),roof*glaze*(.10+.18*roofEdge));
    // Fine warm grain lands on the existing red timber, and amber points
    // already painted as lanterns get a soft, individually pulsing halo.
    float wood=smoothstep(.055,.16,rgb.r-rgb.b)*smoothstep(.10,.28,rgb.r)
              *(1.-smoothstep(.66,.83,rgb.r));
    float grain=.5+.5*sin(v.x*.92+v.y*.13+2.1*sin(v.y*.17));
    c+=ink(0xe98b55)*wood*pow(grain,8.)*.045;
    float lantern=smoothstep(.58,.78,rgb.r)*smoothstep(.13,.30,rgb.r-rgb.b)
                 *smoothstep(.28,.53,rgb.g);
    float lanternWave=.9+.1*sin(seconds*2.1+key*41.);
    c+=vec3(1.,.43,.13)*lantern*lanternWave*(.08+.18*night);
    // Paper-screen interiors along the staircase, main hall and upper study.
    if(v.x>1050. && v.x<1330. && v.y>120. && v.y<345.){
        float row=floor((v.y-119.)/82.);
        vec2 center=vec2(1227.-row*1.6,151.+row*84.);
        vec2 q=vec2(v.x-center.x,center.y-v.y+(v.x-center.x)*-.087);
        if(abs(q.x)<31. && abs(q.y)<16.){
            float room=floor((q.x+31.)/20.67);
            vec2 a=vec2(mod(q.x+31.,20.67)-10.3,27.+q.y*1.25);
            float present=mix(1.,readers[int(clamp(row,0.,2.))],night);
            vec3 paper=mix(ink(0xa65236),ink(0xffcd74),.94-.34*abs(q.x)/31.-.28*abs(q.y)/16.);
            paper+=.04*(noise2(p/vec2(14.,42.))-.5);
            c=mix(c,paper,.86);
            if(room==0. && row==1.){
                float shelf=step(a.y,19.)+.74*step(a.y,21.+hash21(vec2(floor(a.x/1.6),row))*6.)*step(abs(a.x),8.);
                c=mix(c,ink(0x65313a),min(.77,shelf));
            }
            if(room==mod(row+1.,3.)){
                if(row==1.)present=1.;
                if(room==2.)a.x=-a.x;
                c=mix(c,readingRoom(a,hash21(vec2(row,room)),c),present);
            }
            float screen=step(abs(q.x),31.)*step(abs(q.y),16.);
            float paperGlow=(.04+.035*present)*screen;
            c=mix(c,ink(0xffd98a),paperGlow);
            float vx=min(min(abs(q.x+31.),abs(q.x+10.33)),min(abs(q.x-10.33),abs(q.x-31.)));
            float outer=min(abs(abs(q.x)-31.),abs(abs(q.y)-16.));
            float rail=min(abs(q.y+5.3),abs(q.y-10.9));
            float mullion=max(1.-smoothstep(.48,1.05,vx),max(1.-smoothstep(.55,1.2,outer),1.-smoothstep(.34,.72,rail)))*screen;
            c=mix(c,ink(0x592f35),mullion*.94);
            float edgeLight=max(1.-smoothstep(1.05,1.8,vx),1.-smoothstep(1.1,1.8,outer))*screen;
            c=mix(c,ink(0xe4a45f),edgeLight*.17);
            // A pair of clipped sky glints sits on the washi surface, in
            // front of both the reader and the timber grid. Their break keeps
            // the diagonal from reading as another structural rail.
            if(room==mod(row+1.,3.)){
                float ray=1.-smoothstep(.20,.62,abs(q.y-(1.+.30*q.x)));
                float left=smoothstep(-31.,-27.,q.x)*(1.-smoothstep(-3.,1.,q.x));
                float right=smoothstep(2.,6.,q.x)*(1.-smoothstep(25.,29.,q.x));
                vec3 reflectedSky=mix(ink(0x8eabb6),ink(0xffdf9f),dusk*(1.-.72*night));
                float sheen=(.15+.12*(1.-overcast()))*(1.-.66*night);
                c=mix(c,reflectedSky,ray*(left+right)*sheen);
            }
        }
    }
    float haze=.07+fog*.67+rain*.14;
    c=mix(c,mix(ink(0xa6c9cd),ink(0x334773),night),haze*(1.-.72*lit));
    return mix(under,c,smoothstep(.1,.82,paint.a));
}
float keeperPose(){
    // Hold each silhouette for a few frames so the archivist feels deliberate.
    float beat=mod(floor(seconds*1.45),4.);
    return beat;
}
vec2 keeperLanternUv(vec2 uv,float angle){
    // The plate's bright lantern hangs at the end of the sleeve. A small
    // pendulum arc leaves the hand and sleeve intact while moving its paper.
    vec2 pivot=vec2(.925,.215);
    float ca=cos(angle),sa=sin(angle);
    vec2 q=uv-pivot;
    return pivot+mat2(ca,-sa,sa,ca)*q;
}
vec2 keeperGesture(vec2 uv,float pose){
    // Two joints of motion: a restrained shoulder shift and a held reach.
    // The lower half has no displacement, keeping both boots planted.
    vec4 lean=vec4(-.018,-.003,.014,.006);
    vec4 lift=vec4(0.,.012,.004,-.006);
    vec4 reach=vec4(-.024,-.006,.019,.004);
    vec4 armLift=vec4(.016,.006,-.012,-.003);
    float upper=1.-smoothstep(.39,.77,uv.y);
    float arm=smoothstep(.56,.75,uv.x)*(1.-smoothstep(.50,.59,uv.y));
    return vec2(lean[int(pose)]*upper+reach[int(pose)]*arm,
                lift[int(pose)]*upper+armLift[int(pose)]*arm);
}
vec3 tree(vec2 p,vec3 under){
    vec2 uv=(p+vec2(2100.,0.))/vec2(25700.,28800.);
    if(uv.x>=1.)return under;
    vec4 basePaint=texture(pinePlate,uv);
    vec2 v=uv*1254.;
    float herbs=smoothstep(.01,.12,basePaint.g-basePaint.b)*step(basePaint.r*.91,basePaint.g);
    float gust=wind*(.62*sin(seconds*.72+uv.y*11.)+.38*sin(seconds*.31+uv.x*17.));
    // Resolve sprays on both sides of their alpha edge. Lock the main trunk,
    // the lantern cords and the rock shelf to their painted anchors.
    vec2 leafUv=uv+vec2(gust*.0022*sin(uv.y*19.+seconds*.53),gust*.00032*sin(uv.x*23.-seconds*.41));
    vec4 movingPaint=texture(pinePlate,leafUv);
    float canopy=1.-smoothstep(.33,.51,uv.y);
    float limb=smoothstep(.22,.45,uv.x)*(1.-smoothstep(.40,.49,uv.y));
    float flex=max(canopy,limb);
    float fixedLamp=min(length((v-vec2(980.,332.))*vec2(2.,1.)),length((v-vec2(246.,413.))*vec2(2.,1.)));
    flex*=smoothstep(80.,160.,fixedLamp);
    vec4 paint=brush(pinePlate,mix(uv,leafUv,flex));
    if(flex==0. && basePaint.a>.97 && movingPaint.a>.97)
        paint.rgb=mix(basePaint.rgb,movingPaint.rgb,herbs*.48);
    vec3 rgb=paint.rgb;
    float warm=smoothstep(.56,.9,rgb.r)*smoothstep(.13,.42,rgb.r-rgb.b);
    float bulb=min(length(v-vec2(246,413)),min(length(v-vec2(980,332)),length(v-vec2(843,602))));
    float flicker=.90+.08*sin(seconds*2.7+bulb*.032)+.04*sin(seconds*.9);
    vec3 c=patina(rgb,warm*(1.-smoothstep(42.,130.,bulb)),flicker);
    c+=night*rgb*vec3(.075,.067,.078);
    // Sun flecks pass over contiguous sprays. Bark and stone keep their contour.
    float breeze=noise2(v/vec2(88.,39.)-vec2(.48*seconds,0.));
    c+=herbs*rgb*(breeze-.45)*wind*.36;
    if(v.y<545.)c=mix(c,ink(0xa9d0db),snow*herbs*.51);
    c=mix(under,c,smoothstep(.06,.83,paint.a));
    c+=vec3(1.,.43,.10)*(.16+.27*night)*flicker/(1.+bulb*bulb*.001);
    vec2 local=p-vec2(12690.,24500.);
    float pose=keeperPose();
    vec2 actor=local/vec2(1880.,2820.)+vec2(.5,1.);
    vec2 gesture=keeperGesture(actor,pose);
    vec2 posedActor=actor-gesture;
    vec2 sh=(local-vec2(-340.,-20.))/vec2(880.,109.);
    c*=1.-.54*exp(-dot(sh,sh));
    float fire=.9+.07*sin(3.7*seconds)+.03*sin(seconds*11.);
    if(min(posedActor.x,posedActor.y)>0. && max(posedActor.x,posedActor.y)<1.){
        vec4 coat=texture(wardenPlate,posedActor);
        float swing=.075*sin(floor(seconds*1.45)*.54+.35)*wind;
        // Inverse mapping for the sample; the glow below follows the forward arc.
        vec2 lampUv=keeperLanternUv(posedActor,-swing);
        vec4 swung=texture(wardenPlate,lampUv);
        float lampGate=smoothstep(.835,.88,posedActor.x)*smoothstep(.20,.24,posedActor.y);
        coat=mix(coat,swung,lampGate);
        float lamp=smoothstep(.83,.9,posedActor.x)*smoothstep(.45,.87,coat.r);
        c=mix(c,patina(coat.rgb,lamp,fire),coat.a);
    }
    float swing=.075*sin(floor(seconds*1.45)*.54+.35)*wind;
    vec2 lampSource=vec2(800.,-1950.)/vec2(1880.,2820.)+vec2(.5,1.);
    vec2 wickUv=keeperLanternUv(lampSource,swing)+keeperGesture(lampSource,pose);
    vec2 wick=local-(wickUv-vec2(.5,1.))*vec2(1880.,2820.);
    return c+vec3(1.,.48,.13)*fire*(.23+.46*night)/(1.+dot(wick,wick)/68000.);
}
