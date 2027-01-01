// Linux host qualification. Exercise real allocator failures in this process only.
#include "request.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <unistd.h>

static void headroom(rlim_t bytes, struct rlimit original) {
    FILE *f = fopen("/proc/self/statm", "r");
    unsigned long pages;
    assert(f && fscanf(f, "%lu", &pages) == 1);
    fclose(f);
    rlim_t cap = pages * sysconf(_SC_PAGESIZE) + bytes;
    assert(cap <= original.rlim_cur);
    original.rlim_cur = cap;
    assert(!setrlimit(RLIMIT_AS, &original));
}

int main(int argc, char **argv) {
    enum { MiB = 1024 * 1024, N = 137 * 55 };
    assert(argc == 2 || argc == 3);
    FILE *f = fopen(argv[1], "rb");
    assert(f && !fseek(f, 0, SEEK_END));
    size_t n = ftell(f);
    rewind(f);
    uint8_t *wire = malloc(n);
    assert(wire && fread(wire, 1, n, f) == n);
    fclose(f);
    // Reserve the host destination before constraining the renderer.
    pp_target screen = {malloc(3440*1440*4),3440*1440*4,3440*4};
    assert(screen.rgba);
    struct rlimit original;
    assert(!getrlimit(RLIMIT_AS, &original));
    if(argc==3){
        assert(!strcmp(argv[2],"--replace"));
        pp_gallery *g;
        pp_gallery_slot slot={0};
        pp_request q={617,{0,0,1720,720},137,55,NULL,0};
        assert(!pp_gallery_create(UINT64_MAX,&g));
        assert(!pp_gallery_replace(g,&slot,wire,n,n,NULL,NULL,&q,1,0));
        memcpy(screen.rgba,slot.rgba,4*N);
        pp_gallery_usage before,after;
        assert(!pp_gallery_measure(g,&before));
        headroom(MiB,original);
        q.sample=UINT64_MAX;
        assert(pp_gallery_replace(g,&slot,wire,n,n,NULL,NULL,&q,1,0)==PP_NOMEM);
        assert(!pp_gallery_measure(g,&after) && before.resident==after.resident);
        assert(!memcmp(screen.rgba,slot.rgba,4*N));
        const uint8_t *rgba;
        assert(!pp_gallery_draw(slot.view,&q,&rgba,NULL));
        assert(!setrlimit(RLIMIT_AS,&original));
        memcpy(screen.rgba,rgba,4*N);
        assert(!pp_gallery_replace(g,&slot,wire,n,n,NULL,NULL,&q,1,0));
        assert(!memcmp(screen.rgba,slot.rgba,4*N));
        assert(!pp_gallery_clear(g,&slot));
        pp_gallery_destroy(g);
        free(screen.rgba);
        free(wire);
        puts("Gallery survived address-space exhaustion and retried at the last sample");
        return 0;
    }
    pp_scene *scene = NULL;
    pp_media_info info = {.clocks = 123};
    headroom(MiB, original);
    assert(pp_open_media(wire, n, n, NULL, NULL, &info, &scene) == PP_NOMEM);
    assert(!scene && info.clocks == 123);
    headroom(20 * MiB, original);
    assert(!pp_open_media(wire, n, n, NULL, NULL, &info, &scene));
    headroom(MiB, original);
    pp_renderer *small, *large, *grid;
    pp_request zoom = {617,{697,303,137,55},3440,1440,NULL,0};
    assert(!pp_create_indexed_grid(scene,3440*1440,N,&grid));
    assert(!pp_render(grid,&zoom,&screen,NULL));
    pp_destroy_renderer(grid);
    assert(!pp_create_indexed_view(scene, N, &small));
    uint8_t pixels[4 * (N + 137)] = {0}, saved[sizeof pixels];
    pp_target dst = {pixels, sizeof pixels, 137 * 4};
    pp_request q = {617, {0, 0, 1720, 720}, 137, 55, NULL, 0};
    uint64_t wake, again;
    assert(!pp_render(small, &q, &dst, NULL));
    assert(!pp_next_filtered(small, &q, &wake, 0, 1));
    memcpy(saved, pixels, sizeof pixels);
    assert(pp_create_renderer(scene, &large) == PP_NOMEM && !large);
    q.output_height++;
    assert(pp_render(small, &q, &dst, NULL) == PP_LIMIT);
    assert(!memcmp(saved, pixels, sizeof pixels));
    q.output_height--;
    q.output_width = 32;
    q.sample = UINT64_MAX;
    assert(!pp_render(small, &q, &dst, NULL));
    q.output_width = 137;
    q.sample = 617;
    assert(!pp_render(small, &q, &dst, NULL));
    assert(!memcmp(saved, pixels, sizeof pixels));
    assert(!pp_next_filtered(small, &q, &again, 0, 1) && again == wake);
    assert(!setrlimit(RLIMIT_AS, &original));
    free(screen.rgba);
    assert(!pp_create_renderer(scene, &large));
    memset(pixels, 0, sizeof pixels);
    assert(!pp_render(large, &q, &dst, NULL));
    assert(!memcmp(saved, pixels, sizeof pixels));
    assert(!pp_next_change(scene, &q, &again) && again == wake);
    pp_destroy_renderer(large);
    pp_destroy_renderer(small);
    pp_close(scene);
    free(wire);
    puts("Memory pressure, compact resize, wake and recovery verified");
}
