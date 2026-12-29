#include "phasepaint.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

enum { W = 96, H = 48, SIZE = W*H*4 };
static void check_ground(void) {
    const uint32_t ink=0xff030201, base=0xff112233;
    uint32_t data[]={0x3142464c,3,1,60,1,1,0,ink,2,1,0,ink,0,2,17,19,21,0,1,2,3};
    uint32_t pixels[]={base,base,base,0}, result[4]={0};
    pp_target src={(uint8_t*)pixels,12,16}, dst={(uint8_t*)result,12,16};
    pp_scene *scene;
    pp_renderer *r,*other;
    assert(pp_open((uint8_t*)data,sizeof data,NULL,&scene)==PP_OK);
    assert(pp_create_renderer(scene,&r)==PP_OK);
    assert(pp_create_renderer(scene,&other)==PP_OK);
    assert(pp_set_ground(r,&src)==PP_OK);
    pixels[0]=0;
    assert(pp_set_ground(r,&src)==PP_INVALID);
    src.capacity=11;
    assert(pp_set_ground(r,&src)==PP_INVALID);
    pp_request q={UINT64_MAX,{0,0,3,1},3,1,NULL,0};
    assert(pp_render(r,&q,&dst,NULL)==PP_OK);
    assert(result[0]==base && result[1]==base && result[2]==ink && !result[3]);
    assert(pp_render_filtered(r,&q,&dst,NULL,2)==PP_INVALID);
    assert(pp_render_filtered(other,&q,&dst,NULL,1)==PP_INVALID);
    assert(pp_render_filtered(r,&q,&dst,NULL,1)==PP_OK && result[2]==base);
    pp_phase zero={0,1};
    q.phases=&zero;
    q.phase_count=1;
    assert(pp_render(r,&q,&dst,NULL)==PP_OK);
    assert(result[0]==ink && result[1]==base && result[2]==base);
    assert(pp_render_filtered(r,&q,&dst,NULL,1)==PP_OK && result[0]==base);
    assert(pp_render(other,&q,&dst,NULL)==PP_OK && result[1]==ink);
    assert(pp_set_ground(r,NULL)==PP_OK);
    assert(pp_render(r,&q,&dst,NULL)==PP_OK && result[1]==ink);
    pp_destroy_renderer(other);
    pp_destroy_renderer(r);
    pp_close(scene);
}

