#include "panorama.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int clean(const unsigned char *b, size_t n) {
    for (size_t i = 0; i < n; i++)
        if (b[i] != 0x5a)
            return 0;
    return 1;
}
static void verify_patch(pp_renderer *r, pp_request *q, const pp_target *expected) {
    unsigned w = q->output_width, h = q->output_height, pitch = (w+7)/8;
    size_t n = w*h, count = pitch*((h+7)/8);
    uint32_t *prior = malloc(n*4), *cells = malloc(count*4), *want = calloc(count,4);
    assert(prior && cells && want);
    pp_patch_layout layout = {0};
    uint64_t bits = UINT64_MAX;
    prior[0] = cells[0] = 123;
    assert(pp_patch_sequence(r,q,prior,n,cells,count-1,&layout,&bits,0)==PP_INVALID);
    assert(pp_patch_view(r,q,prior,n-1,cells,count,0,&bits,0)==PP_INVALID);
    assert(pp_patch_view(r,q,prior,n,cells,count,1,&bits,1)==PP_UNSUPPORTED);
    assert(layout.width==0 && bits==UINT64_MAX && prior[0]==123 && cells[0]==123);
    assert(!pp_patch_sequence(r,q,prior,n,cells,count,&layout,&bits,0) && !bits);
    for (size_t i=0; i<count; i++) assert(cells[i]==1);
    // Perturb both sides of every strip boundary and the clipped corner.
    for (unsigned y=0; y<h; y++) {
        unsigned x = y%2 ? 0 : w-1;
        prior[y*w+x] ^= 1;
        want[(y/8)*pitch+x/8] = 1;
    }
    assert(!pp_patch_sequence(r,q,prior,n,cells,count,&layout,&bits,0));
    if (getenv("PP_BAD_PAN_CELL")) cells[count-1] ^= 1;
    assert(!memcmp(want,cells,count*4));
    for (unsigned y=0; y<h; y++)
        assert(!memcmp(prior+y*w,expected->rgba+y*expected->stride,4*w));
    assert(!pp_patch_view(r,q,prior,n,cells,count,0,NULL,0));
    for (size_t i=0; i<count; i++) assert(!cells[i]);
    free(prior);
    free(cells);
    free(want);
}

