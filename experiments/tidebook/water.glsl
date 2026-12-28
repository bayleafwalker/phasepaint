// One lookup of the sky and city for either a direct ray or a reflected one.
// Keep the displacement in short perspective bands just on the water.
vec3 estuary(vec2 p){
    float depth=(p.y-SEA)/(WORLD.y-SEA);
    bool mirror=depth>=0.;
    vec2 q=p;
    float glint=0., crest=0.;
    if(mirror){
        float row=floor(140.*log(1.+max(0.,depth)*7.));
        float dx=(1.+depth*4.);
        vec2 st=vec2(floor(p.x/(16.*dx))*.037,row);
        float wind=noise2(st+vec2(-seconds*.39,0.))-.5;
        float echo=noise2(st*vec2(2.4,1.)+vec2(seconds*.64,8.))-.5;
        float chop=wind+.35*echo;
        q.y=SEA-1.-abs((p.y-SEA)*1.12+dx*chop*380.);
        q.x=clamp(p.x+floor(dx*wind*32.)*16.,0.,WORLD.x-1.);
        glint=wind+.3*echo+.04*sin(seconds*.9+row);
        crest=hash21(vec2(row,35.));
    }
    q=floor(q);
    vec3 c=harbour(q,sky(q));
    if(!mirror)return c;
    float strength=.45+.21*depth+.22*crest;
    vec3 deep=mix(ink(0x115265),ink(0x07192f),min(1.,depth*.9+night*.45));
    float warm=smoothstep(.22,.55,c.r-c.b*.45);
    c=mix(c*vec3(.88,.87,.96),deep,strength*(1.-warm*.52));
    c+=vec3(.03,.13,.14)*floor(glint*5.)*.17;
    float trail=1.-smoothstep(600.,3900.+depth*6900.,abs(p.x-WORLD.x*.39));
    if(glint>.31-trail*.19 && crest>.37)
        c=mix(c,mix(ink(0x46a6a6),ember(crest*15.),trail),.46+trail*.27);
    if(glint>.42 && crest>.64)c+=ink(0x8bcfca)*.47;
    return c;
}

// A released paper light eventually puts out roots. They remember the ink
// of their seed even after the tide has floated the hull away.
vec3 roots(vec2 p,vec3 under,vec4 lamp){
    float grown=lamp.z;
    vec2 v=p-lamp.xy;
    if(abs(v.x)>4800. || v.y < -7800. || v.y>5400.)return under;
    float seed=hash21(lamp.xy);
    float drift=sin(seconds*.75+seed*TAU)*(1.-grown)*27.+tide*86.;
    v.y-=drift;
    vec2 a=v;
    bool echo=a.y>30.;
    if(echo){
        a.y=-a.y*1.6;
        a.x+=floor((noise2(vec2(floor(v.y/42.),seconds*.58))-.5)*18.)*18.;
    }
    float h=290.+5700.*grown*(.76+seed*.24);
    vec3 c=under;
    float head=a.x+sin(seed*TAU)*h*.14;
    vec3 light=ember(seed*16.+lamp.w*5.);
    float r=length(vec2(head,a.y+h));
    c+=light*.39/(1.+r*r/185000.);
    float u=clamp(-a.y/h,0.,1.);
    float bend=sin(seed*TAU)*h*.14*u;
    vec2 stem=vec2(a.x+bend,a.y);
    if(abs(stem.x)<(122.-u*82.)*grown && -a.y<h && a.y<0.)
        c=stem.x<0.?ink(0xb7673f):ink(0x271c36);
    for(int j=1;j<=7;j++){
        float f=float(j);
        float k=.19+f*.092;
        float open=smoothstep(.055*f,.055*f+.38,grown);
        if(open==0.)continue;
        float side=(j%2==0?1.:-1.);
        float span=side*(2420.-f*166.)*open;
        vec2 b=vec2(-sin(seed*TAU)*h*.14*k,-k*h);
        vec2 tip=b+vec2(span,-abs(span)*(.5+hash21(lamp.xy+f)*.53));
        vec2 elbow=mix(b,tip,.49)+vec2(0.,abs(span)*.18);
        if(max(stroke(a,b,elbow,64.*open),stroke(a,elbow,tip,40.*open))>.5)c=ink(0x553545);
        vec2 d=a-tip;
        d.x+=26.*sin(seconds*.71+seed*3.+f);
        if(abs(d.x)<930. && abs(d.y)<760.){
            vec2 leaf=floor(d/vec2(95.,69.));
            float n=hash21(leaf+lamp.xy);
            if(length(d*vec2(.78,1.))<open*(385.+290.*n)){
                c=mix(ink(0x196267),ink(0x7bc398),n);
                if(n>.81-.43*lamp.w)c=mix(ink(0xe75743),light,n);
            }
        }
        if(length(d)<open*(50.+89.*lamp.w))c=light;
    }
    if(r<160.+lamp.w*75.)c=r<115.?ink(0xfff5c2):light;
    if(abs(a.x)<(390.+a.y*1.5)*(1.-grown) && a.y<=0. && a.y>-129.)
        c=a.x<0.?ink(0xffcb83):ink(0xd3523a);
    if(echo)return mix(under,c,.48);
    return c;
}
vec3 orchard(vec2 p,vec3 c){
    for(int i=0;i<12;i++){
        if(i>=count)break;
        c=roots(p,c,lamps[i]);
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