int main(void) {
    check_ground();
    unsigned char data[65536], frame[SIZE], next[SIZE], crop[70];
    size_t n = fread(data,1,sizeof data,stdin);
    assert(n>32 && n<sizeof data && !ferror(stdin));
    pp_scene *s;
    assert(pp_abi_version()==PP_ABI_VERSION);
    assert(pp_open(data,n-4,NULL,&s)==PP_INVALID && !s);
    assert(pp_open(data,n,&(pp_limits){n-1,W*H},&s)==PP_LIMIT && !s);
    assert(pp_open(data,n,&(pp_limits){n,W*H-1},&s)==PP_LIMIT && !s);
    assert(pp_open(data,n,&(pp_limits){n,W*H},&s)==PP_OK);
    memset(data,0,sizeof data);
    pp_scene *other;
    assert(pp_open(data,n,NULL,&other)==PP_UNSUPPORTED && !other);
    pp_scene_info info;
    assert(pp_describe(s,&info)==PP_OK && info.width==W && info.height==H &&
           info.hz==144 && info.clocks==2 && info.events==1);
    char name[49];
    assert(pp_event_name(s,0,name)==PP_OK && !strcmp(name,"passing-light"));
    assert(pp_event_name(s,1,name)==PP_INVALID);
    pp_renderer *r[16];
    pp_request q = {288,{0,0,W,H},W,H,NULL,0};
    pp_target dst = {frame,SIZE,W*4}, temp = {next,SIZE,W*4};
    uint64_t bits, delta;
    for (unsigned i=0; i<16; ++i) {
        assert(pp_create_renderer(s,&r[i])==PP_OK);
        q.sample=288+i;
        assert(pp_render(r[i],&q,&temp,&bits)==PP_OK);
        if (!i) memcpy(frame,next,SIZE);
    }
    for (unsigned i=0; i<16; ++i) {
        q.sample=288;
        assert(pp_render(r[i],&q,&temp,&bits)==PP_OK && bits==1);
        assert(!memcmp(frame,next,SIZE));
    }
    pp_phase phases[]={{2,5},{132,192}};
    q.phases=phases;
    q.phase_count=2;
    q.sample=0;
    assert(pp_render(r[1],&q,&temp,&bits)==PP_OK && bits==1 && !memcmp(frame,next,SIZE));
    assert(pp_next_change(s,&q,&delta)==PP_OK && !delta);
    uint32_t cells[W/8*H/8];
    const uint32_t *surface=NULL;
    assert(pp_patch(r[0],&q,cells,W/8*H/8-1,&surface,&bits)==PP_INVALID && !surface);
    assert(pp_patch(r[0],&q,cells,W/8*H/8,&surface,&bits)==PP_OK && bits==1);
    assert(!memcmp(frame,surface,SIZE));
    for(unsigned i=0;i<W/8*H/8;i++)assert(cells[i]);
    assert(pp_patch(r[0],&q,cells,W/8*H/8,&surface,&bits)==PP_OK);
    for(unsigned i=0;i<W/8*H/8;i++)assert(!cells[i]);
    for(unsigned i=0;i<2880;i++){
        pp_request q2={i*43%2880,{0,0,W,H},W,H,NULL,0};
        uint64_t a,b;
        assert(pp_patch(r[0],&q2,cells,W/8*H/8,&surface,&a)==PP_OK);
        assert(pp_render(r[1],&q2,&temp,&b)==PP_OK && a==b && !memcmp(surface,next,SIZE));
    }
    assert(pp_render(r[1],&q,&temp,&bits)==PP_OK);
    phases[0].denominator=0;
    assert(pp_render(r[0],&q,&temp,&bits)==PP_INVALID && bits==1 && !memcmp(frame,next,SIZE));
    q=(pp_request){288,{2,3,11,7},5,3,NULL,0};
    memset(crop,177,sizeof crop);
    pp_target small={crop,sizeof crop,25};
    assert(pp_render(r[2],&q,&small,NULL)==PP_OK);
    for (unsigned y=0;y<3;y++) for (unsigned x=0;x<5;x++) {
        unsigned src=(3+(2*y+1)*7/6)*W+2+(2*x+1)*11/10;
        assert(!memcmp(crop+25*y+4*x,frame+4*src,4));
    }
    assert(crop[20]==177 && crop[49]==177);
    small.capacity--;
    assert(pp_render(r[0],&q,&small,NULL)==PP_LIMIT);
    small.stride=SIZE_MAX;
    assert(pp_render(r[0],&q,&small,NULL)==PP_LIMIT);
    q.world.x=UINT64_MAX;
    assert(pp_render(r[0],&q,&dst,NULL)==PP_INVALID);
    q=(pp_request){0,{0,0,W,H},W,H,NULL,0};
    uint64_t prior=0, stop=0, slept=0;
    for (;q.sample<1440;q.sample++) {
        assert(pp_render(r[0],&q,&temp,&bits)==PP_OK);
        if (q.sample<stop) {
            assert(bits==prior && !memcmp(frame,next,SIZE));
            slept++;
        } else {
            assert(pp_next_change(s,&q,&delta)==PP_OK && delta);
            stop=q.sample+delta;
            prior=bits;
            memcpy(frame,next,SIZE);
        }
    }
    assert(slept>0);
    // A crop entirely inside a moving layer's bounding box which still
    // misses every span. Check the joint cycle lcm(720,192) exhaustively.
    q=(pp_request){0,{58,26,6,5},6,5,NULL,0};
    pp_target fixed={frame,120,24}, observed={next,120,24};
    assert(pp_render(r[1],&q,&fixed,&bits)==PP_OK && !bits);
    assert(pp_next_change(s,&q,&delta)==PP_OK && delta==288);
    for (; q.sample<2880; ++q.sample) {
        assert(pp_next_visual_change(s,&q,&delta)==PP_OK && !delta);
        assert(pp_render(r[2],&q,&observed,&bits)==PP_OK && !memcmp(frame,next,120));
        uint64_t t=q.sample%720;
        assert(bits==(t>=288 && t<300));
        assert(pp_next_change(s,&q,&delta)==PP_OK);
        assert(delta==(t<288 ? 288-t : t<300 ? 300-t : 1008-t));
    }
    // Move one pixel left into the pole. Only the 6-pose clock matters.
    q.sample=0;
    q.world.x=57;
    assert(pp_next_visual_change(s,&q,&delta)==PP_OK && delta==120);
    q.world=(pp_rect64){24,30,1,1};
    assert(pp_next_visual_change(s,&q,&delta)==PP_OK && delta==12);
    q.world.x=34; // one pixel beyond the right edge of that reflection
    assert(pp_next_visual_change(s,&q,&delta)==PP_OK && !delta);
    q.sample=UINT64_MAX;
    assert(pp_next_change(s,&q,&delta)==PP_OK && !delta);
    for (unsigned i=0;i<16;i++) pp_destroy_renderer(r[i]);
    pp_close(s);
    printf("16 renderers, phases, events, crop, bounds, %llu held samples verified\n",
           (unsigned long long)slept);
}
