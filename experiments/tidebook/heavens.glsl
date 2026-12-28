// Fixed on a rotating dome. Angular groupings are drawn by eye.
vec3 starlight(vec2 delta,float power,float tint){
    float r=length(delta);
    float core=9.+power*19.;
    float width=max(core,pixel*.69);
    float energy=core/width;
    float intensity=energy*exp(-r*r/(width*width))+.105*exp(-r/(core*2.7));
    return mix(ink(0xa6caff),ink(0xffdfae),tint)*power*intensity;
}
vec3 dust(vec2 p,float spacing,float power){
    vec2 grid=p/spacing;
    vec2 id=floor(grid)+spacing;
    float h=hash21(id);
    if(h<.71)return vec3(0.);
    vec2 d=(fract(grid)-.16-.68*vec2(hash21(id+27.),hash21(id+83.)))*spacing;
    float pulse=.93+.07*sin(seconds*(1.+h)+h*400.);
    return starlight(d,power*(.27+.73*pow(h,9.))*pulse,hash21(id+36.));
}
vec3 heavens(vec2 p,vec3 c){
    if(night<.001 || overcast()>.99)return c;
    float a=TAU*sidereal;
    vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*(p-vec2(34500.,7500.));
    vec3 stars=dust(q,1160.,.78)+dust(q,483.,.45)+dust(q,179.,.18);
    // The Dipper and the W on opposite sides of the pole, including Alcor.
    const vec3 chart[13]=vec3[13](
        vec3(-9800,-800,1),vec3(-10200,610,.77),vec3(-12300,1060,.79),
        vec3(-12700,-170,.52),vec3(-14300,-700,.92),vec3(-15850,-940,.94),
        vec3(-15980,-1110,.34),vec3(-17600,-390,.96),
        vec3(8700,1600,.71),vec3(9810,850,.96),vec3(11020,1700,.88),
        vec3(12100,640,.79),vec3(13420,990,.67));
    stars+=starlight(q,1.,.51);
    if(abs(q.y)<2400. && abs(q.x)>7900. && abs(q.x)<18400.){
        for(int i=0;i<13;i++)stars+=starlight(q-chart[i].xy,chart[i].z,hash21(chart[i].xy));
    }
    vec2 ecliptic=WORLD*vec2(.52+.28*cos(a+TAU*season),.285+.17*sin(a+TAU*season));
    stars+=starlight(p-ecliptic,1.49,.88);
    stars+=starlight(p-WORLD*vec2(.48+.19*cos(a+TAU*lunar),.27+.19*sin(a+TAU*lunar)),1.18,.24);
    return c+stars*night*(1.-smoothstep(.24,.48,p.y/WORLD.y))*(1.-overcast());
}
