// Linux. One process per strategy, compressed input already in memory.
// Verification uses the same requests but creates both renderers.
#define _POSIX_C_SOURCE 200809L
#include "media.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

enum { N = 64, MAX = 512 * 256 };
static double now(void) {
    struct timespec t;
    assert(!clock_gettime(CLOCK_MONOTONIC, &t));
    return t.tv_sec * 1000.0 + t.tv_nsec / 1e6;
}
static long resident(const char *field) {
    FILE *f = fopen("/proc/self/status", "r");
    long value = 0;
    char line[256];
    assert(f);
    while (fgets(line,sizeof line,f))
        if (sscanf(line,field,&value)==1) break;
    fclose(f);
    assert(value>0);
    return value;
}
static pp_request camera(unsigned frame) {
    unsigned i=frame%N, stage=frame/N;
    unsigned d=32-abs(32-(int)i);
    unsigned w=stage==2 ? 128+12*d : stage==3 ? 512 : 256;
    unsigned span=stage==1 ? 256+16*d : 768;
    unsigned x=860-span/2+(stage==0 ? 0 : d);
    return (pp_request){stage==4 && !i ? UINT64_MAX : frame*17,
        {x,360-span/4,span,span/2},w,w/2,NULL,0};
}
int main(int argc,char **argv) {
    assert(argc==3);
    int check=!strcmp(argv[2],"verify"), compact=!strcmp(argv[2],"compact");
    assert(check || compact || !strcmp(argv[2],"general"));
    FILE *f=fopen(argv[1],"rb");
    assert(f && !fseek(f,0,SEEK_END));
    long len=ftell(f);
    assert(len>0 && len<=35*1024*1024);
    rewind(f);
    uint8_t *wire=malloc(len);
    assert(wire && fread(wire,1,len,f)==(size_t)len);
    fclose(f);
    long baseline=resident("VmRSS: %ld kB");
    double begin=now();
    pp_scene *scene;
    pp_media_info info;
    assert(!pp_open_media(wire,len,len,NULL,NULL,&info,&scene));
    free(wire);
    double opened=now();
    pp_renderer *r,*other=NULL;
    if(compact) assert(!pp_create_indexed_view(scene,MAX,&r));
    else assert(!pp_create_renderer(scene,&r));
    if(check) assert(!pp_create_indexed_view(scene,MAX,&other));
    pp_target dst={malloc(MAX*4),MAX*4,0},ref={check?malloc(MAX*4):NULL,MAX*4,0};
    assert(dst.rgba && (!check || ref.rgba));
    double cost[5]={0},first=0,first_draw=0;
    long large=0;
    for(unsigned i=0;i<5*N;i++) {
        pp_request q=camera(i);
        dst.stride=ref.stride=4*q.output_width;
        double start=now();
        assert(!pp_render(r,&q,&dst,NULL));
        double end=now();
        cost[i/N]+=end-start;
        if(!i) { first=end-begin; first_draw=end-start; }
        if(i==4*N-1) large=resident("VmRSS: %ld kB");
        if(check) {
            assert(!pp_render(other,&q,&ref,NULL));
            if(i==2*N && getenv("PP_SESSION_FAULT"))ref.rgba[0]^=1;
            if(memcmp(dst.rgba,ref.rgba,dst.stride*q.output_height)) {
                fprintf(stderr,"session mismatch at frame %u\n",i);
                return 1;
            }
        }
    }
    if(!check) {
        printf("%.4f %.4f",opened-begin,first);
        double total=first-first_draw;
        for(unsigned j=0;j<5;j++) {
            printf(" %.4f",cost[j]/N);
            total+=cost[j];
        }
        printf(" %.4f %ld %ld %ld %ld\n",total,baseline,large,
               resident("VmRSS: %ld kB"),resident("VmHWM: %ld kB"));
    }
    free(dst.rgba);
    free(ref.rgba);
    if(other)pp_destroy_renderer(other);
    pp_destroy_renderer(r);
    pp_close(scene);
}
