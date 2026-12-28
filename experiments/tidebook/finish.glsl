uniform float heightPx;
void main(){
    vec2 p=floor(origin+vec2(gl_FragCoord.x,heightPx-gl_FragCoord.y)*pixel);
    vec3 c=currents(p);
    c=letters(p,c);
    c=orchard(p,c);
    c=tree(p,c);
    c=weather(p,c);
    colour=vec4(floor(clamp(c,0.,1.)*63.+.5)/63.,1.);
}
