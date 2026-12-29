#include "schedule.h"
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint64_t number(const char *arg,uint64_t limit) {
    char *end;
    errno=0;
    uint64_t n=strtoull(arg,&end,10);
    if (errno || *arg<'0' || *arg>'9' || *end || n>limit) exit(2);
    return n;
}

int main(int argc,char **argv) {
    if (argc<5) return 2;
    spt_limits limits=spt_defaults();
    limits.page_bytes=number(argv[2],UINT32_MAX);
    limits.page_keys=number(argv[3],UINT32_MAX);
    limits.max_writes=number(argv[4],UINT32_MAX);
    for(int i=5;i<argc;i++) (void)number(argv[i],UINT64_MAX);
    FILE *f=fopen(argv[1],"rb");
    if (!f || fseek(f,0,SEEK_END)) return 2;
    long size=ftell(f);
    if (size<0 || size>limits.max_bytes) return 2;
    rewind(f);
    uint8_t *input=malloc((size_t)size+1);
    if (!input || fread(input+1,1,size,f)!=(size_t)size) return 2;
    fclose(f);
    spt_track *t;
    pp_result status=spt_open(input+1,size,&limits,&t);
    memset(input,0,size+1);free(input);
    if (status!=PP_OK) {fprintf(stderr,"error %d\n",status);return 1;}
    spt_info info;
    if (spt_describe(t,&info)) return 2;
    fprintf(stderr,"%u %u %u %u %zu %zu\n",info.count,info.pages,info.largest_page_bytes,
        info.busiest_page_writes,info.storage_bytes,info.index_bytes);
    uint32_t w=info.width,h=info.height;
    pp_target dst={malloc(w*h*4),w*h*4,w*4};
    if (!dst.rgba) return 2;
    for (int i=5;i<argc;i++) {
        uint64_t time=number(argv[i],UINT64_MAX);
        spt_position pos;
        pp_request q={time,{0,0,w,h},w,h,NULL,0};
        if (spt_seek(t,time,&pos) || spt_render(t,&q,&dst)) return 2;
        fprintf(stderr,"%u %u %u %" PRIu64 "\n",pos.index,pos.page,pos.slot,pos.next);
        if (fwrite(dst.rgba,1,dst.capacity,stdout)!=dst.capacity) return 2;
    }
    free(dst.rgba);
    spt_close(t);
    return !!fflush(stdout);
}
