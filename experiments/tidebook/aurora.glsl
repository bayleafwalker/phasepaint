// Thin, wandering veils: jade at the folds, rose where the silk turns away.
vec3 ribbons(vec2 p,vec3 under){
    vec2 uv=p/WORLD;
    float x=uv.x;
    float y=uv.y;
    float t=seconds*.038;
    float breathe=.62+.38*sin(TAU*(sidereal+.11*lunar)+.7);
    float moonDim=.74+.26*cos(TAU*lunar);
    float activity=night*(.66+.34*abs(sin(TAU*(hour+.13))))*breathe*moonDim;

    // Broad, irregular folds drift in both directions as they rise. The
    // nested low-frequency warps keep every curtain from reading as a stripe.
    float warp=.024*sin(y*13.4+t*1.6+x*5.1)
              +.013*sin(y*28.7-t*1.08+x*10.3)
              +.009*(fb(vec2(x*4.1+t*.18,y*5.2-t*.12))-.5);
    float q=x+warp;
    float veil=0.;
    float jade=0.;
    float rose=0.;
    for(int i=0;i<4;i++){
        float f=float(i);
        float center=.17+f*.218+.025*sin(y*8.3+f*2.7+t*(.65+f*.08));
        center+=.012*sin(y*19.1-f*1.4-t*.7);
        float width=.031+.018*(.5+.5*sin(f*4.7+y*6.2+t));
        float d=(q-center)/width;
        float height=smoothstep(-.23,.09,y)*(1.-smoothstep(.22,.435,y));
        float body=exp(-d*d*1.7)*height;
        // Fine vertical silk: broken filaments, gently bent and never ruled.
        float fold=.55+.45*sin((q-center)*690.+y*4.2+t*2.1+f*7.);
        float thread=pow(max(fold,0.),5.);
        float inner=exp(-d*d*5.8)*height;
        veil=max(veil,body);
        jade+=body*(.34+.42*thread)+inner*.28;
        rose+=body*(.12+.33*(1.-thread))*smoothstep(.1,.95,abs(d));
    }
    float drift=fb(vec2(q*7.+t*.08,y*10.-t*.14));
    float translucence=clamp(.65+.55*(drift-.5),.35,1.);
    vec3 green=vec3(.17,.71,.55);
    vec3 pink=vec3(.74,.31,.48);
    float amount=activity*translucence*(.045*veil+.105*jade+.058*rose);
    vec3 tint=green*jade+pink*rose;
    return under+tint*amount;
}
