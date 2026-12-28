uniform float heightPx;
void main(){
    vec2 p=floor(origin+vec2(gl_FragCoord.x,heightPx-gl_FragCoord.y)*pixel);
    vec3 c=estuary(p);
    c=letters(p,c);
    c=orchard(p,c);
    c=tree(p,c);
    colour=vec4(floor(clamp(c,0.,1.)*63.+.5)/63.,1.);
}
