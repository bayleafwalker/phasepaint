// One input per fresh Linux process. Compare replacing a live view with
// drawing the same requests through the already resident scene.
#define _POSIX_C_SOURCE 200809L
#include "request.h"
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <time.h>

static double now(void) {
    struct timespec t;
    assert(!clock_gettime(CLOCK_MONOTONIC,&t));
    return t.tv_sec*1e3+t.tv_nsec/1e6;
}
static int compare(const void *a,const void *b) {
    double x=*(const double *)a,y=*(const double *)b;
    return (x>y)-(x<y);
}
int main(int argc,char **argv) {
    assert(argc==4);
    int replace=!strcmp(argv[2],"replace");
    int stage=!strcmp(argv[2],"stage");
    assert(stage || replace || !strcmp(argv[2],"draw"));
    int wide=!strcmp(argv[3],"wide");
    assert(wide || !strcmp(argv[3],"small"));
    FILE *f=fopen(argv[1],"rb");
    assert(f && !fseek(f,0,SEEK_END));
    size_t n=ftell(f);
    rewind(f);
    unsigned char *data=malloc(n);
    assert(data && fread(data,1,n,f)==n);
    fclose(f);
    pp_gallery *g;
    pp_gallery_slot slots[2]={0};
    pp_gallery_slot *slot=slots;
    pp_request q={0,{23920,18360,wide?10148:10240,wide?4248:5600},wide?3440:512,wide?1440:280,NULL,0};
    assert(!pp_gallery_create(64*1024*1024,&g));
    assert(!pp_gallery_replace(g,slot,data,n,n,NULL,NULL,&q,1,0));
    enum { WARM=5, RUNS=40 };
    double elapsed[RUNS];
    uint32_t hash=2166136261u;
    for(int i=0;i<WARM+RUNS;i++){
        q.sample=i%7?553u*i:UINT64_MAX;
        const uint8_t *pixels;
        double start=now();
        if(stage){
            pp_gallery_slot *next=slot==slots?slots+1:slots;
            assert(!pp_gallery_replace(g,next,data,n,n,NULL,NULL,&q,1,0));
            assert(!pp_gallery_clear(g,slot));
            slot=next;
            pixels=slot->rgba;
        }else if(replace){
            assert(!pp_gallery_replace(g,slot,data,n,n,NULL,NULL,&q,1,0));
            pixels=slot->rgba;
        }else assert(!pp_gallery_draw(slot->view,&q,&pixels,NULL));
        double end=now();
        if(i>=WARM)elapsed[i-WARM]=end-start;
        for(size_t j=0;j<slot->plan.output_bytes;j++)hash=(hash^pixels[j])*16777619u;
    }
    qsort(elapsed,RUNS,sizeof *elapsed,compare);
    pp_gallery_usage u;
    struct rusage rss;
    assert(!pp_gallery_measure(g,&u) && !getrusage(RUSAGE_SELF,&rss));
    printf("%08" PRIx32 " %s %s %s %.3f %.3f %" PRIu64 " %" PRIu64 " %ld\n",
           hash,argv[1],argv[2],argv[3],(elapsed[19]+elapsed[20])/2,elapsed[37],
           u.resident,u.peak,rss.ru_maxrss);
    assert(!pp_gallery_clear(g,slot));
    pp_gallery_destroy(g);
    free(data);
}
