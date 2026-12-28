// Staggered timber galleries. Local units are twenty native picture pixels.
vec3 gallery(vec2 p,vec3 c,float cx,float sill,float width,float stories,float scale){
    vec2 v=(p-vec2(cx,sill))/scale;
    float x=abs(v.x);
    float h=-v.y;
    if(h<0. && x<width && h> -159.){
        float stone=fb(floor(p)*vec2(.042,.014));
        c=mix(ink(0x191b32),ink(0x624753),floor(stone*4.)*.25);
        if(mod(v.x,18.)<2.)c=ink(0x312233);
        if(h> -9.)c=ink(0x251e35);
    }
    if(x>width*1.6 || h< -4. || h>stories*74.+112.)return c;
    float level=clamp(floor(h/74.),0.,stories-1.);
    float w=width-level*7.;
    float y=h-level*74.;
    bool top=level==stories-1.;
    vec3 beam=ink(0x301c30), rail=ink(0xc14a36), gold=ink(0xffaf50);
    if(!top && x<w-5. && y>=42.){
        c=ink(0x261c30);
        if(mod(x,16.)<1.6)c=ink(0x64313c);
    }
    if(x<w && y<48.){
        float panel=floor((v.x+w)/25.);
        float across=mod(v.x+w,25.);
        float n=hash21(vec2(panel+cx,level+width));
        c=mix(ink(0x372039),ink(0x99473f),.68-.28*sign(v.x));
        if(y>7. && y<47. && across>3. && across<23. && x<w-5.){
            vec2 q=vec2(across-13.,y);
            float strength=step(n,.49+night*.18+.17*age+.07*sin(TAU*hour+panel));
            float heat=sin(seconds*.83+n*27.)*.1+.73;
            c=mix(ink(0x322941),mix(ink(0xf89132),ink(0xffea8a),heat),strength);
            if(y>38.||mod(y,11.)<.85)c*=.70;
            if(n>.4 && mod(q.x+9.,5.)<.75)c*=.54;
            // Each reader's head, shoulders, sleeve, moving book and desk.
            float bend=sin(seconds*(.52+n*.63)+n*32.);
            if(n<.25){
                if(mod(y,8.)<1.3||y<11.)c=beam;
                else if(mod(q.x,3.)<1.9 && mod(y,8.)<4.+hash21(floor(q/vec2(3,8)))*3.)c=mix(beam,rail,n*3.);
            }else if(n<.54){
                q.x*=n<.38?-1.:1.;
                q.x+=sin(seconds*.37+n*312.)*3.;
                vec2 head=q-vec2(1.+bend,27.+bend*.65);
                if(length(head)<3.15 || length(head-vec2(-1.,3.))<1.6)c=beam;
                if(abs(q.x)<4.+(23.-y)*.19 && y>11.&&y<24.)c=ink(0x532c36);
                if(stroke(q,vec2(-1,21),vec2(-7,17.+bend*2.),1.3)>.5)c=beam;
                if(stroke(q,vec2(-8,15),vec2(-4,16.+bend*3.),.76)>.5)c=ink(0xffedb5);
                if(y<14.)c=beam;
            }
        }
        if(across<3. || x>w-5.)c=x>w-2.?gold:rail;
        if(y<9. || y>44.)c=beam;
        if(abs(y-6.)<1.5||abs(y-42.)<1.)c=rail;
    }
    if(x<w+9. && abs(y)<4.)c=y>1.?gold:beam;
    if(x<w+6. && y<14. && y>0. && (mod(x,11.)<1.6||y>12.))c=rail;
    // Curved tiled hips and raised wing tips, bounded to their own eave.
    float span=w*1.47;
    float u=x/span;
    float rise=top?62.:26.;
    float roof=47.+rise*(1.-u)*(1.-u)+17.*pow(min(1.,u),8.);
    if(u<1. && y>roof-12. && y<roof+2.){
        c=y<roof-8.?ink(0x160f22):ink(0x19334a);
        if(mod(v.x+floor(y/4.),6.)<1.5)c=ink(0x395160);
        if(abs(y-roof)<1.9)c=v.x<0.?ink(0xf08b4f):ink(0x985456);
        if(abs(y-roof+8.)<1.2)c=ink(0xc94330);
    }
    if(top && u<.96 && y>42. && y<roof-12.){
        c=ink(0x1b253e);
        if(mod(x,6.)<1.8)c=ink(0x334156);
    }
    if(top && x<2. && y>104. && y<157.)c=gold;
    if(top && y>112. && y<138. && x<(138.-y)*.27 && mod(y,6.)<2.)c=beam;
    if(top && length(vec2(x,y-151.))<4.)c=ink(0xffe68c);
    float dx=x-span*.88;
    float dy=y-(37.+4.*sin(cx+level));
    if(abs(dx)<1. && dy>0. && dy<20.)c=beam;
    vec2 lamp=vec2(dx,dy*.68);
    c+=gold*.33/(1.+dot(lamp,lamp)*.009);
    if(length(lamp)<4.4)c=ember(level*4.+cx);
    return c;
}
vec3 harbour(vec2 p,vec3 under){
    vec2 q=p/20.;
    float x=q.x,y=q.y;
    if(x<1640.)return under;
    vec3 c=under;
    float hills=fb(floor(q/2.)*vec2(.014,.0038));
    float ledge=924.-323.*smoothstep(1690.,2530.,x)-129.*smoothstep(2470.,2850.,x)
             +155.*smoothstep(2900.,3280.,x)-170.*(hills-.5);
    float tooth=fb(vec2(x/16.,.3));
    if(y>ledge-43.*tooth){
        float seam=fb(vec2((x+y*.22)/94.,y/380.));
        float facet=fb(floor(q/2.)*vec2(.049,.016));
        float shade=floor((seam*.76+facet*.24)*8.)/8.;
        c=mix(ink(0x0b162b),ink(0x675269),shade);
        if(seam>.62)c=mix(c,ink(0xb76659),.28);
        if(y<ledge+27.){
            c=mix(ink(0x0d2937),ink(0x45827a),floor(facet*6.)/6.);
            if(tooth>.65&&facet>.59)c=ink(0xc66749);
        }
    }
    // A lantern in the high archive answers a growing orchard.
    c=gallery(q,c,3030.,624.,85.,3.,1.);
    c=gallery(q,c,2740.,565.,108.,5.,1.16);
    c=gallery(q,c,2480.,661.,73.,3.,.85);
    c=gallery(q,c,2210.,745.,94.,3.,1.);
    c=gallery(q,c,3325.,695.,114.,4.,.88);
    // Timber footbridge with piers and several differently paced walkers.
    if(x>2130.&&x<2910.){
        float d=clamp((x-2130.)/780.,0.,1.);
        float deck=769.-147.*d-48.*sin(d*3.141593);
        float b=y-deck;
        float pier=mod(x-2130.,78.);
        if(b>0. && (pier<9.||b<8. || b<62.-sqrt(max(0.,1521.-(pier-39.)*(pier-39.)))))
            c=pier<2.5?ink(0xb65643):ink(0x211d30);
        if(b<0. && b> -23. && (mod(pier,13.)<2. || b< -20.))c=ink(0xb53f31);
        if(abs(b+21.)<1.)c=ink(0xffb35d);
        if(b<0. && b> -38.){
            for(int j=0;j<4;j++){
                float f=float(j);
                float wx=fract(seconds*(.008+f*.0013)+f*.27);
                vec2 v=vec2((d-wx)*780.,b);
                float stepY=sin(seconds*5.+f);
                if(abs(v.x)<6. && b> -22. && b< -5.)c=ink(0x2a172e);
                if(length(v+vec2(0,25))<4.4)c=ink(0x251526);
                if(stroke(v,vec2(0,-7),vec2(5.*stepY,0),1.6)>.5 || stroke(v,vec2(0,-7),vec2(-5.*stepY,0),1.6)>.5)c=ink(0x1d1521);
                if(length(v-vec2(7.,-17.+stepY))<3.)c=ink(0xffdb70);
            }
        }
    }
    // Densely inhabited slope, receding rooflines instead of a retaining wall.
    if(y>545.){
        for(int j=0;j<2;j++){
            float f=float(j);
            float site=floor((x+87.*f)/165.);
            float a=hash21(vec2(site,7.+f));
            float center=site*165.+83.-87.*f;
            float base=843.-112.*f+27.*a;
            if(center>1940.+215.*f && (f==0. || center>2930.))
                c=gallery(q,c,center,base,75.+a*16.,1.+floor(a*2.),.57);
        }
    }
    return c;
}
