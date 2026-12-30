// Feed a decoded indexed pack on stdin. Compare the compact Blood path
// with the source index and time only the compact render.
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
    return t.tv_sec*1e3+t.tv_nsec/1e6;
}
static int compare(const void *a,const void *b) {
    return (*(const double *)a > *(const double *)b) - (*(const double *)a < *(const double *)b);
}
int main(void) {
    const size_t limit = 32*1024*1024;
    uint8_t *input = malloc(limit+1);
    assert(input);
    size_t n = fread(input,1,limit+1,stdin);
    pp_scene *scene;
    pp_renderer *regular,*compact;
    assert(!ferror(stdin) && n<=limit && !pp_open(input,n,NULL,&scene));
    free(input);
    assert(!pp_create_renderer(scene,&regular));
    assert(!pp_create_indexed_view(scene,256*128,&compact));
    uint8_t a[256*128*4], b[sizeof a];
    pp_target x={a,sizeof a,256*4}, y={b,sizeof b,256*4};
    const char *names[]={"still","pan","diagonal","scaled","unaligned","jump","zoom"};
    for (unsigned mode=0;mode<7;mode++) {
        double times[80];
        for (unsigned i=0;i<96;i++) {
            unsigned d=abs(24-(int)(i%48)), scale=mode==3||mode==4?3:1;
            unsigned left=mode==5?i*677%1200:336+(mode?d*(mode==3?3:1):0);
            unsigned top=mode==5?i*293%464:240+(mode==2?d:0);
            unsigned w=mode==5?256+i%113:256;
            unsigned h=128*scale;
            if(mode==6) {
                w=256+16*d;
                h=w/2;
                left=860-w/2;
                top=360-h/2;
            }
            pp_request q={i%7?i*17:UINT64_MAX,{left,top,w*scale,h},256,
                          mode==5?128-i%16:128,NULL,0};
            assert(!pp_render(regular,&q,&x,NULL));
            double start=now();
            assert(!pp_render(compact,&q,&y,NULL));
            if(i>=16)times[i-16]=now()-start;
            assert(!memcmp(a,b,q.output_height*256*4));
        }
        qsort(times,80,sizeof(double),compare);
        printf("%s %.3f\n",names[mode],times[39]);
    }
    // Exercise adaptive playback through both native package ABIs.
    pp_indexed_state state={0};
    uint32_t prior[256*128],mask[32*16];
    for(unsigned i=0;i<8;i++){
        pp_request q={617+i*13,{697+i,303,81,39},256,128,NULL,0};
        assert(!pp_render(regular,&q,&x,NULL));
        assert(!pp_update_indexed(compact,&q,prior,256*128,mask,32*16,&state));
        assert(!memcmp(prior,a,sizeof a));
        assert(!pp_update_indexed(compact,&q,prior,256*128,mask,32*16,&state));
        assert(!state.full);
        for(unsigned j=0;j<32*16;j++)assert(!mask[j]);
    }
    pp_destroy_renderer(compact);
    // Mixed reduction and magnification. The reduced grid is 256 x 7.
    assert(pp_create_indexed_grid(scene,256*128,0,&compact)==PP_INVALID && !compact);
    assert(pp_create_indexed_grid(scene,256*128,131073,&compact)==PP_LIMIT && !compact);
    assert(pp_create_indexed_grid(scene,3440*1440+1,1,&compact)==PP_LIMIT && !compact);
    assert(!pp_create_indexed_grid(scene,256*128,256*7,&compact));
    pp_request mixed={617,{120,266,720,7},256,128,NULL,0};
    uint64_t wake=42,reference;
    assert(!pp_render(regular,&mixed,&x,NULL));
    assert(!pp_render(compact,&mixed,&y,NULL) && !memcmp(a,b,sizeof a));
    assert(!pp_next_filtered(regular,&mixed,&reference,0,1));
    assert(!pp_next_filtered(compact,&mixed,&wake,0,1) && wake==reference);
    mixed.world.height++;
    mixed.sample++;
    assert(pp_render(compact,&mixed,&y,NULL)==PP_LIMIT && !memcmp(a,b,sizeof a));
    assert(pp_next_filtered(compact,&mixed,&wake,0,1)==PP_LIMIT && wake==reference);
    mixed.world.height--;
    mixed.output_height++;
    uint8_t extra[256*129*4]={0};
    pp_target larger={extra,sizeof extra,256*4};
    assert(pp_render(compact,&mixed,&larger,NULL)==PP_LIMIT && extra[3]==0);
    assert(pp_next_filtered(compact,&mixed,&wake,0,1)==PP_LIMIT);
    mixed.output_height--;
    mixed.sample--;
    assert(!pp_render(compact,&mixed,&y,NULL) && !memcmp(a,b,sizeof a));
    pp_destroy_renderer(compact);
    pp_destroy_renderer(regular);
    pp_close(scene);
}
