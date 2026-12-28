// Reflected scenery keeps the same scene lookup as the dry composition. Slow,
// continuous displacement bends it into the estuary instead of slicing it into rows.
vec3 currents(vec2 p){
    float coast=SEA-245.*noise2(vec2(p.x*.00061,12.))-115.*noise2(vec2(p.x*.003,2.))-38.*noise2(vec2(p.x*.017,11.));
    bool water=p.y>=coast;
    float depth=clamp((p.y-SEA)/(WORLD.y-SEA),0.,1.);
    if(!water){
        vec2 s=floor(p);
        return harbour(s,sky(s));
    }

    float energy=.30+.52*wind+.34*rain;
    float reach=.58+depth*.92;
    vec2 waveP=vec2(p.x*.00019-seconds*(.018+.035*wind), depth*2.7+seconds*.009);
    float broad=noise2(waveP)-.5;
    float middle=noise2(waveP*vec2(2.17,1.63)+vec2(7.4,-seconds*.013))-.5;
    float fine=noise2(waveP*vec2(5.3,3.8)+vec2(-3.1,seconds*.021))-.5;
    float undulation=(broad*.70+middle*.23+fine*.07)*energy;
    float phaseWarp=(noise2(vec2(p.x*.000075+seconds*.008,depth*1.9))- .5)*2.1;

    // The slight cross-current and warped phase keep long wavelets from lining up.
    float longWave=sin(p.x*.00034+depth*7.1+phaseWarp-seconds*(.025+.055*wind));
    float crossWave=sin(p.x*.00083-depth*4.3+phaseWarp*1.7+seconds*.041);
    float displacement=(undulation*410.+longWave*(48.+depth*78.)+
                        crossWave*(13.+depth*24.))*reach;
    // Foreshortened facets disturb the reflected ray before any light is sampled.
    vec2 slope=vec2(p.x*.0021,p.y*.019);
    slope.y+=1.3*middle+.7*sin(p.x*.00087+seconds*.39);
    float crest=noise2(slope+vec2(-seconds*.39,seconds*.67));
    float chop=noise2(slope*vec2(2.4,1.95)+vec2(seconds*.61,-seconds*.95));
    float facet=.67*crest+.33*chop-.5;
    displacement+=facet*(530.+depth*1950.)*(.46+energy);
    displacement*=smoothstep(0.,520.,p.y-coast);
    vec2 q;
    q.x=p.x+displacement*1.55+sin(depth*5.2+phaseWarp)*depth*35.;
    q.y=coast-1.-(p.y-coast)*(1.02+.025*undulation)-displacement;
    q=clamp(floor(q),vec2(0.),vec2(WORLD.x-1.,coast-1.));
    vec3 reflected=harbour(q,sky(q));

    vec3 deep=mix(ink(0x123b49),ink(0x091b30),smoothstep(.10,.95,depth)*(.55+.35*night));
    float luminance=dot(reflected,vec3(.30,.48,.22));
    vec3 c=mix(reflected*vec3(.65,.79,.86),deep,.36+.20*depth-luminance*.21);

    // Broken, elongated glints ride two independently warped fields; no row mask.
    vec2 streakP=vec2(p.x*.00145+depth*.17+seconds*(.022+.05*wind),
                      depth*79.+undulation*2.4);
    float warp=noise2(streakP*vec2(.73,1.11)+vec2(1.7,-seconds*.012));
    streakP.y+= (warp-.5)*1.45;
    float streakField=.64*noise2(streakP)+.36*noise2(streakP*vec2(2.4,1.8)+vec2(4.2,seconds*.019));
    float streaks=smoothstep(.64,.79,streakField)*smoothstep(.08,.38,wind+rain*.34);
    float sparse=smoothstep(.31,.67,noise2(vec2(p.x*.00031+seconds*.009,depth*3.1+7.)));
    streaks*=sparse*(.32+.54*depth);

    vec2 sun=sunPoint(), moon=moonPoint();
    float sunTrail=1.-smoothstep(480.,4300.+depth*6600.,abs(p.x-sun.x));
    float moonTrail=1.-smoothstep(440.,3600.+depth*5900.,abs(p.x-moon.x));
    float warm=sunTrail*(1.-night), cool=moonTrail*night;
    vec3 glintColor=mix(ink(0x70bba7),ink(0xffbb70),smoothstep(.1,.8,warm));
    glintColor=mix(glintColor,ink(0xe4d5a0),cool);
    c=mix(c,glintColor,streaks*(.20+.40*max(warm,cool))*(1.-.84*overcast()));

    // Short foam marks gather toward the foreground, with flowing warped edges.
    vec2 foamP=vec2(p.x*.0018-seconds*(.035+.11*wind),depth*82.);
    float foamWarp=noise2(foamP*vec2(.6,1.7)+vec2(9.,seconds*.013));
    foamP.y+=(foamWarp-.5)*1.35;
    float foamField=.58*noise2(foamP)+.28*noise2(foamP*vec2(2.8,2.1)+vec2(3.4,-seconds*.023))+
                    .14*noise2(foamP*vec2(6.1,4.7)+vec2(-6.,seconds*.037));
    float foam=smoothstep(.66,.80,foamField)*smoothstep(.48,.88,depth);
    foam*=smoothstep(.27,.75,wind+rain*.48)*(.55+.45*noise2(foamP*1.9));
    c=mix(c,ink(0xc3cbb6),foam*.38);

    // Rain rings search neighbouring cells, so each expanding ring stays whole
    // when its center sits across a cell boundary.
    if(rain>.015){
        vec2 cellSize=vec2(570.,390.);
        vec2 base=floor(p/cellSize);
        float ripple=0.;
        for(int iy=-1;iy<=1;iy++){
            for(int ix=-1;ix<=1;ix++){
                vec2 cell=base+vec2(float(ix),float(iy));
                float seed=hash21(cell+vec2(13.,29.));
                vec2 center=(cell+vec2(.16+.68*hash21(cell+7.),.14+.72*hash21(cell+31.)))*cellSize;
                float phase=fract(seconds*(.18+seed*.12)+seed);
                float radius=20.+phase*142.;
                float dist=length((p-center)*vec2(.78,1.));
                float ring=1.-smoothstep(3.,11.,abs(dist-radius));
                float envelope=smoothstep(0.,.14,phase)*(1.-phase)*smoothstep(.34,.45,seed+rain*.50);
                ripple=max(ripple,ring*envelope);
            }
        }
        c=mix(c,ink(0xa6c8b7),ripple*rain*(.16+.10*depth));
    }

    float calm=1.-smoothstep(.04,.40,wind+rain*.35);
    c=mix(c,ink(0x17394a),calm*(.08+.11*depth)*(1.-max(warm,cool)*.55));
    float glitter=smoothstep(.15,.38,facet)*(.45+.55*chop);
    c+=vec3(.079,.12,.13)*facet*(1.+wind);
    c+=glitter*mix(vec3(1.,.61,.28),vec3(.82,.86,1.),night)
       *(.08+max(warm,cool)*(.54+.24*dusk))*(1.-rain*.79);
    return c;
}
