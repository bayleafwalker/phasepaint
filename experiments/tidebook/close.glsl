// Recover the local paint direction at close range. Filter only between
// similarly coloured samples, keeping dark ink contours and alpha cut-outs.
// Small staggered marks follow the strongest local slope of the painted ink.
vec4 brush(sampler2D plate,vec2 uv){
    vec4 center=texture(plate,uv);
    if(pixel>=12. || center.a<.05)return center;
    vec2 size=vec2(textureSize(plate,0));
    vec2 xy=uv*size-.5;
    vec2 base=floor(xy);
    vec2 f=fract(xy);
    vec2 stepUV=1./size;
    vec2 start=(base+.5)*stepUV;
    vec4 a=texture(plate,start),b=texture(plate,start+vec2(stepUV.x,0.));
    vec4 c=texture(plate,start+vec2(0.,stepUV.y)),d=texture(plate,start+stepUV);
    vec3 weights=vec3(.27,.57,.16);
    vec2 slope=vec2(dot((b+d-a-c).rgb,weights),dot((c+d-a-b).rgb,weights));
    float strength=length(slope);
    float amount=1.-smoothstep(2.,12.,pixel);
    // Keep the bristle coordinate continuous across texel boundaries.
    vec2 q=xy*vec2(2.4,4.7);
    float dry=noise2(q+1.4*noise2(q*.31));
    vec2 fleck=vec2(dry,noise2(q.yx))-.5;
    vec2 k=smoothstep(vec2(.02),vec2(.98),f+.33*fleck*4.*f*(1.-f));
    vec4 paint=mix(mix(a,b,k.x),mix(c,d,k.x),k.y);
    float blend=1.-smoothstep(.15,.55,length(paint-center));
    paint=mix(center,paint,.86*blend);
    float line=noise2(vec2(xy.x*1.7+xy.y*3.1,xy.y*8.6)+dry);
    float pressure=(.042+.17*min(.56,strength))*(.61*(dry-.5)+.39*(line-.5));
    paint.rgb+=pressure*smoothstep(.03,.17,dot(center.rgb,weights));
    paint.a=center.a;
    return mix(center,paint,amount);
}
