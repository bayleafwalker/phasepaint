#include "phasepaint.h"
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>

int main(int argc, char **argv) {
    if (argc != 3) return 2;
    char *end;
    errno = 0;
    uint64_t sample = strtoull(argv[2], &end, 10);
    if (errno || *end || *argv[2]<'0' || *argv[2]>'9') return 2;
    FILE *f = fopen(argv[1],"rb");
    if (!f || fseek(f,0,SEEK_END)) return 2;
    long n = ftell(f);
    if (n<32 || n>33554432) return 2;
    rewind(f);
    uint8_t *bytes = malloc(n);
    if (!bytes || fread(bytes,1,n,f)!=(size_t)n) return 2;
    fclose(f);
    pp_scene *s;
    pp_renderer *r;
    pp_scene_info info;
    if (pp_open(bytes,n,NULL,&s)) return 1;
    free(bytes);
    if (pp_describe(s,&info) || pp_create_renderer(s,&r)) return 1;
    uint32_t w=info.width, h=info.height;
    pp_request req = {sample,{0,0,w,h},w,h,NULL,0};
    pp_target dst = {malloc(4*w*h),4*w*h,4*w};
    uint64_t events;
    if (pp_render(r,&req,&dst,&events)) return 1;
    for (uint32_t i=0; i<info.events; ++i) {
        char name[49];
        if ((events>>i & 1) && !pp_event_name(s,i,name)) fprintf(stderr,"%s\n",name);
    }
    int ok = fwrite(dst.rgba,1,dst.capacity,stdout)==dst.capacity && !fflush(stdout);
    free(dst.rgba);
    pp_destroy_renderer(r);
    pp_close(s);
    return !ok;
}
