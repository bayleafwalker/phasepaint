// Match bench-retained.mjs on an indexed pack, decoded on stdin.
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
    return t.tv_sec*1000.0+t.tv_nsec/1e6;
}
static int order(const void *a,const void *b) {
    double x=*(const double*)a,y=*(const double*)b;
    return (x>y)-(x<y);
}
int main(void) {
    enum { W=3440,H=1440,N=W*H,C=(W/8)*(H/8),LIMIT=32*1024*1024 };
    uint8_t *input=malloc(LIMIT+1);
    assert(input);
    size_t n=fread(input,1,LIMIT+1,stdin);
    pp_scene *scene;
    assert(!ferror(stdin) && n<=LIMIT && !pp_open(input,n,NULL,&scene));
    free(input);
    pp_renderer *r[3];
    uint32_t *frames[3],*blocks=malloc(C*4),*mask=malloc(C*4);
    assert(blocks && mask);
    for(int i=0;i<3;i++){
        assert(!pp_create_indexed_grid(scene,N,81*39,&r[i]));
        frames[i]=malloc(N*4);
        assert(frames[i]);
    }
    pp_target output={(uint8_t*)frames[0],N*4,W*4};
    pp_patch_layout layout={0};
    pp_indexed_state state={0};
    const char *names[]={"held","running","pan"};
    for(int mode=0;mode<3;mode++){
        double times[3][30];
        int full=0;
        pp_request q={617,{697,303,81,39},W,H,NULL,0};
        for(int i=0;i<36;i++){
            if(mode)q.sample=i*13;
            if(mode==2)q.world.x=697+i;
            for(int j=0;j<3;j++){
                int path=(i+j)%3;
                double start=now();
                if(!path)assert(!pp_render(r[0],&q,&output,NULL));
                if(path==1)assert(!pp_patch_sequence(r[1],&q,frames[1],N,blocks,C,&layout,NULL,0));
                if(path==2)assert(!pp_update_indexed(r[2],&q,frames[2],N,mask,C,&state));
                if(i>=6)times[path][i-6]=now()-start;
            }
            if(i>=6)full+=state.full;
            if(!state.full)assert(!memcmp(blocks,mask,C*4));
            for(int j=1;j<3;j++)assert(!memcmp(frames[0],frames[j],N*4));
        }
        assert(!pp_update_indexed(r[2],&q,frames[2],N,mask,C,&state));
        assert(!state.full);
        for(int j=0;j<C;j++)assert(!mask[j]);
        printf("%s direct/retained/adaptive ms",names[mode]);
        for(int j=0;j<3;j++){
            qsort(times[j],30,sizeof(double),order);
            printf(" %.3f",times[j][14]);
        }
        printf(" full %d\n",full);
    }
    for(int i=0;i<3;i++){free(frames[i]);pp_destroy_renderer(r[i]);}
    free(mask);free(blocks);pp_close(scene);
}
