precision highp float;
precision highp int;
uniform vec2 origin;
uniform float hour, seconds, night, season, tide, age, pixel;
uniform float dusk, wind, rain, snow, fog, cloud, lunar, sidereal;
uniform vec4 lamps[12];
uniform float visits[12];
uniform int count;
uniform sampler2D gold;
out vec4 colour;
const vec2 WORLD=vec2(68800.,28800.);
const float SEA=17280.;
const float TAU=6.28318530718;
vec3 ink(int hex){
    return vec3((hex>>16)&255,(hex>>8)&255,hex&255)/255.;
}
float hash21(vec2 cell){
    uvec2 v=uvec2(ivec2(floor(cell)));
    uint n=v.x*1597334677u+v.y*3812015801u;
    n=(n^(n>>16))*2246822519u;
    n=(n^(n>>13))*3266489917u;
    return float(n^(n>>16))*(1./4294967296.);
}
float noise2(vec2 p){
    vec2 i=floor(p),u=fract(p);
    u=u*u*(3.-2.*u);
    return mix(mix(hash21(i),hash21(i+vec2(1,0)),u.x),
               mix(hash21(i+vec2(0,1)),hash21(i+1.),u.x),u.y);
}
float fb(vec2 p){
    return .54*noise2(p)+.27*noise2(p*2.08)+.13*noise2(p*4.3)+.06*noise2(p*8.6);
}
float box(vec2 p,vec2 c,vec2 h){
    vec2 q=abs(p-c)-h;
    return step(max(q.x,q.y),0.);
}
float stroke(vec2 p,vec2 a,vec2 b,float radius){
    vec2 v=b-a;
    vec2 q=p-a-v*clamp(dot(p-a,v)/max(dot(v,v),.001),0.,1.);
    return step(dot(q,q),radius*radius);
}
vec3 ember(float phase){
    return texelFetch(gold,ivec2(int(phase)&15,0),0).rgb;
}
// Inverse-map one articulated spray around its branch attachment. The hinge
// remains fixed while the outer needles follow the breeze as a single frond.
vec2 frondSource(vec2 p,vec2 hinge,float phase,float reach){
    float gust=wind*(.62*sin(seconds*.72+phase)+.38*sin(seconds*.31+phase*1.7));
    float a=.075*reach*gust;
    vec2 v=p-hinge;
    return hinge+mat2(cos(a),-sin(a),sin(a),cos(a))*v;
}
// Stylised orbits. Both bodies cross the waterline behind the mountains.
vec2 sunPoint(){
#ifdef FIXED_LIMB
    return WORLD*vec2(.416,.299);
#endif
    float a=TAU*(hour-.25);
    return WORLD*vec2(.365-.049*cos(a),.495-.345*sin(a));
}
vec2 moonPoint(){
#ifdef FIXED_LIMB
    return WORLD*vec2(.416,.299);
#endif
    float a=TAU*(hour-.71)+.24*sin(TAU*lunar);
    return WORLD*vec2(.43-.135*cos(a),.555-.351*sin(a)-.043*cos(TAU*season));
}
#ifdef PAINTED
uniform sampler2D ridgePlate;
#endif
float overcast(){return smoothstep(.03,.81,rain+snow);}