int main(int argc, char **argv) {
    assert(argc == 2 || argc == 3);
    FILE *f = fopen(argv[1], "rb");
    assert(f);
    unsigned char *bytes = malloc(3145729);
    assert(bytes);
    size_t n = fread(bytes, 1, 3145729, f);
    pp_panorama *p = NULL;
    pp_result result = pp_panorama_open(bytes, n, &p);
    pp_scene *scene = NULL;
    assert(pp_open(bytes, n, NULL, &scene) == result);
    pp_renderer *renderer = NULL;
    if (result == PP_OK) {
        assert(pp_scene_panorama(scene));
        pp_scene *small;
        pp_limits limits = {n, 1};
        assert(pp_open(bytes, n, &limits, &small) == PP_OK);
        pp_renderer *sr;
        assert(pp_create_renderer(small, &sr) == PP_OK);
        pp_request q = {0, {0, 0, 1, 1}, 2, 1, NULL, 0};
        uint8_t tmp[8] = {0};
        pp_target dest = {tmp, sizeof tmp, 8};
        assert(pp_render(sr, &q, &dest, NULL) == PP_LIMIT);
        assert(pp_panorama_render(pp_scene_panorama(small), &q, NULL, &dest) == PP_LIMIT);
        assert(pp_fit_playback(small, &q, 8, NULL, &q) == PP_OK);
        assert(q.output_width == 1 && q.output_height == 1);
        assert(pp_render(sr, &q, &dest, NULL) == PP_OK);
        pp_destroy_renderer(sr);
        pp_close(small);
        assert(pp_create_renderer(scene, &renderer) == PP_OK);
        assert(pp_set_ground(renderer, NULL) == PP_UNSUPPORTED);
        pp_work work;
        assert(pp_describe_work(scene, &work) == PP_UNSUPPORTED);
    }
    free(bytes);
    if (result != PP_OK) {
        assert(!p);
        return 2;
    }
    pp_scene_info info;
    assert(pp_panorama_describe(p, &info) == PP_OK);
    pp_scene_info common;
    assert(pp_describe(scene, &common) == PP_OK && !memcmp(&common, &info, sizeof info));
    printf("%u %u %u %u\n", info.width, info.height, info.hz, info.clocks);
    for (unsigned i = 0; i < info.clocks; i++) {
        char name[49];
        uint32_t period;
        assert(pp_panorama_clock(p, i, name, &period) == PP_OK);
        printf("%s %u\n", name, period);
    }
    pp_panorama_state state = {0};
    uint32_t *retained = NULL;
    unsigned long long sample;
    while (scanf("%llu", &sample) == 1) {
        pp_phase phases[32];
        unsigned x, y, w, h, ow, oh, count;
        assert(scanf("%u%u%u%u%u%u%u", &x, &y, &w, &h, &ow, &oh, &count) == 7 && count <= 32);
        for (unsigned i = 0; i < count; i++)
            assert(scanf("%u%u", &phases[i].numerator, &phases[i].denominator) == 2);
        pp_request q = {sample, {x, y, w, h}, ow, oh, phases, count};
        pp_panorama_work cost;
        result = pp_panorama_estimate(p, &q, &cost);
        if (result != PP_OK) {
            printf("error %d\n", result);
            continue;
        }
        uint64_t delta;
        assert(pp_panorama_next(p, &q, &delta) == PP_OK);
        uint64_t relative;
        assert(pp_next_visual_change(scene, &q, &relative) == PP_OK && relative == delta);
        assert(pp_next_change(scene, &q, &relative) == PP_OK && relative == delta);
        size_t stride = ow * 4 + 7, cap = stride * oh;
        unsigned char *mem = malloc(cap + 1);
        assert(mem);
        memset(mem, 0x5a, cap + 1);
        pp_target target = {mem + 1, cap, stride};
        pp_panorama_work tight = {cost.writes - 1, cost.edges};
        assert(pp_panorama_render(p, &q, &tight, &target) == PP_LIMIT);
        if (cost.edges) {
            tight = (pp_panorama_work){cost.writes, cost.edges - 1};
            assert(pp_panorama_render(p, &q, &tight, &target) == PP_LIMIT);
        }
        pp_target short_row = {mem + 1, cap - 8, stride};
        assert(pp_panorama_render(p, &q, NULL, &short_row) == PP_INVALID);
        assert(clean(mem, cap + 1));
        assert(pp_panorama_render(p, &q, &cost, &target) == PP_OK);
        printf("%llu %llu %llu\n", (unsigned long long)cost.writes, (unsigned long long)cost.edges,
               (unsigned long long)delta);
        pp_panorama_work bound;
        assert(pp_panorama_playback(p, &q, &bound) == PP_OK);
        assert(bound.writes >= cost.writes && bound.edges >= cost.edges);
        printf("%llu %llu\n", (unsigned long long)bound.writes, (unsigned long long)bound.edges);
        assert(mem[0] == 0x5a);
        unsigned char *reference = malloc(cap);
        assert(reference);
        memcpy(reference, mem + 1, cap);
        memset(mem + 1, 0x5a, cap);
        uint64_t bits = UINT64_MAX;
        assert(pp_render(renderer, &q, &target, &bits) == PP_OK && !bits);
        assert(!memcmp(reference, mem + 1, cap));
        size_t pitch = (ow+7)/8, cell_count = pitch*((oh+7)/8);
        int resize = state.width != ow || state.height != oh;
        if (resize) {
            free(retained);
            retained = malloc(ow*oh*4);
        }
        uint32_t *want = calloc(cell_count,4), *cells = malloc(cell_count*4);
        assert(want && cells && retained);
        for (unsigned j=0; j<oh; j++)
            for (unsigned i=0; i<ow; i++)
                if (resize || memcmp(retained+j*ow+i,reference+j*stride+4*i,4))
                    want[(j/8)*pitch+i/8] = 1;
        pp_panorama_state before = state;
        assert(pp_update_panorama(renderer,&q,retained,ow*oh,cells,cell_count-1,&state)==PP_INVALID);
        assert(!memcmp(&before,&state,sizeof state));
        assert(!pp_update_panorama(renderer,&q,retained,ow*oh,cells,cell_count,&state));
        if (!resize && argc == 3) assert(state.rows_drawn == (unsigned)atoi(argv[2]));
        assert(state.rows_drawn<=oh && (!resize || state.rows_drawn==oh));
        if (getenv("PP_BAD_PAN_HISTORY") && !resize) retained[0] ^= 1;
        for (unsigned j=0; j<oh; j++)
            assert(!memcmp(retained+j*ow,reference+j*stride,4*ow));
        assert(!memcmp(cells,want,cell_count*4));
        if (info.clocks) {
            pp_panorama_state bad = state;
            bad.steps[0] = UINT32_MAX;
            assert(pp_update_panorama(renderer,&q,retained,ow*oh,cells,cell_count,&bad)==PP_INVALID);
        }
        assert(!pp_update_panorama(renderer,&q,retained,ow*oh,cells,cell_count,&state));
        assert(!state.rows_drawn);
        for (size_t j=0; j<cell_count; j++) assert(!cells[j]);
        verify_patch(renderer, &q, &target);
        // A second output can share the renderer without sharing
        // geometry history. Alternate phase-only and camera changes.
        if (ow*oh<=8192 && info.clocks && (sample&1)) {
            pp_request other=q;
            other.sample^=47;
            other.phases=NULL;
            other.phase_count=0;
            if ((sample&2) && other.world.height>1) {
                other.world.y++;
                other.world.height--;
            }
            uint32_t *temp=calloc(ow*oh,4);
            assert(temp);
            assert(pp_patch_view(renderer,&other,temp,ow*oh,cells,cell_count,0,NULL,0)==PP_OK);
            free(temp);
        }
        free(cells);
        free(want);
        free(reference);
        for (unsigned i = 0; i < oh; i++) {
            unsigned char *row = mem + 1 + stride * i;
            assert(clean(row + 4 * ow, 7));
            assert(fwrite(row, 1, ow * 4, stdout) == ow * 4);
        }
        free(mem);
    }
    free(retained);
    pp_destroy_renderer(renderer);
    pp_close(scene);
    pp_panorama_close(p);
    fclose(f);
    return 0;
}
