// One fresh process per file. Keep I/O, drawing and scene release outside
// the measured interval. Compare the same host against two static SDKs.
#define _POSIX_C_SOURCE 200809L
#include "request.h"
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static double now(clockid_t clock) {
    struct timespec t;
    assert(!clock_gettime(clock,&t));
    return t.tv_sec*1e3+t.tv_nsec/1e6;
}

static int order(const void *a,const void *b) {
    double x=*(const double *)a,y=*(const double *)b;
    return (x>y)-(x<y);
}

int main(int argc,char **argv) {
    assert(argc==2);
    FILE *f=fopen(argv[1],"rb");
    assert(f && !fseek(f,0,SEEK_END));
    size_t n=ftell(f);
    rewind(f);
    uint8_t *wire=malloc(n);
    assert(wire && fread(wire,1,n,f)==n);
    fclose(f);
    pp_gallery *g;
    assert(!pp_gallery_create(UINT64_MAX,&g));
    pp_gallery_usage u;
    enum { WARM=5, RUNS=41 };
    double duration[RUNS],cpu[RUNS];
    uint32_t hash=2166136261u;
    for(int i=0;i<WARM+RUNS;i++){
        pp_scene *scene;
        pp_edition edition;
        double start=now(CLOCK_MONOTONIC),thread=now(CLOCK_THREAD_CPUTIME_ID);
        assert(!pp_gallery_open_edition(g,wire,n,n,NULL,NULL,&edition,&scene));
        double cost=now(CLOCK_THREAD_CPUTIME_ID)-thread,end=now(CLOCK_MONOTONIC);
        if(i>=WARM){
            duration[i-WARM]=end-start;
            cpu[i-WARM]=cost;
        }
        assert(!pp_gallery_measure(g,&u));
        pp_request q={i%7?553u*i:UINT64_MAX,{23920,18360,10240,5600},137,55,NULL,0};
        pp_renderer *r;
        assert(!pp_create_renderer(scene,&r));
        uint8_t pixels[137*55*4];
        pp_target target={pixels,sizeof pixels,137*4};
        assert(!pp_render(r,&q,&target,NULL));
        for(size_t j=0;j<sizeof pixels;j++)hash=(hash^pixels[j])*16777619u;
        pp_destroy_renderer(r);
        assert(!pp_gallery_detach(g,scene));
        pp_close(scene);
    }
    qsort(duration,RUNS,sizeof *duration,order);
    qsort(cpu,RUNS,sizeof *cpu,order);
    printf("%08" PRIx32 " %s %.3f %.3f %.3f %" PRIu64 " %" PRIu64 " %" PRIu64 "\n",
           hash,argv[1],duration[20],duration[38],cpu[20],u.resident,u.peak,u.peak-u.resident);
    pp_gallery_destroy(g);
    free(wire);
}
