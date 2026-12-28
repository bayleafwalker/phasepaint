// The same bank is seen directly and in the water. Each tree owns a
// tapered trunk, tiered sprays and a fixed root. Resolve tips at close range.
vec3 forest(vec2 p,vec3 under){
    if(p.y<12300.)return under;
    float ground=16840.+540.*(fb(vec2(p.x/1700.,4.))-.5);
    float grain=fb(p/vec2(57.,26.));
    float tips=noise2(floor(p/3.)*vec2(.31,.53));
    float sprigs=fb(vec2(p.x*.109,p.y*.214));
    vec3 base=mix(ink(0x102e36),ink(0x09172d),night);
    vec3 lit=mix(ink(0x52785a),ink(0x344964),night);
    vec3 c=under;
    float gust=wind*(.62*sin(seconds*1.14-p.x*.001)+.35*sin(seconds*1.97-p.x*.0031));
    for(int l=0;l<3;l++){
        float f=float(l),spacing=119.+42.*f;
        float bed=ground-1020.+f*538.+650.*(noise2(vec2(p.x/2650.,f))-.5);

        vec3 bark=mix(base,lit,grain*.34);
        bool hit=p.y>bed;
        for(int i=-1;i<=1;i++){
            float id=floor(p.x/spacing)+float(i);
            float a=hash21(vec2(id,3.+f)),b=hash21(vec2(id,7.+f));
            float grove=noise2(vec2(id*spacing/1780.,f+6.));
            float height=(295.+1190.*a)*(.25+1.25*grove);
            float t=(bed-p.y)/height;
            if(t<0. || t>=1.)continue;
            float dx=p.x-(id+.28+.44*b)*spacing;
            dx-=(gust*31.+(b-.5)*62.)*t*t;
            float width=min(height*(.14+.15*b),spacing*.92);
            float arm=abs(dx)/width;
            // Each bough droops at its tip and forks into needle clusters.
            float tier=t*(8.+6.*b)+arm*(.69+.38*a)+grain*.59+tips*.24;
            float whorl=fract(tier);
            float branch=hash21(vec2(id+f*130.,floor(tier)+step(0.,dx)*41.));
            float reach=(.22+.78*branch)*(.32+.68*(1.-whorl));
            float shape=mix(1.-t,sqrt(max(0.,1.-t*t)),smoothstep(.41,.78,b));
            float edge=shape*(.15+reach*.78+.32*(grain-.4))+.16*(grain+tips-.93)+.19*(sprigs-.49);
            if(arm>max(.024*(1.-t),edge))continue;
            float needles=clamp(.05+.22*branch+.44*grain+.23*tips-.25*dx/width+.17*t-.29*whorl,0.,1.);
            bark=mix(base,lit,floor(needles*9.)/9.);
            bark+=vec3(.13,.135,.08)*smoothstep(.55,.78,sprigs+.09*tips)*(.34+.66*needles);
            float frost=smoothstep(.43,.88,needles+arm*.14)*(1.-smoothstep(.15,.55,whorl));
            bark=mix(bark,mix(ink(0xc9dce1),ink(0x667997),night),snow*frost);
            hit=true;
        }
        if(hit)c=mix(bark,mix(ink(0x9796a3),ink(0x414d72),night),(.41-.17*f)+fog*.19);
    }
    float bank=ground+155.*(grain-.5)+38.*tips;
    if(p.y>bank){
        float cleft=fb(vec2(p.x*.008+p.y*.013,p.y*.031));
        float shelf=floor(clamp(.47*cleft+.38*grain+.15*tips,0.,.999)*7.)/7.;
        vec3 slate=mix(ink(0x3f5154),ink(0x273148),night);
        c=mix(base,slate,shelf);
        if(cleft>.61 && grain>.46)c+=vec3(.13,.11,.08)*(.43+.57*tips);
    }
    if(p.y>16300.){
        float wet=noise2(vec2(p.x/460.,5.));
        for(int i=-1;i<=1;i++){
            float id=floor(p.x/34.)+float(i);
            float b=hash21(vec2(id,84.)),a=hash21(vec2(id,42.));
            float h=(34.+167.*a)*wet;
            float t=(17074.-88.*b-p.y)/max(1.,h);
            if(t<=0. || t>=1.)continue;
            float blade=p.x-(id+b)*34.-t*t*(gust*23.+(a-.5)*32.);
            if(abs(blade)<(1.-t)*5.+.8)c=mix(base,lit,.21+.63*t);
        }
    }
    return c;
}
