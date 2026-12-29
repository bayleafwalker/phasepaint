// Close range marks for the painted ridge plate.  The plate keeps its authored
// silhouette; these world-locked marks only describe the material inside it.
vec3 crags(vec2 p, vec2 uv, vec3 rock) {
    vec4 plate = texture(ridgePlate, uv);
    float cover = smoothstep(.025, .48, plate.a);
    if (cover <= .001) return rock;

    // At fit, the source painting is already the right amount of information.
    // Details resolve progressively from about 4x through the close 30x view.
    float close = 1. - smoothstep(8.5, 15., pixel);
    if (close <= .001) return rock;

    vec2 w = p / WORLD.y;
    float green = max(smoothstep(.018, .105, plate.g - max(plate.r, plate.b)),
                      smoothstep(.465,.56,p.y/WORLD.y+.045*(noise2(p/430.)-.5)));
    float stone = 1. - green;
    float grain = fb(p / vec2(96., 73.) + vec2(3.1, 8.7));
    float fine = noise2(p / vec2(27., 19.) + vec2(17.2, 4.3));
    float broad = noise2(p / vec2(390., 285.) + vec2(5.4, 12.));

    // Long broken seams follow the upright faces. Domain warping prevents a
    // wallpaper of straight pinstripes while retaining the cliff's grain.
    float warp = (noise2(vec2(w.x * 126., w.y * 42.)) - .5) * 1.35;
    vec2 fault=vec2(p.x+.53*p.y+warp*238.+43.*grain,p.y);
    float strata=fb(fault/vec2(161.,440.));
    float seamField=abs(strata+.087*fine-.54);
    float seam = 1. - smoothstep(.004, .031, seamField);
    float seamBreak = smoothstep(.24, .72, noise2(p / vec2(61., 203.) + 31.));
    seam *= seamBreak * stone;

    // Short, oblique shelves catch light across the broad painted faces.
    float shelfWarp = (noise2(p / vec2(310., 105.) + 12.) - .5) * 95.;
    float shelfLine=abs(fb(vec2(p.x/280.,(p.y+.28*p.x+shelfWarp)/79.))-.54);
    float shelf = (1. - smoothstep(.004, .028, shelfLine))
                * smoothstep(.36, .72, broad) * stone;
    float fissure = seam * (.28 + .72 * grain);
    float facet = floor(clamp(.48 * broad + .34 * grain + .18 * fine, 0., .999) * 5.) / 4.;
    vec3 warmStone = mix(ink(0x302b4d), ink(0x8e6877), facet);
    warmStone = mix(warmStone, ink(0xd0a47e), smoothstep(.69, .91, facet) * .46);
    float faceLight = smoothstep(.40, .78, grain + .16 * sin(w.x * 97.));
    vec3 seamInk = mix(ink(0x20243d), ink(0x52415c), faceLight);
    vec3 shelfLight = mix(ink(0xa88691), ink(0xf0c7a0), faceLight);
    // Let the ridge's existing painted faces keep their broad value at fit,
    // then separate the broken seams and shelves as the source pixels enlarge.
    vec3 c = mix(rock, warmStone, stone * close * .24 * smoothstep(.28, .81, fine));
    c = mix(c, seamInk, close * fissure * .29);
    c = mix(c, shelfLight, close * shelf * .27);

    // Fine pale scree and snow ribbons break up the large flat snowfields.
    float snowBase = smoothstep(.70, .91, max(plate.r, plate.g))
                   * (1. - smoothstep(.04, .20, abs(plate.r - plate.g)) * .5);
    float scree = smoothstep(.59, .79, grain + .22 * fine)
                * (1. - smoothstep(.76, .93, broad));
    float snowCut = smoothstep(.54, .74, noise2(p / vec2(82., 31.) + vec2(2., 19.)));
    vec3 snowTone = mix(ink(0xb7b9d1), ink(0xf7d7bb), .48 + .32 * faceLight);
    c = mix(c, snowTone, close * snowBase * scree * .20);
    c = mix(c, ink(0xd9c8c8), close * snowBase * snowCut * .13);

    // Wind-swept stands on the shaded slopes. Group by broken contour
    // and light instead of stamping a repeated crown into every cell.
    float clump=fb(vec2(p.x/64.,(p.y+.26*p.x)/37.)+vec2(grain*.68,fine*.33));
    float spray=fb(vec2(p.x/13.,p.y/34.)+vec2(fine*.31,grain*.47));
    float foliage=clamp(.65*clump+.35*spray,0.,1.);
    float treeLight=floor(foliage*8.)/7.-.5;
    c+=green*close*treeLight*vec3(.17,.24,.21);
    c-=green*close*smoothstep(.55,.74,foliage)*vec3(.077,.071,.036);

    // Tiny warm facets echo the left lit faces; moonlight stays cool.
    float glint = close * stone * smoothstep(.79, .96, fine)
                * smoothstep(.52, .78, grain) * (1. - night * .65);
    c += ink(0xf0bd91) * glint * .045;
    // Alpine gullies split into finer fans. Snow collects on one lip of
    // each gully, leaving a cool exposed face below the cornice.
    float splinter=fb(vec2(fault.x+fine*14.,fault.y)/vec2(21.,58.));
    float facetLight=floor(7.*clamp(.65*strata+.23*splinter+.12*fine,0.,1.))/7.;
    float highland=stone*(1.-smoothstep(.405,.515,p.y/WORLD.y));
    c+=close*highland*(facetLight-.415)*vec3(.45,.40,.37);
    float lip=strata+.085*(splinter-.5)+.055*(fine-.5);
    float drift=smoothstep(.56,.63,lip)*smoothstep(.32,.68,grain);
    c=mix(c,ink(0xe4c6b8),close*highland*drift*(.46+.33*snow));
    // Distant broken stands are grouped by elevation and exposure.
    float sprig=noise2(vec2(p.x/9.,p.y/35.));
    c+=close*green*(sprig-.5)*(.05+.18*grain)*vec3(.59,.83,.76);
    return mix(rock, c, cover);
}
