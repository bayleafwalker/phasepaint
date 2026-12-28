// Slant precipitation in world coordinates. A skewed lattice follows wind
// so a streak cannot end abruptly at the wall of its own cell.
vec3 weather(vec2 p,vec3 c){
    float veil=fog*(1.-.63*overcast())*(.18+.41*exp(-abs(p.y-SEA)*.00048));
    float low=fb(p/vec2(7300.,900.)-vec2(seconds*.045,0.));
    vec3 pearl=mix(ink(0xe4ddd2),ink(0x758cb0),night);
    c=mix(c,pearl,veil*(.5+.72*low));
    if(rain+snow<.001)return c;
    for(int i=0;i<2;i++){
        float f=float(i);
        // Keep the fall angle coherent; gusts change it slowly over distance
        // instead of making every neighboring streak point a different way.
        float gust=.5+.5*sin(p.y*.00019+seconds*.17+f*2.1);
        float pitch=clamp(.035+wind*(.11+.045*gust),.025,.20);
        vec2 q=vec2(p.x-p.y*pitch,p.y);
        float speed=mix(7600.,820.,snow)*(1.+f*.38);
        q.y-=seconds*speed;
        vec2 size=vec2(430.+f*390.,1500.+f*850.);
        vec2 id=floor(q/size);
        float seed=hash21(id+f*72.);
        vec2 v=mod(q,size)-size*(.18+.64*vec2(hash21(id+43.),seed));
        // Broad, soft bands give the field uneven density without hard seams.
        float band=.72+.28*sin(p.y*.00072+f*1.7+seconds*.09);
        float rainChance=clamp(rain*band*(.68+.54*hash21(id+91.)),0.,.94);
        float streakWidth=(7.+f*4.)*(.65+.7*hash21(id+17.));
        float streakLength=(120.+f*105.)*(.7+.6*hash21(id+29.));
        if(seed<rainChance && abs(v.x)<streakWidth && abs(v.y)<streakLength)
            c=mix(c,pearl,rain*(.13+f*.10));
        float drift=27.*sin(seconds*.34+seed*6.2+f*1.8);
        v.x+=drift;
        float flakeRadius=(13.+f*12.)*(.65+.8*hash21(id+61.));
        if(length(v)<flakeRadius)c=mix(c,pearl,snow*(.60+f*.24));
    }
    return c;
}
