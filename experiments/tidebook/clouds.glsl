// Coverage is shared with the land below so a cloud opening lights the same
// world-locked region in both places.
float cloudCover(vec2 p,float broad,float detail,float fine){
    float x=p.x/WORLD.x, y=p.y/WORLD.y;
    if(y>.555)return 0.;
    // Several lifted, unequal towers and long shelves leave clear windows of sky.
    float sweep=.045*sin(x*8.2+seconds*.018)+.025*sin(x*18.-.7);
    float shelf=.235+sweep;
    float towerA=.105*exp(-pow(abs(x-.205)/.125,2.));
    float towerB=.145*exp(-pow(abs(x-.685)/.145,2.));
    float towerC=.072*exp(-pow(abs(x-.91)/.085,2.));
    float roof=shelf+towerA+towerB+towerC;
    float bottom=.105+.018*sin(x*9.+.8)+.012*sin(x*21.);
    float envelope=smoothstep(bottom-.012,bottom+.025,y)*(1.-smoothstep(roof-.026,roof+.022,y));
    float threshold=.69-.38*cloud-.085*(towerA+towerB)*5.0+.035*sin(x*11.+seconds*.012);
    envelope=mix(envelope,1.-smoothstep(.38,.55,y),overcast());
    float mass=smoothstep(threshold-.045,threshold+.045,broad+.24*(detail-.5)+.11*(fine-.5));
    float deck=overcast();
    return envelope*mix(mass,1.,deck);
}
// Wind-swept cumulus banks, worked in world pixels so their silhouettes hold at fit.
vec3 clouds(vec2 p,vec3 c){
    float x=p.x/WORLD.x, y=p.y/WORLD.y;
    if(y>.555)return c;
    float drift=seconds*(34.+99.*wind);
    vec2 q=vec2((p.x-drift)/9200.,p.y/1720.);
    float broad=fb(q+vec2(0.,seconds*.0008));
    float detail=fb(q*vec2(2.15,3.8)+vec2(-seconds*.002,4.7));
    float fine=fb(q*vec2(5.2,8.4)+vec2(-seconds*.003,12.));
    float bottom=.105+.018*sin(x*9.+.8)+.012*sin(x*21.);
    float towerA=.105*exp(-pow(abs(x-.205)/.125,2.));
    float towerB=.145*exp(-pow(abs(x-.685)/.145,2.));
    float roof=.235+.045*sin(x*8.2+seconds*.018)+.025*sin(x*18.-.7)
              +towerA+.072*exp(-pow(abs(x-.91)/.085,2.));
    float deck=overcast();
    float cover=cloudCover(p,broad,detail,fine);
    if(cover<=.001)return c;

    // Relief reads as scalloped sunward lobes over a deep, cool rain belly.
    float ridge=fb(q*vec2(1.7,2.8)+vec2(.4,2.));
    float height=clamp((y-bottom)/max(roof-bottom,.001),0.,1.);
    float light=1.-night;
    vec3 pearl=mix(ink(0xa6bed0),ink(0xffd7a0),.24+.58*light);
    vec3 warm=ink(0xff9a70);
    vec3 shadow=mix(ink(0x46516f),ink(0x62506c),.25+.5*night);
    float underside=1.-smoothstep(.08,.55,height);
    vec3 face=mix(pearl,shadow,clamp(underside*.67+.12*(detail-.5),0.,.82));
    float sunward=clamp(1.25-abs(x-.39)*1.8,0.,1.)*(.25+.75*light);
    float rim=smoothstep(.56,.74,ridge+.14*detail+.12*height)*smoothstep(.15,.55,height);
    face=mix(face,warm,rim*sunward*.68);
    float shade=clamp((broad-.42)*.8+(detail-.5)*.24,0.,.2);
    face-=vec3(.11,.12,.08)*shade;
    // Sparse broken filaments trail downwind from the anvils.
    float filament=fb(q*vec2(3.2,9.)+vec2(-seconds*.004,21.));
    float wisps=smoothstep(.58,.78,filament)*(1.-smoothstep(.1,.34,height))*cover;
    face=mix(face,mix(ink(0xabb7c8),ink(0xffbd91),sunward*.5),wisps*.34);
    float lightwell=smoothstep(.22,.74,.53*broad+.29*detail+.18*fine+.23*y);
    vec3 lead=mix(ink(0x273953),ink(0x849cae),lightwell);
    vec3 frost=mix(ink(0x768ca9),ink(0xc6d4df),lightwell);
    vec3 bank=mix(lead,frost,smoothstep(.05,.81,snow));
    bank+=.08*(ridge-.5)+.055*(filament-.5);
    face=mix(face,bank,deck);
    face*=mix(vec3(1.),vec3(.17,.24,.46),night);
    // Let the moon graze nearby cloud edges without cutting a hole through them.
    float moonDistance=length(p-moonPoint());
    float moonPhase=.14+.86*(.5-.5*cos(TAU*lunar));
    float moonGlow=(1.-smoothstep(1800.,11000.,moonDistance))*night*moonPhase
                  *(1.-.88*deck);
    vec3 moonTint=mix(ink(0xe6c79c),ink(0xa9c8e5),deck);
    face=mix(face,moonTint,moonGlow*(.08+.3*rim));
    float opacity=cover*mix(min(1.,cloud*2.7),1.,deck);
    return mix(c,floor(face*43.+.5)/43.,opacity);
}
