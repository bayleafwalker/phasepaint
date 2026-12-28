uniform float heightPx;
void main(){
    vec2 p=floor(origin+vec2(gl_FragCoord.x,heightPx-gl_FragCoord.y)*pixel);
    vec3 c=currents(p);
    c=letters(p,c);
    c=orchard(p,c);
    c=tree(p,c);
    // Shared sunset bounce on timber, banks and water. Keep lamp cores hot.
    float luma=dot(c,vec3(.24,.65,.11));
    float bounce=dusk*(1.-overcast())*(1.-smoothstep(.72,1.,luma));
    c+=bounce*(vec3(.19,.035,-.075)*smoothstep(.055,.54,luma)
              +vec3(.022,-.007,.027)*(1.-smoothstep(.09,.34,luma)));
    float protect=smoothstep(.53,.91,c.r)*smoothstep(.15,.43,c.r-c.b);
    vec3 wet=c*vec3(.69,.82,.95)+vec3(.01,.017,.024);
    vec3 ice=mix(c,c.bgr,.17)*vec3(.87,.97,1.05)+vec3(.045,.054,.072)*(1.-.7*night);
    c=mix(c,mix(wet,ice,smoothstep(.05,.81,snow)),overcast()*(1.-protect));
    c=weather(p,c);
    colour=vec4(floor(clamp(c,0.,1.)*63.+.5)/63.,1.);
}
