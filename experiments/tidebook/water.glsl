vec3 orchard(vec2 p,vec3 c){
    for(int i=0;i<12;i++){
        if(i>=count)break;
        c=lanternTree(p,c,lamps[i]);
    }
    return c;
}

// A returning viewer sends paper messengers from their own planting sites.
// Flights are behind the tree in front, with an empty interval between tides.
vec3 letters(vec2 p,vec3 c){
    if(p.y>SEA || p.x<17000.)return c;
    for(int i=0;i<12;i++){
        if(i>=count)break;
        vec4 l=lamps[i];
        if(visits[i]<1.)continue;
        float seed=hash21(l.xy);
        float flight=fract(seconds/(67.+seed*21.)+seed*.31)*1.41;
        if(flight>1.)continue;
        vec2 post=mix(vec2(l.x,SEA+380.),vec2(54650.,5880.),flight);
        post.y-=sin(flight*TAU*.5)*7600.;
        vec2 q=p-post;
        if(abs(q.x)>4100. || abs(q.y)>1800.)continue;
        for(int j=0;j<6;j++){
            float f=float(j);
            if(f>=visits[i])break;
            vec2 d=q-vec2(-f*652.,sin(f*3.9)*500.+f*167.);
            float a=abs(d.x);
            float flap=sin(seconds*3.8+seed*TAU-f*.94);
            float wing=flap*(a*.84)-a*a*.0019;
            if(a<215. && abs(d.y-wing)<9.+(215.-a)*.16)
                c=d.y<wing?ink(0xffedb5):ink(0xef7045);
            if(length(d*vec2(.52,1.))<36.)c=ink(0xffea9f);
        }
    }
    return c;
}
