// Alternate direct, arbitrary-history and layout-aware native playback.
#define _POSIX_C_SOURCE 200809L
#include "phasepaint.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static double now(void) {
    struct timespec t;
    assert(!clock_gettime(CLOCK_MONOTONIC,&t));
    return t.tv_sec*1e6+t.tv_nsec/1000.;
}

static int order(const void *a,const void *b) {
    double x=*(const double*)a,y=*(const double*)b;
    return (x>y)-(x<y);
}

static void bench(pp_scene *scene,uint32_t w,uint32_t h) {
    size_t area=w*h,count=((w+7)/8)*((h+7)/8);
    pp_renderer *r;
    int indexed=pp_create_indexed_grid(scene,area,81*39,&r)==PP_OK;
    if(!indexed)assert(!pp_create_layer_view(scene,area,&r));
    uint32_t *frames[3],*blocks=malloc(count*4),*mask=malloc(count*4);
    for(int i=0;i<3;i++)assert((frames[i]=malloc(area*4)));
    assert(blocks && mask);
    pp_target output={(uint8_t*)frames[0],area*4,w*4};
    pp_request q={0,{indexed?697:3,indexed?303:7,81,39},w,h,NULL,0};
    pp_patch_layout layout={0};
    double times[3][12];
    int batch=area>1000000?3:40;
    for(int i=0;i<15;i++){
        for(int j=0;j<3;j++){
            int mode=(i+j)%3;
            double begin=now();
            for(int k=0;k<batch;k++){
                q.sample=(i*batch+k)*13;
                if(!mode)assert(!pp_render(r,&q,&output,NULL));
                else if(mode==1)assert(!pp_patch_view(r,&q,frames[1],area,blocks,count,
                                                       !i&&!k,NULL,0));
                else assert(!pp_patch_sequence(r,&q,frames[2],area,mask,count,&layout,NULL,0));
            }
            if(i>=3)times[mode][i-3]=(now()-begin)/batch;
        }
        assert(!memcmp(blocks,mask,count*4));
        for(int k=1;k<3;k++)assert(!memcmp(frames[0],frames[k],area*4));
    }
    printf("%u x %u median us (direct, patch, sequence)",w,h);
    for(int i=0;i<3;i++){
        qsort(times[i],12,sizeof(double),order);
        printf(" %.1f",times[i][6]);
        free(frames[i]);
    }
    puts("");
    free(blocks);free(mask);
    pp_destroy_renderer(r);
}

int main(void) {
    const size_t limit=32*1024*1024;
    uint8_t *input=malloc(limit);
    assert(input);
    size_t length=fread(input,1,limit,stdin);
    pp_scene *scene;
    assert(length && length<limit && !ferror(stdin));
    assert(!pp_open(input,length,NULL,&scene));
    free(input);
    bench(scene,137,55);
    bench(scene,639,359);
    bench(scene,1920,1080);
    bench(scene,3440,1440);
    pp_close(scene);
}
