// Alternate two local SDK builds on one decoded PN01. Include preflight,
// omit I/O and compare every RGBA byte outside the timed interval.
#define _POSIX_C_SOURCE 200809L
#include "panorama.h"
#include <assert.h>
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef struct {
    void *lib;
    pp_panorama *scene;
    __typeof__(pp_panorama_open) *open;
    __typeof__(pp_panorama_render) *render;
    __typeof__(pp_panorama_close) *close;
    pp_target output;
    pp_scene *media;
    pp_renderer *renderer;
    pp_patch_layout layout;
    pp_panorama_state state;
    __typeof__(pp_update_panorama) *retained;
    uint32_t *cells;
    __typeof__(pp_patch_sequence) *update;
    __typeof__(pp_destroy_renderer) *destroy;
    __typeof__(pp_close) *release;
    __typeof__(pp_panorama_next) *next;
    uint64_t delta;
    double ms[40], cpu[40], wake[40];
} trial;

static double now(clockid_t clock) {
    struct timespec t;
    assert(!clock_gettime(clock, &t));
    return t.tv_sec * 1000.0 + t.tv_nsec / 1000000.0;
}
static int compare(const void *a, const void *b) {
    double x = *(const double *)a, y = *(const double *)b;
    return (x > y) - (x < y);
}
int main(int argc, char **argv) {
    int both = (argc == 5 || argc == 6) && !strcmp(argv[4], "--both");
    int adjacent = both || ((argc == 5 || argc == 6) && !strcmp(argv[4], "--adjacent"));
    int retained = adjacent || ((argc == 5 || argc == 6) && !strcmp(argv[4], "--retained"));
    int patches = retained || (argc == 5 && !strcmp(argv[4], "--patch"));
    if (argc != 4 && !patches) {
        fprintf(stderr, "Usage: %s scene.pn earlier.so updated.so [--patch|--retained|--adjacent|--both [free-clock]]\n", argv[0]);
        return 2;
    }
    FILE *f = fopen(argv[1], "rb");
    assert(f);
    uint8_t *bytes = malloc(3145729);
    assert(bytes);
    size_t n = fread(bytes, 1, 3145729, f);
    assert(!ferror(f) && n <= 3145728);
    fclose(f);
    int pan = getenv("PP_BENCH_PAN") != NULL;
    int crop = pan || getenv("PP_BENCH_CROP") != NULL;
    trial t[2] = {0};
    pp_scene_info info;
    for (int j = 0; j < 2; j++) {
        void *lib = t[j].lib = dlopen(argv[j+2], RTLD_NOW | RTLD_LOCAL);
        if (!lib) {fprintf(stderr, "%s\n", dlerror()); return 1;}
        t[j].open = dlsym(lib, "pp_panorama_open");
        __typeof__(pp_panorama_describe) *describe = dlsym(lib, "pp_panorama_describe");
        if (crop) {
            t[j].next = dlsym(lib, "pp_panorama_next");
            assert(t[j].next);
        }
        t[j].render = dlsym(lib, "pp_panorama_render");
        t[j].close = dlsym(lib, "pp_panorama_close");
        assert(t[j].open && describe && t[j].render && t[j].close);
        assert(!t[j].open(bytes, n, &t[j].scene) && !describe(t[j].scene, &info));
        t[j].output.rgba = malloc(3440 * 1440 * 4);
        assert(t[j].output.rgba);
        if (patches) {
            __typeof__(pp_open) *load = dlsym(lib, "pp_open");
            __typeof__(pp_create_renderer) *create = dlsym(lib, "pp_create_renderer");
            if (retained && (both || j)) {
                t[j].retained = dlsym(lib, "pp_update_panorama");
                assert(t[j].retained);
            }
            t[j].update = dlsym(lib, "pp_patch_sequence");
            t[j].destroy = dlsym(lib, "pp_destroy_renderer");
            t[j].release = dlsym(lib, "pp_close");
            t[j].cells = malloc(430 * 180 * 4);
            assert(load && create && t[j].update && t[j].destroy && t[j].release && t[j].cells);
            assert(!load(bytes,n,NULL,&t[j].media) && !create(t[j].media,&t[j].renderer));
        }
    }
    // Same decoded bytes, alternating first library on each pair.
    // Time only opening, excluding close, I/O and decompression.
    if (crop) {
        double admission[2][40];
        for (int i=0;i<46;i++) {
            for (int k=0;k<2;k++) {
                int j=(i+k)%2;
                pp_panorama *world=NULL;
                double start=now(CLOCK_THREAD_CPUTIME_ID);
                pp_result rc=t[j].open(bytes,n,&world);
                double elapsed=now(CLOCK_THREAD_CPUTIME_ID)-start;
                assert(rc==PP_OK && world);
                if(i>=6) admission[j][i-6]=elapsed;
                t[j].close(world);
            }
        }
        for(int j=0;j<2;j++){
            qsort(admission[j],40,sizeof(double),compare);
            printf("build %d open CPU median %.2f us p95 %.2f us\n",j,
                   (admission[j][19]+admission[j][20])*500,admission[j][37]*1000);
        }
    }
    free(bytes);
    pp_phase holds[32] = {0};
    if (argc == 6) {
        __typeof__(pp_panorama_clock) *clock = dlsym(t[0].lib, "pp_panorama_clock");
        int found = 0;
        for (unsigned i=0; i<info.clocks; i++) {
            char name[49];
            uint32_t period;
            assert(clock && !clock(t[0].scene,i,name,&period));
            if (!strcmp(name,argv[5])) found = 1;
            else holds[i].denominator = 1;
        }
        if (!found) return 2;
    }
    for (int large = 0; large <= 1; large++) {
        uint32_t w = large ? 3440 : 1280, h = large ? 1440 : 535;
        if (crop) { w = large ? 512 : 137; h = large ? 280 : 55; }
        pp_request q = {0, {0, 0, info.width, info.height}, w, h, NULL, 0};
        if (crop) q.world = (pp_rect64){23920,18360,10240,5600};
        if (argc == 6) { q.phases = holds; q.phase_count = info.clocks; }
        size_t count = ((w+7)/8)*((h+7)/8);
        unsigned drawn = 0, original = 0;
        for (int i = 0; i < 45; i++) {
            q.sample = adjacent ? i : i * 1597;
            // Each frame changes camera and tide. Cross the reflection
            // line in both directions and return to the start.
            if (pan) {
                unsigned step=i<=22?i:44-i;
                q.world.x=23920+157*step;
                q.world.y=17810+50*step;
            }
            for (int k = 0; k < 2; k++) {
                trial *v = &t[(i + k) % 2];
                v->output.stride = w * 4;
                v->output.capacity = w * h * 4;
                if (crop) {
                    double begin = now(CLOCK_THREAD_CPUTIME_ID);
                    assert(!v->next(v->scene,&q,&v->delta));
                    if (i>=5) v->wake[i-5] = now(CLOCK_THREAD_CPUTIME_ID)-begin;
                }
                double start = now(CLOCK_MONOTONIC), cpu = now(CLOCK_THREAD_CPUTIME_ID);
                pp_result rc = v->retained ?
                    v->retained(v->renderer,&q,(uint32_t *)v->output.rgba,w*h,
                                v->cells,count,&v->state) : patches ?
                    v->update(v->renderer,&q,(uint32_t *)v->output.rgba,w*h,
                              v->cells,count,&v->layout,NULL,0) :
                    v->render(v->scene, &q, NULL, &v->output);
                double used = now(CLOCK_THREAD_CPUTIME_ID) - cpu;
                double elapsed = now(CLOCK_MONOTONIC) - start;
                assert(rc == PP_OK);
                if (i >= 5) { v->ms[i-5] = elapsed; v->cpu[i-5] = used; }
            }
            if (crop) {
                if (i==6 && getenv("PP_BENCH_BAD_WAKE")) t[1].delta ^= 1;
                assert(t[0].delta == t[1].delta);
            }
            if (i>=5 && both) original += t[0].state.rows_drawn;
            if (i>=5 && retained) drawn += t[1].state.rows_drawn;
            if (patches) {
                if (i==6 && getenv("PP_BENCH_BAD_CELL")) t[1].cells[count-1] ^= 1;
                assert(!memcmp(t[0].cells, t[1].cells, count * 4));
            }
            assert(!memcmp(t[0].output.rgba, t[1].output.rgba, w * h * 4));
        }
        if (both) printf("Earlier build recomposed %u of %u rows\n",original,h*40);
        if (retained) printf("Recomposed %u of %u rows\n",drawn,h*40);
        for (int j = 0; j < 2; j++) {
            double *v = t[j].ms;
            qsort(v, 40, sizeof(double), compare);
            double *cpu = t[j].cpu;
            qsort(cpu, 40, sizeof(double), compare);
            if (crop) {
                double *wake = t[j].wake;
                qsort(wake,40,sizeof(double),compare);
                printf("wake %.2f us draw %.2f us ",500*(wake[19]+wake[20]),500*(cpu[19]+cpu[20]));
            }
            printf("%ux%u build %d wall median %.2f ms p95 %.2f ms CPU median %.2f ms p95 %.2f ms\n",
                   w,h,j,(v[19]+v[20])/2,v[37],(cpu[19]+cpu[20])/2,cpu[37]);
        }
    }
    for (int j = 0; j < 2; j++) {
        if (patches) {
            t[j].destroy(t[j].renderer);
            t[j].release(t[j].media);
            free(t[j].cells);
        }
        free(t[j].output.rgba);
        t[j].close(t[j].scene);
        dlclose(t[j].lib);
    }
}
