#include "phasepaint.h"
#include "panorama.h"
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

static void check_edits(void) {
    // Partial edge cells, a movable stroke and a permanent overlay at x=1.
    enum { w=19, h=17, count=9 };
    const uint32_t ink=0xff030201, base=0xff112233, fixed=0xff566788, wet=0xff772288;
    uint32_t data[]={0x3142464c,w,h,60,1,2,0,ink,2,1,0,
                     ink,0,2,17,19,21,0,2,16*1720+18,16*1720+19,
                     fixed,64,1,26,28,1,2};
    pp_scene *scene;
    pp_renderer *r;
    assert(pp_open((uint8_t*)data,sizeof data,NULL,&scene)==PP_OK);
    assert(pp_create_renderer(scene,&r)==PP_OK);
    uint32_t pixels[w*h], cells[count];
    for(size_t i=0;i<w*h;i++)pixels[i]=base;
    pp_target src={(uint8_t*)pixels,sizeof pixels,w*4};
    const uint32_t *surface=NULL;
    pp_phase held={0,1};
    pp_request q={1,{0,0,w,h},w,h,&held,1};
    assert(pp_update_ground(r,q.world,&src)==PP_INVALID);
    assert(pp_patch_filtered(r,&q,cells,count,&surface,NULL,1)==PP_INVALID && !surface);
    assert(pp_set_ground(r,&src)==PP_OK);
    assert(pp_patch_filtered(r,&q,cells,count,&surface,NULL,1)==PP_OK);
    assert(surface[0]==base && surface[1]==fixed);
    for(size_t i=0;i<count;i++)assert(cells[i]);
    assert(pp_patch(r,&q,cells,count,&surface,NULL)==PP_OK);
    assert(surface[0]==ink && surface[1]==fixed && cells[0] && !cells[8]);

    // Two edits, padded rows, clipped right + bottom edge and a rejected
    // write whose last pixel is transparent. No early rows can leak through.
    uint32_t edit[]={wet,wet,0,wet,wet};
    pp_target patch={(uint8_t*)edit,sizeof edit,12};
    pp_rect64 box={17,15,2,2};
    assert(pp_update_ground(r,box,&patch)==PP_OK);
    assert(pp_update_ground(r,(pp_rect64){9,15,1,1},&patch)==PP_OK);
    edit[0]=base;
    edit[4]=0;
    assert(pp_update_ground(r,box,&patch)==PP_INVALID);
    edit[4]=wet;
    assert(pp_update_ground(r,(pp_rect64){UINT64_MAX,0,2,2},&patch)==PP_INVALID);
    assert(pp_update_ground(r,(pp_rect64){0,0,1,UINT64_MAX},&patch)==PP_INVALID);
    assert(pp_update_ground(r,(pp_rect64){0,0,0,2},&patch)==PP_INVALID);
    assert(pp_update_ground(r,(pp_rect64){18,16,2,2},&patch)==PP_INVALID);
    patch.capacity--;
    assert(pp_update_ground(r,box,&patch)==PP_INVALID);
    patch.stride=SIZE_MAX;
    assert(pp_update_ground(r,box,&patch)==PP_INVALID);
    assert(pp_patch_filtered(r,&q,cells,count,&surface,NULL,2)==PP_INVALID);
    assert(pp_patch(r,&q,cells,count,&surface,NULL)==PP_OK);
    assert(surface[15*w+9]==wet && surface[15*w+17]==wet && surface[w*h-1]==wet);
    assert(surface[15*w+10]==base && surface[0]==ink && surface[1]==fixed);
    assert(!cells[0] && cells[4] && cells[5] && cells[8]);
    assert(pp_patch(r,&q,cells,count,&surface,NULL)==PP_OK);
    for(size_t i=0;i<count;i++)assert(!cells[i]);

    // Hide the held pose, then let its clock run while hidden. Restoring
    // the layer must use the current phase and retain edits underneath.
    assert(pp_patch_filtered(r,&q,cells,count,&surface,NULL,1)==PP_OK);
    assert(surface[0]==base && surface[1]==fixed && cells[0]);
    held=(pp_phase){1,2};
    assert(pp_patch_filtered(r,&q,cells,count,&surface,NULL,1)==PP_OK);
    assert(surface[w*h-1]==wet && !cells[0] && !cells[8]);
    assert(pp_patch(r,&q,cells,count,&surface,NULL)==PP_OK);
    assert(surface[w*h-1]==ink && cells[8]);
    assert(pp_update_ground(r,(pp_rect64){18,16,1,1},&src)==PP_OK);
    assert(pp_patch(r,&q,cells,count,&surface,NULL)==PP_OK && surface[w*h-1]==ink);
    assert(pp_patch_filtered(r,&q,cells,count,&surface,NULL,1)==PP_OK && surface[w*h-1]==base);
    assert(pp_set_ground(r,NULL)==PP_OK);
    assert(pp_patch(r,&q,cells,count,&surface,NULL)==PP_OK && surface[0]==ink);
    for(size_t i=0;i<count;i++)assert(cells[i]);
    pp_destroy_renderer(r);
    pp_close(scene);
}

