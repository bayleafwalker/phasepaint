// A small room held inside its paper screen. q is the window's local view:
// x in [-10,10], y in [7,47], with y rising toward the lintel.
vec3 readingRoom(vec2 q,float n,vec3 c){
    if(q.x < -10. || q.x > 10. || q.y < 7. || q.y > 47.) return c;

    vec3 inkRoom=ink(0x281b2b);
    vec3 wood=ink(0x71333a);
    vec3 warmWood=ink(0xd05c3d);
    vec3 page=ink(0xffe6a0);
    vec3 skin=ink(0xe99362);
    float sway=sin(seconds*(.65+n*.23)+n*31.7);
    float turn=sin(seconds*.29+n*55.);
    float activity=fract(n*7.31);
    bool standing=activity>.69;
    bool reaching=activity>.38 && activity<.69;
    bool leaning=activity<.18;

    // Shelves, desk and a thin golden pool of lamplight anchor each figure.
    if(q.y>39. && q.x< -5. && q.x> -9.){
        c=inkRoom;
        if(mod(q.y+floor(q.x),5.)<1.1)c=warmWood;
        if(mod(q.x+9.,2.8)<.65 && q.y<45.)c=page;
    }
    if(q.y<13.2){
        c=wood;
        if(abs(q.y-13.2)<.8)c=warmWood;
        if(mod(q.x+10.,6.)<.7)c=inkRoom;
    }
    // Reader's silhouette is built from connected head, neck, torso and limbs.
    float hx=leaning?-2.8: (standing?2.5:1.0+turn*.75);
    float hy=standing?34.4:31.2+turn*.35;
    float head=length((q-vec2(hx,hy))/vec2(1.75,2.25));
    float hair=length((q-vec2(hx-.15,hy+.55))/vec2(1.95,1.55));
    if(head<1.) c=skin;
    if(hair<1. && q.y>hy-.3)c=ink(0x25182b);
    if(head<1. && q.x>hx+.9)c=ink(0x31202f); // face turned toward the page

    float shoulderY=standing?29.4:27.5;
    if(abs(q.x-hx)<.94 && q.y>=shoulderY-.4 && q.y<hy-1.)c=wood;
    float torsoHalf=standing?3.0:3.35;
    float torso=abs(q.x-hx)+max(0.,q.y-shoulderY)*.18;
    if(q.y>18. && q.y<shoulderY && torso<torsoHalf)c=ink(0x4a2834);
    if(q.y>22. && q.y<shoulderY && abs(q.x-hx)<.65)c=wood;
    // Sleeves reach to the book or extend to the shelves; elbows stay attached.
    vec2 shoulder=vec2(hx+(leaning?1.8:1.),shoulderY-1.);
    vec2 elbow=standing?vec2(hx+4.0,24.5):vec2(hx+3.1,22.8+sway*.45);
    vec2 hand=standing?vec2(hx+5.1,27.0):vec2(hx+4.0,17.2+sway*.35);
    if(reaching){ elbow=vec2(-4.3,34.2+sway*.35); hand=vec2(-6.8,39.2+sway*.55); }
    if(stroke(q,shoulder,elbow,1.55)>.5)c=ink(0x542a36);
    if(stroke(q,elbow,hand,1.05)>.5)c=ink(0x3a2231);
    if(length(q-hand)<1.05)c=skin;
    // Lower half resolves into a stable seated stool or standing legs.
    if(standing){
        if(stroke(q,vec2(hx-1.2,19.),vec2(hx-1.8,13.4),.9)>.5 ||
           stroke(q,vec2(hx+1.1,19.),vec2(hx+2.2,13.4),.9)>.5)c=ink(0x2b1b2c);
    }else{
        if(q.y>15. && q.y<20. && abs(q.x-(hx-1.))<3.6)c=ink(0x54303a);
        if(stroke(q,vec2(hx-1.8,17.),vec2(hx-3.1,13.2),.95)>.5 ||
           stroke(q,vec2(hx+1.4,17.),vec2(hx+2.9,13.2),.95)>.5)c=ink(0x2b1b2c);
    }
    // Open book with a visible page crease, kept in the same reach as the hands.
    vec2 book=vec2(4.0,17.0+sway*.22);
    if(!standing && abs(q.y-book.y)<1.25 && abs(q.x-book.x)<3.15){
        c=page;
        if(abs(q.x-book.x)<.45)c=warmWood;
        if(abs(q.y-book.y)<.22)c=ink(0xfff0bd);
        if(abs(q.x-book.x)>1.1 && mod(q.y+floor(q.x*1.7),.9)<.2)c=ink(0xc87855);
    }
    // Little shaded lamp and its light resting on the writing surface.
    vec2 lamp=vec2(-5.4,16.0);
    if(length((q-lamp)/vec2(1.15,1.5))<1.)c=ink(0xffc15c);
    if(abs(q.x-lamp.x)<.55 && q.y<14.2)c=ink(0x281b2b);
    if(q.x>-3. && q.x<6. && q.y>13.3 && q.y<15.2){
        float glow=(1.-abs(q.x+1.))/9.;
        c=mix(c,ink(0xffd277),clamp(glow*.32,0.,.32));
    }
    // A pinprick catches the eye; breathing light never erases the paper.
    if(length(q-(vec2(hx+.85,hy+.2)))<.34)c=ink(0xffd58b);
    return c;
}
