// Side profile, seen through washi. The folded sleeve, inkwell and book
// share a single shadow. q is measured upwards from below the sill.
vec3 readingRoom(vec2 q,float n,vec3 paper){
    float turn=sin(.62*seconds+n*27.);
    float nod=smoothstep(.32,.93,turn);
    vec2 h=q-vec2(-1.7+.66*nod,35.6-.81*nod);
    h=mat2(1.,.24*nod,-.24*nod,1.)*h;
    float shadow=step(length((h-vec2(-.42,.51))/vec2(2.35,2.77)),1.);
    shadow=max(shadow,step(length((h-vec2(-2.39,2.22))/vec2(1.34,1.19)),1.));
    if(h.x>-.77 && h.x<1.73-.32*max(0.,-h.y-1.) && h.y> -2.46 && h.y<1.)shadow=1.;
    if(h.x>1. && h.x<2.22-abs(h.y+.48)*.84 && abs(h.y+.48)<1.02)shadow=1.;
    shadow=max(shadow,stroke(q,vec2(-2.8,31.),vec2(-2.25,34.),1.16));
    // Neck to bent shoulders, then a robe pooling on the seat.
    float back=-6.1+.036*pow(abs(q.y-22.),2.);
    if(q.y<31.96-.19*pow(abs(q.x+2.9),2.) && q.y>11. && q.x>back-1.6 && q.x<.12+.033*pow(abs(q.y-27.),2.))shadow=1.;
    shadow=max(shadow,stroke(q,vec2(-2.27,29.),vec2(.64,22.94),1.81));
    shadow=max(shadow,stroke(q,vec2(.64,22.94),vec2(3.57,24.51+.26*turn),1.06));
    // Let the writing arm press into the desk instead of ending in the lit
    // pane. This narrow aubergine contact follows the same held book gesture.
    shadow=max(shadow,stroke(q,vec2(.15,21.78),vec2(3.58,22.13+.20*turn),.82));
    shadow=max(shadow,stroke(q,vec2(3.32,24.59+.26*turn),vec2(4.93,24.9+.27*turn),.54));
    shadow=max(shadow,stroke(q,vec2(4.42,22.3),vec2(5.96+.44*turn,28.31),.16));
    if(q.y<20.82 || (q.y<22.02 && q.x>1.26 && q.x<8.25))shadow=1.;
    vec3 shade=mix(ink(0x382134),ink(0x784035),.31+.26*n+.15*sin(q.y*.27));
    return mix(paper,shade,shadow*.93);
}