static void check_high_clock(void) {
    // All mask bits are legal, including clock 63. Constant ink is clock 64.
    enum { at=8+64*3 };
    uint32_t data[at+7]={0x3142464c,1,1,60,64,1,0,0xff121212};
    for(size_t i=8;i<at;i+=3)data[i]=1;
    uint32_t layer[]={0xff00ff00,63,1,at+5,at+7,0,1};
    memcpy(data+at,layer,sizeof layer);
    pp_scene *scene;
    pp_renderer *r;
    assert(pp_open((uint8_t*)data,sizeof data,NULL,&scene)==PP_OK);
    assert(pp_create_renderer(scene,&r)==PP_OK);
    uint32_t ground=0xff000055,cell;
    pp_target src={(uint8_t*)&ground,4,4};
    assert(pp_set_ground(r,&src)==PP_OK);
    pp_request q={0,{0,0,1,1},1,1,NULL,0};
    const uint32_t *surface;
    assert(pp_patch_filtered(r,&q,&cell,1,&surface,NULL,UINT64_MAX)==PP_OK && *surface==ground);
    assert(pp_patch_filtered(r,&q,&cell,1,&surface,NULL,UINT64_MAX>>1)==PP_OK);
    assert(cell && *surface==layer[0]);
    pp_destroy_renderer(r);
    pp_close(scene);
}

// Compare a changing ground and visibility with a fresh full draw across
// the joint cycle. Restore retained pixels using only the reported cells.
static void check_incremental(pp_renderer *r,pp_renderer *reference) {
    uint32_t ground[W*H],expected[W*H],visible[W*H]={0},cells[W/8*H/8];
    const uint32_t *surface;
    pp_target src={(uint8_t*)ground,SIZE,W*4},dst={(uint8_t*)expected,SIZE,W*4};
    for(size_t i=0;i<W*H;i++)ground[i]=0xff001122;
    assert(pp_set_ground(r,&src)==PP_OK);
    for(unsigned i=0;i<2880;i++){
        pp_request q={i*43%2880,{0,0,W,H},W,H,NULL,0};
        unsigned hidden=(i/7)%4;
        for(unsigned j=0;j<i%3;j++){
            unsigned at=(i*313+j*571)%(W*H);
            ground[at]=0xff000000|(i*W+j);
            pp_target pixel={(uint8_t*)&ground[at],4,4};
            assert(pp_update_ground(r,(pp_rect64){at%W,at/W,1,1},&pixel)==PP_OK);
        }
        uint64_t a,b;
        assert(pp_set_ground(reference,&src)==PP_OK);
        assert(pp_render_filtered(reference,&q,&dst,&a,hidden)==PP_OK);
        assert(pp_patch_filtered(r,&q,cells,W/8*H/8,&surface,&b,hidden)==PP_OK);
        assert(a==b && b==(q.sample%720>=288 && q.sample%720<300));
        assert(!memcmp(expected,surface,SIZE));
        for(unsigned y=0;y<H;y++)for(unsigned x=0;x<W;x+=8)
            if(cells[y/8*(W/8)+x/8])memcpy(visible+y*W+x,surface+y*W+x,8*4);
        assert(!memcmp(expected,visible,SIZE));
    }
}

static void check_fit(pp_scene *s) {
    // All widths and all heights, paired by a permutation modulo 1440.
    // These fractions are dyadic, so the double reference is exact.
    for (unsigned w=1;w<=3440;w++) {
        unsigned h=1+719*w%1440;
        pp_request q={UINT64_MAX,{1,2,43,21},w,h,NULL,0};
        unsigned previous=0;
        for (double scale=1;;scale=scale>0.0625?scale-0.0625:scale/2) {
            unsigned x=(unsigned)(w*scale+0.5), y=(unsigned)(h*scale+0.5);
            if (!x) x=1;
            if (!y) y=1;
            unsigned bytes=4*x*y;
            if (previous==bytes) continue;
            pp_request out={0};
            assert(pp_fit_playback(s,&q,bytes,NULL,&out)==PP_OK);
            assert(out.output_width==x && out.output_height==y);
            if (previous) {
                assert(pp_fit_playback(s,&q,previous-1,NULL,&out)==PP_OK);
                assert(out.output_width==x && out.output_height==y);
            }
            if (bytes==4) break;
            previous=bytes;
        }
    }
}

