// A low, folded hem on a few winter nights, brightest away from the moon.
vec3 ribbons(vec2 p,vec3 under){
    float activeSky=smoothstep(.35,.91,cos(TAU*season))*smoothstep(.15,.83,cos(TAU*lunar))
                   *night*(1.-overcast())*(1.-cloud);
    if(activeSky<.01)return under;
    vec2 uv=p/WORLD;
    float t=.018*seconds;
    float u=uv.x+.037*uv.y+.014*sin(uv.y*6.+t);
    float fold=fb(vec2(u*8.-t*.23,t*.11));
    float base=.26+.12*(fold-.5)+.053*sin(u*12.+t);
    float rise=base-uv.y;
    float rays=fb(vec2(u*153.+t,uv.y*2.+t));
    float silk=smoothstep(-.012,.025,rise)*(1.-smoothstep(.018,.19,rise))
              *smoothstep(.04,.40,uv.x)*(1.-smoothstep(.69,.94,uv.x));
    return under+mix(ink(0x49e1b4),ink(0xa163bd),smoothstep(.02,.15,rise))
           *silk*activeSky*(.08+.31*rays*rays);
}
