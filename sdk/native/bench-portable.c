// Feed bench-portable.mjs full frames. Time only the in-process SDK call.
#define _POSIX_C_SOURCE 200809L
#include "panorama.h"
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

static double now(void) {
    struct timespec t;
    if (clock_gettime(CLOCK_MONOTONIC, &t)) exit(1);
    return 1000.0*t.tv_sec + t.tv_nsec/1000000.0;
}

int main(void) {
    size_t cap = 3*1024*1024+1;
    uint8_t *input = malloc(cap);
    if (!input) return 1;
    size_t n = fread(input,1,cap,stdin);
    pp_panorama *p;
    pp_scene_info info;
    if (ferror(stdin) || n == cap || pp_panorama_open(input,n,&p) ||
        pp_panorama_describe(p,&info)) return 1;
    free(input);
    for (int large=0; large<2; ++large) {
        uint32_t w = large ? 3440 : 1280, h = large ? 1440 : 535;
        pp_request q = {0,{0,0,info.width,info.height},w,h,NULL,0};
        pp_target dst = {malloc(4*w*h),4*w*h,4*w};
        if (!dst.rgba) return 1;
        for (int i=0; i<45; ++i) {
            q.sample = i;
            double start = now();
            if (pp_panorama_render(p,&q,NULL,&dst)) return 1;
            double elapsed = now()-start;
            fprintf(stderr,"%u %u %d %.6f\n",w,h,i,elapsed);
            if (fwrite(dst.rgba,1,dst.capacity,stdout)!=dst.capacity) return 1;
        }
        free(dst.rgba);
    }
    pp_panorama_close(p);
    return fflush(stdout)!=0;
}
