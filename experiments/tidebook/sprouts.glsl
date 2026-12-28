// A planted light unfolds as a windswept paper tree. The same geometry is
// evaluated upside down below the waterline so its broken reflection stays
// tied to the living silhouette.
float ltSeg(vec2 p, vec2 a, vec2 b, float r) {
    vec2 v=b-a;
    float t=clamp(dot(p-a,v)/max(dot(v,v),.001),0.,1.);
    return length(p-a-v*t)-r;
}
float ltArc(vec2 p, vec2 a, vec2 b, float bow, float width) {
    vec2 m=(a+b)*.5+vec2(bow,abs(b.x-a.x)*.13);
    return min(ltSeg(p,a,m,width),ltSeg(p,m,b,width*.72));
}
float ltPetal(vec2 p, float r, float angle) {
    vec2 q=vec2(p.x*cos(angle)+p.y*sin(angle),-p.x*sin(angle)+p.y*cos(angle));
    return length(vec2(q.x*.74,q.y*1.18))-r;
}
vec2 ltOnArc(vec2 a,vec2 b,float bow,float t){
    vec2 m=(a+b)*.5+vec2(bow,abs(b.x-a.x)*.13);
    return t<.5?mix(a,m,2.*t):mix(m,b,2.*t-1.);
}
vec2 ltTrunkPoint(float t, float size, vec2 low, vec2 shoulder, vec2 top) {
    return t<.48 ? ltOnArc(low,shoulder,-125.*size,t/.48)
                 : ltOnArc(shoulder,top,155.*size,(t-.48)/.52);
}
vec3 ltPlant(vec2 a, vec3 under, float grown, float bloom, float seed, float reflected) {
    float stage=smoothstep(.02,.98,grown);
    float size=mix(.24,1.08,stage);
    float gust=wind*(.62*sin(seconds*.72+seed*TAU)+.38*sin(seconds*.31+seed*19.));
    float sway=gust*size*145.;
    a.x-=sway*(clamp(-a.y/4800.,0.,1.));
    vec3 c=under;
    vec3 bark=ink(0x302438), barklit=ink(0x895148);
    vec3 coral=ink(0xe86a50), gold=ink(0xffc36e), cream=ink(0xfff0bb);
    float mature=smoothstep(.30,.94,grown);
    float old=smoothstep(.68,1.,grown);
    vec2 root=vec2(0.,-50.*size);
    vec2 top=vec2(80.*size,-(620.+4350.*size));
    vec2 shoulder=vec2(-100.*size,-(300.+2350.*size));
    vec2 low=vec2(160.*size,-(190.+1180.*size));
    // A broad folded hull, stitched in dark thread, remains legible as the shoot rises.
    vec2 h=a-vec2(0.,-22.*size);
    float hull=abs(h.x)-mix(92.,330.,size)*(1.-.24*abs(h.y)/120.);
    if(abs(h.y)<mix(28.,112.,size) && hull<0.) {
        c=mix(ink(0xa94e42),ink(0xe49a60),smoothstep(-mix(92.,330.,size),0.,h.x));
        if(abs(abs(h.x)-mix(92.,330.,size))<10.)c=ink(0x351e31);
        if(abs(h.y+abs(h.x)*.24)<9.)c=ink(0xffd18a);
    }
    // Bent trunk with an old-wood shadow and a narrow moonlit paper edge.
    float trunk=ltArc(a,root,low,95.*size,88.*size);
    trunk=min(trunk,ltArc(a,low,shoulder,-125.*size,64.*size));
    trunk=min(trunk,ltArc(a,shoulder,top,155.*size,41.*size));
    if(trunk<0. && a.y<0.) {
        float grain=fb(floor(a/vec2(42.,31.))*vec2(.07,.09)+seed*13.);
        c=mix(bark,barklit,step(.66,grain)*.52);
        if(abs(trunk)<8. && grain>.43)c=mix(c,ink(0xd38a61),.65);
        float rim=1.-smoothstep(-24.,82.,a.x+95.*size);
        c=mix(c,ink(0xb98670),rim*(.12+.25*night));
    }
    // Unequal branch tiers sweep upward and curl into the sea wind.
    for(int i=0;i<10;i++) {
        float f=float(i);
        float t=(f+.17+.56*hash21(vec2(seed,f)))/10.;
        float growth=smoothstep(.035+t*.12,.10+t*.22,grown);
        float side=(mod(f,2.)<1.)?-1.:1.;
        vec2 base=ltTrunkPoint(.13+t*.80,size,low,shoulder,top);
        float habit=hash21(vec2(seed*31.,f+3.));
        float reach=(850.+(1.-t)*1450.)*size*growth*(.58+.55*habit);
        vec2 tip=base+vec2(side*reach+gust*reach*.13,-(250.+reach*(.34+.16*hash21(vec2(seed*97.,f)))));
        vec2 elbow=mix(base,tip,.52)+vec2(-side*reach*.11,-reach*.16);
        float branch=min(ltArc(a,base,elbow,side*reach*.10,34.*size*growth),
                         ltArc(a,elbow,tip,-side*reach*.08,19.*size*growth));
        if(branch<0. && a.y<0.)c=mix(bark,barklit,.28+.25*night);
        // Short forks grow directly from each limb, keeping every spray joined to the scaffold.
        for(int twig=0;twig<2;twig++) {
            float u=.48+.22*float(twig);
            vec2 fork=ltOnArc(elbow,tip,-side*reach*.08,u);
            float fs=side*(twig==0?-1.:1.);
            vec2 forkTip=fork+vec2(fs*reach*(.20-.035*float(twig)),-reach*(.20+.04*float(twig)));
            float twigD=ltArc(a,fork,forkTip,fs*reach*.035,10.*size*growth);
            if(twigD<0. && a.y<0.)c=mix(bark,barklit,.34);
        }
        // Paper leaves gather in uneven fans, thinning toward the youngest tips.
        vec2 leafq=a-tip;
        if(abs(leafq.x)<1200. && abs(leafq.y)<860. && growth>.01){
            vec2 tuft=floor(leafq/vec2(27.,22.));
            float bunch=fb(tuft*.14+vec2(f*7.,seed*11.));
            float fleck=hash21(tuft+f);
            float fan=length(vec2(leafq.x*.74,leafq.y*1.29+leafq.x*.19*side+107.*size));
            float radius=(89.+780.*bunch+140.*fleck)*size*growth*(.48+.52*mature);
            if(fan<radius){
                float exposure=clamp(.24+.78*bunch+.36*fleck-leafq.y*.0011,0.,1.);
                vec3 verdant=mix(ink(0x122933),ink(0x84824d),exposure*exposure);
                vec3 flush=mix(ink(0x6a3433),ink(0xf59854),exposure);
                c=mix(verdant,flush,old*smoothstep(.57,.74,bunch+.15*fleck));
                c*=mix(vec3(1.),vec3(.39,.48,.72),night);
                if(fleck>.92 && exposure>.73)c=mix(c,gold,.42+.45*bloom);
            }
        }
        // Fine lantern buds: ribbed husks, a warm heart, and petals only as
        // the remembered bloom ripens. Every cup hangs from a visible twig.
        vec2 bud=tip+vec2(side*18.*size,24.*size);
        vec2 bd=a-bud;
        float br=length(bd*vec2(.82,1.18));
        float budR=(59.+74.*mature)*size*growth;
        if(br<budR) {
            float rib=abs(bd.x+sin(bd.y*.07+f)*9.*size);
            c=mix(ink(0x8c4c48),ink(0xe38a57),1.-smoothstep(0.,20.*size,rib));
            if(bd.y< -4.*size)c=mix(c,ink(0xffd98e),.7);
        }
        float open=growth*bloom*(.35+.65*old);
        if(open>.015 && br<210.) {
            vec2 pc=bud+vec2(0.,-budR*.48);
            vec2 pd=a-pc;
            float radius=(27.+42.*mature)*size*open;
            for(int pet=0;pet<5;pet++) {
                float ang=float(pet)*1.256637+seed*TAU+seconds*.035;
                float d=ltPetal(pd-vec2(cos(ang),sin(ang))*radius*.58,radius*.58,ang);
                if(d<0.)c=mix(c,pet%2==0?coral:ink(0xf49a68),.80);
            }
            if(length(pd)<radius*.38)c=cream;
        }
    }
    // The seed lantern sits in the crown's heart; its halo breathes against
    // moonlit bark without washing out the inked edges.
    float halo=length(a-top);
    c+=gold*(.11+.10*night)/(1.+halo*halo/210000.);
    float core=length((a-top)*vec2(.82,1.1));
    if(core<125.+55.*size)c=core<92.+35.*size?cream:gold;
    if(core<155.*size && core>78.*size && hash21(floor(a/24.))>.56)c=ink(0xffe6a1);
    if(trunk<0. && rain>.12 && a.y<0. && a.y>-4300.*size) {
        float drop=fract((a.x*.013+a.y*.021+seconds*(3.+rain*5.))*.19);
        if(drop<.035 && abs(fract(a.x*.0017+seed)-.5)<.018)c=mix(c,ink(0x8ec9c5),.55*rain);
    }
    if(trunk<0. && snow>.18 && a.y<0. && a.y>-4200.*size && hash21(floor(a/vec2(51.,43.)))>.87)
        c=mix(c,ink(0xc3d4d0),snow*.48);
    return mix(under,c,reflected);
}
vec3 lanternTree(vec2 p,vec3 under,vec4 lamp){
    vec2 v=p-lamp.xy;
    float grown=clamp(lamp.z,0.,1.);
    float bloom=clamp(lamp.w,0.,1.);
    float reach=2150.+grown*5300.;

    float seed=hash21(lamp.xy);
    float drift=sin(seconds*.75+seed*TAU)*(1.-grown)*27.+tide*86.;
    // A mat of willow roots emerges around the old paper hull. Perspective
    // shortens the distant plants and their reflected silhouettes equally.
    float perspective=mix(.53,1.14,smoothstep(SEA,WORLD.y,lamp.y));
    v.y-=drift;
    v/=perspective;
    if(abs(v.x)>2750.+grown*2200. || v.y< -reach-700. || v.y>reach*.65+500.)return under;
    float mat=smoothstep(.22,.82,grown);
    if(mat>.001 && abs(v.y)<880. && abs(v.x)<2350.){
        float grit=fb(floor(v/vec2(23.,17.))*.19+seed*21.);
        float sand=hash21(floor(v/vec2(32.,24.)));
        float shore=length(vec2(v.x,v.y*4.4))-(720.+1190.*grit+240.*sand)*mat;
        if(shore<0.){
            vec3 moss=mix(ink(0x34212a),ink(0xc2884f),grit*grit+.18*sand);
            if(v.y<0.)moss=mix(moss,ink(0x858551),smoothstep(.41,.78,grit));
            under=moss*mix(vec3(1.),vec3(.48,.52,.71),night);
        }else{
            float fringe=1.-smoothstep(0.,370.,shore);
            under=mix(under,ink(0xb7abb0),fringe*mat*.4*sand);
        }
        if(v.y<0.){
            vec2 rootTip=vec2(790.*mat,0.);
            if(ltArc(vec2(abs(v.x),v.y),vec2(72.,-710.*mat),rootTip,-190.*mat,94.*mat)<0.)
                under=mix(ink(0x291e27),ink(0x885940),grit);
        }
    }
    if(v.y>0.) {
        vec2 echo=vec2(v.x+floor((noise2(vec2(floor(v.y/42.),seconds*.58))-.5)*18.)*18.,-v.y*1.46);
        vec3 reflected=ltPlant(echo,under,grown,bloom,seed,.65);
        float fade=smoothstep(60.*mat,270.*mat+1.,v.y)*(1.-smoothstep(reach*.36,reach*.65+480.,v.y));
        return mix(under,reflected,fade);
    }
    return ltPlant(v,under,grown,bloom,seed,1.);
}
