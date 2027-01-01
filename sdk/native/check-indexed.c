#include "phasepaint.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// The static archive must open both QFP representations without zlib.
int main(int argc, char **argv) {
    assert(argc == 3);
    FILE *f = fopen(argv[1], "rb");
    assert(f && !fseek(f, 0, SEEK_END));
    size_t n = ftell(f);
    rewind(f);
    uint8_t *bytes = malloc(n);
    assert(bytes && fread(bytes, 1, n, f) == n);
    fclose(f);
    pp_scene *scene = NULL;
    pp_scene_info info;
    pp_limits limits = {32 * 1024 * 1024, 1720 * 720};
    assert(!pp_open(bytes, n, &limits, &scene));
    assert(!pp_describe(scene, &info));
    assert(info.width == 1720 && info.height == 720 && info.hz == (unsigned)atoi(argv[2]));
    assert(!info.clocks && !info.events);
    pp_request fit={.sample=UINT64_MAX,.world={1600,650,96,48},.output_width=3440,.output_height=1440};
    assert(pp_fit_indexed_grid(scene,&fit,3,1,&fit)==PP_LIMIT);
    assert(pp_fit_indexed_grid(scene,&fit,UINT64_MAX,0,&fit)==PP_INVALID);
    assert(pp_fit_indexed_grid(scene,&fit,UINT64_MAX,131073,&fit)==PP_LIMIT);
    assert(fit.output_width==3440 && fit.output_height==1440);
    assert(pp_fit_indexed_grid(scene,&fit,UINT64_MAX,96*48,&fit)==PP_OK);
    assert(fit.output_width==3440 && fit.output_height==1440);
    assert(pp_fit_indexed_grid(scene,&fit,UINT64_MAX,96*48-1,&fit)==PP_OK);
    assert(fit.output_width==108 && fit.output_height==45);
    assert(fit.world.x==1600 && fit.world.y==650 && fit.sample==UINT64_MAX);
    assert(pp_fit_indexed_grid(scene,&fit,4,1,&fit)==PP_OK);
    assert(fit.output_width==1 && fit.output_height==1);
    pp_work cost;
    assert(!pp_describe_work(scene, &cost) && cost.max_source_writes >= 1720 * 720);
    pp_work charged={.max_spans=123};
    uint32_t passes=77;
    pp_request crop={.world={0,0,97,48},.output_width=3440,.output_height=1440};
    assert(pp_indexed_work(scene,&crop,4608,1,&charged,&passes)==PP_LIMIT);
    assert(pp_indexed_work(scene,&crop,96,64,&charged,&passes)==PP_LIMIT);
    assert(pp_indexed_work(scene,&crop,4608,0,&charged,&passes)==PP_INVALID);
    assert(pp_indexed_work(scene,&crop,4608,65,&charged,&passes)==PP_LIMIT);
    assert(passes==77 && charged.max_spans==123);
    assert(!pp_indexed_work(scene,&crop,4608,3,&charged,&passes));
    assert(passes==2 && charged.max_spans==3*cost.max_spans);
    assert(charged.max_source_writes==cost.max_source_writes && charged.max_wake_spans==cost.max_wake_spans);
    pp_close(scene);
    limits.max_pixels--;
    assert(pp_open(bytes, n, &limits, &scene) == PP_LIMIT && !scene);
    limits.max_pixels++;
    cost.max_source_writes--;
    assert(pp_open_bounded(bytes, n, &limits, &cost, &scene) == PP_LIMIT && !scene);
    cost.max_source_writes++;
    assert(cost.max_wake_edges && cost.max_wake_spans);
    cost.max_wake_edges--;
    assert(pp_open_bounded(bytes, n, &limits, &cost, &scene) == PP_LIMIT && !scene);
    cost.max_wake_edges++;
    cost.max_wake_spans--;
    assert(pp_open_bounded(bytes, n, &limits, &cost, &scene) == PP_LIMIT && !scene);
    cost.max_wake_spans++;
    if (cost.max_spans) {
        cost.max_spans--;
        assert(pp_open_bounded(bytes, n, &limits, &cost, &scene) == PP_LIMIT && !scene);
        cost.max_spans++;
    }
    assert(!pp_open_bounded(bytes, n, &limits, &cost, &scene));
    if(cost.max_spans){
        assert(pp_indexed_work(scene,&crop,4608,2,&charged,&passes)==PP_LIMIT);
        pp_renderer *denied=NULL;
        assert(pp_create_indexed_strips(scene,64*37,64*3,13,&denied)==PP_LIMIT && !denied);
        assert(pp_fit_indexed_strips(scene,&fit,UINT64_MAX,64*3,13,&fit)==PP_LIMIT);
        pp_close(scene);
        cost.max_spans*=13;
        assert(!pp_open_bounded(bytes,n,&limits,&cost,&scene));
    }
    memset(bytes, 0, n);
    free(bytes);
    pp_renderer *a, *b;
    assert(pp_create_indexed_view(scene, 0, &b) == PP_INVALID && !b);
    assert(pp_create_indexed_view(scene, 131073, &b) == PP_LIMIT && !b);
    assert(!pp_create_renderer(scene, &a) && !pp_create_indexed_view(scene, 64 * 37, &b));
    assert(pp_set_ground(a, NULL) == PP_UNSUPPORTED);
    pp_request q = {UINT64_MAX, {0, 0, 1720, 720}, 64, 37, NULL, 0};
    uint8_t first[64 * 37 * 4], second[sizeof first];
    pp_target x = {first, sizeof first, 64 * 4}, y = {second, sizeof second, 64 * 4};
    uint64_t bits = 99, delta;
    assert(!pp_next_change(scene, &q, &delta) && !delta);
    assert(!pp_render(a, &q, &x, &bits) && !bits);
    q.sample = 33;
    assert(!pp_next_visual_change(scene, &q, &delta) && delta == (info.hz == 144 ? 3 : 1));
    assert(!pp_render(a, &q, &y, NULL));
    q.sample = UINT64_MAX;
    assert(!pp_render(b, &q, &y, NULL) && !memcmp(first, second, sizeof first));
    assert(!pp_render(a, &q, &y, NULL) && !memcmp(first, second, sizeof first));
    for (unsigned i = 0; i < 80; i++) {
        q.sample = i * i + 383;
        q.world = (pp_rect64){i * 4, i, 1720 - 4 * i, 720 - i};
        assert(!pp_render(a, &q, &x, NULL) && !pp_render(b, &q, &y, NULL));
        assert(!memcmp(first, second, sizeof first));
    }
    pp_renderer *split=NULL;
    assert(pp_create_indexed_strips(scene,64*37,64*3,0,&split)==PP_INVALID && !split);
    assert(pp_create_indexed_strips(scene,64*37,64*3,65,&split)==PP_LIMIT && !split);
    assert(!pp_create_indexed_strips(scene,64*37,64*3,12,&split));
    assert(pp_render(split,&q,&y,NULL)==PP_LIMIT && !memcmp(first,second,sizeof first));
    assert(pp_next_filtered(split,&q,&delta,0,1)==PP_LIMIT);
    pp_destroy_renderer(split);
    assert(!pp_create_indexed_strips(scene,64*37,64*3,13,&split));
    uint32_t prior[64*37], cells[8*5];
    uint8_t padded[37*(64*4+7)];
    pp_target odd={padded,sizeof padded,64*4+7};
    pp_indexed_state state={0};
    for(unsigned i=0;i<20;i++){
        q.sample=i==19?UINT64_MAX:i*127;
        q.world=(pp_rect64){i,i*3,1611-i,612-i};
        uint64_t expected;
        assert(!pp_next_visual_change(scene,&q,&expected));
        assert(!pp_next_filtered(split,&q,&delta,0,0) && delta==expected);
        assert(!pp_render(a,&q,&x,NULL));
        memset(padded,37,sizeof padded);
        assert(!pp_render(split,&q,&odd,&bits) && !bits);
        for(unsigned j=0;j<37;j++){
            assert(!memcmp(first+j*256,padded+j*263,256));
            for(unsigned k=256;k<263;k++)assert(padded[j*263+k]==37);
        }
        assert(!pp_patch_view(split,&q,prior,64*37,cells,40,i==0,&bits,0));
        assert(!memcmp(first,prior,sizeof first));
        for(unsigned k=0;k<40;k++){
            int changed=!i;
            for(unsigned j=(k/8)*8;j<37 && j<(k/8+1)*8;j++)
                if(memcmp(first+256*j+32*(k%8),second+256*j+32*(k%8),32))changed=1;
            assert(cells[k]==(unsigned)changed);
        }
        assert(!pp_update_indexed(split,&q,prior,64*37,cells,40,&state));
        assert(state.full && !memcmp(first,prior,sizeof first));
        memcpy(second,first,sizeof first);
    }
    pp_destroy_renderer(split);
    q.output_height++;
    assert(pp_render(b, &q, &y, NULL) == PP_LIMIT);
    assert(pp_next_filtered(b, &q, &delta, 0, 1) == PP_LIMIT);
    assert(!memcmp(first, second, sizeof first));
    q.output_height--;
    y.capacity--;
    assert(pp_render(a, &q, &y, NULL) == PP_LIMIT);
    q.phase_count = 1;
    assert(pp_render(a, &q, &x, NULL) == PP_UNSUPPORTED);
    assert(pp_next_change(scene, &q, &delta) == PP_UNSUPPORTED);
    pp_destroy_renderer(a);
    pp_destroy_renderer(b);
    pp_close(scene);
}