int main(int argc, char **argv) {
    check_edits();
    check_high_clock();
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
    check_fit(s);
    pp_work work;
    assert(pp_describe_work(s,&work)==PP_OK && work.max_spans==259 &&
           work.max_source_writes==14615 && work.max_wake_edges==130 && work.max_wake_spans==704);
    assert(pp_describe_work(NULL,&work)==PP_INVALID && pp_describe_work(s,NULL)==PP_INVALID);
    pp_scene *limited;
    assert(pp_open_bounded(data,n,NULL,&work,&limited)==PP_OK);
    pp_close(limited);
    for(unsigned i=0;i<4;i++){
        pp_work lower=work;
        uint64_t *fields[]={&lower.max_spans,&lower.max_source_writes,&lower.max_wake_edges,&lower.max_wake_spans};
        --*fields[i];
        limited=s;
        assert(pp_open_bounded(data,n,NULL,&lower,&limited)==PP_LIMIT && !limited);
    }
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
    // A compact view must never write the full source plane into its
    // capped scratch, even when a caller requests a retained patch surface.
    pp_renderer *compact_view=NULL;
    assert(pp_create_layer_view(s,0,&compact_view)==PP_INVALID && !compact_view);
    assert(pp_create_layer_view(s,3440*1440+1,&compact_view)==PP_LIMIT && !compact_view);
    assert(pp_create_layer_view(s,113*11,&compact_view)==PP_OK);

    assert(pp_patch(compact_view,&q,cells,W/8*H/8,&surface,&bits)==PP_UNSUPPORTED && !surface);
    assert(pp_render(compact_view,&q,&temp,&bits)==PP_LIMIT);
    assert(pp_next_filtered(compact_view,&q,&delta,0,1)==PP_LIMIT);
    pp_request cropped={UINT64_MAX,{3,7,81,39},113,11,phases,2};
    uint8_t padded[11][459];
    memset(padded,0xab,sizeof padded);
    pp_target tile={&padded[0][0],sizeof padded,459};
    assert(pp_render(compact_view,&cropped,&tile,&bits)==PP_OK && bits==1);
    for(size_t j=0;j<11;j++){
        size_t y=7+(2*j+1)*39/22;
        for(size_t i=0;i<113;i++){
            size_t x=3+(2*i+1)*81/226;
            assert(!memcmp(padded[j]+4*i,frame+4*(y*W+x),4));
        }
        for(size_t i=452;i<459;i++)assert(padded[j][i]==0xab);
    }
    assert(pp_next_filtered(compact_view,&cropped,&delta,0,1)==PP_OK && !delta);
    // A compact output still addresses a complete editable ground.
    // Hide both animated clocks and compare to independently sampled
    // source-sized output. The static layers remain present.
    uint32_t ground_pixels[W*H];
    for(size_t i=0;i<W*H;i++)ground_pixels[i]=0xff001000+i;
    pp_target layer_ground={(uint8_t*)ground_pixels,SIZE,W*4};
    assert(pp_set_ground(compact_view,&layer_ground)==PP_OK);
    assert(pp_set_ground(r[1],&layer_ground)==PP_OK);
    uint32_t old_pixels[113*11]={0},blocks[30]={0};
    assert(pp_patch_view(compact_view,&cropped,old_pixels,113*11-1,blocks,30,1,&bits,0)==PP_INVALID);
    assert(pp_patch_view(compact_view,&cropped,old_pixels,113*11,blocks,29,1,&bits,0)==PP_INVALID);
    assert(pp_patch_view(compact_view,&cropped,old_pixels,113*11,blocks,30,2,&bits,0)==PP_INVALID);
    assert(old_pixels[0]==0 && blocks[0]==0);
    FILE *capture=argc>1?fopen(argv[1],"wb"):NULL;
    assert(argc==1 || capture);
    for(unsigned mask=0;mask<=3;mask++){
        pp_target edit={(uint8_t*)&ground_pixels[mask],4,4};
        pp_rect64 point={3+mask,8,1,1};
        assert(pp_update_ground(compact_view,point,&edit)==PP_OK);
        assert(pp_update_ground(r[1],point,&edit)==PP_OK);
        assert(pp_render_filtered(r[1],&q,&temp,&bits,mask)==PP_OK && bits==1);
        assert(pp_render_filtered(compact_view,&cropped,&tile,&bits,mask)==PP_OK && bits==1);
        uint32_t changed[30]={0};
        for(size_t j=0;j<11;j++)for(size_t i=0;i<113;i++){
            if(!mask || memcmp(padded[j]+4*i,&old_pixels[j*113+i],4))changed[j/8*15+i/8]=1;
        }
        assert(pp_patch_view(compact_view,&cropped,old_pixels,113*11,blocks,30,!mask,&bits,mask)==PP_OK && bits==1);
        assert(!memcmp(blocks,changed,sizeof changed));
        for(size_t j=0;j<11;j++)assert(!memcmp(padded[j],old_pixels+j*113,452));
        if(capture){
            assert(fwrite(padded,1,sizeof padded,capture)==sizeof padded);
            assert(fwrite(blocks,1,sizeof blocks,capture)==sizeof blocks);
        }
        assert(pp_patch_view(compact_view,&cropped,old_pixels,113*11,blocks,30,0,&bits,mask)==PP_OK);
        for(size_t i=0;i<30;i++)assert(!blocks[i]);
        for(size_t j=0;j<11;j++)for(size_t i=0;i<113;i++){
            size_t y=7+(2*j+1)*39/22, x=3+(2*i+1)*81/226;
            assert(!memcmp(padded[j]+4*i,next+4*(y*W+x),4));
        }
    }
    if(capture)assert(fclose(capture)==0);
    assert(pp_set_ground(r[1],NULL)==PP_OK);
    assert(pp_set_ground(compact_view,NULL)==PP_OK);
    assert(pp_render_filtered(compact_view,&cropped,&tile,&bits,1)==PP_INVALID);
    pp_destroy_renderer(compact_view);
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
    q=(pp_request){0,{0,0,W,H},W,H,NULL,0};
    assert(pp_set_ground(r[0],&temp)==PP_OK);
    assert(pp_next_filtered(r[0],&q,&delta,3,0)==PP_OK && !delta);
    assert(pp_next_filtered(r[0],&q,&delta,3,1)==PP_OK && delta==288);
    assert(pp_next_filtered(r[0],&q,&delta,4,0)==PP_INVALID);
    assert(pp_next_filtered(r[0],&q,&delta,0,2)==PP_INVALID);
    assert(pp_set_ground(r[0],NULL)==PP_OK);
    assert(pp_next_filtered(r[0],&q,&delta,1,0)==PP_INVALID);
    q=(pp_request){0,{58,26,6,5},6,5,NULL,0};
    // The pole is identical across all six poses inside this crop.
    q.sample=0;
    q.world.x=57;
    assert(pp_next_visual_change(s,&q,&delta)==PP_OK && !delta);
    q.world=(pp_rect64){24,30,1,1};
    assert(pp_next_visual_change(s,&q,&delta)==PP_OK && delta==48);
    q.world.x=34; // one pixel beyond the right edge of that reflection
    assert(pp_next_visual_change(s,&q,&delta)==PP_OK && !delta);
    q.sample=UINT64_MAX;
    assert(pp_next_change(s,&q,&delta)==PP_OK && !delta);
    // Check every promised sleep against an unconditional render, including
    // both skipped source samples and a crop with identical projected poses.
    pp_request views[]={
        {0,{57,26,6,5},6,5,NULL,0},{0,{24,30,1,1},1,1,NULL,0},
        {0,{0,0,W,H},1,1,NULL,0},{0,{0,0,W,H},8,4,NULL,0},
        {0,{0,0,W,H},32,16,NULL,0},{0,{20,25,17,7},31,12,NULL,0}
    };
    const unsigned counts[]={1,31,1,75,210};
    for(size_t i=0;i<sizeof views/sizeof views[0];i++){
        q=views[i];
        size_t stride=q.output_width*4, len=stride*q.output_height;
        pp_target dest={next,len,stride};
        uint64_t wake=0;
        unsigned draws=0;
        for(;q.sample<2880;q.sample++){
            assert(pp_render(r[1],&q,&dest,NULL)==PP_OK);
            if(q.sample==wake){
                draws++;
                memcpy(frame,next,len);
                assert(pp_next_visual_change(s,&q,&delta)==PP_OK);
                wake=delta?q.sample+delta:UINT64_MAX;
            }else assert(!memcmp(frame,next,len));
        }
        if(i<sizeof counts/sizeof counts[0])assert(draws==counts[i]);
    }
    check_incremental(r[0],r[1]);
    for (unsigned i=0;i<16;i++) pp_destroy_renderer(r[i]);
    pp_close(s);
    printf("16 renderers, phases, events, crop, bounds, %llu held samples verified\n",
           (unsigned long long)slept);
}
