#include "schedule.h"
#include <errno.h>
#include <time.h>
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
    spt_set *s;
    pp_result status=spt_group_open(input+1,size,&limits,&s);
    if(status!=PP_OK){free(input);return 1;}
    // First SPT1 follows the validated directory.
    uint32_t header[4],dims[2];
    memcpy(header,input+1,16);
    memcpy(dims,input+1+16+4*header[2]+20*header[3]+8*header[1]+4,8);
    memset(input,0,size+1);free(input);
    uint32_t w=dims[0],h=dims[1];
    pp_target dst={malloc(w*h*4),w*h*4,w*4};
    if(!dst.rgba)return 2;
    const int paged=getenv("SPT_REFERENCE")!=NULL;
    const int measure=getenv("SPT_MEASURE")!=NULL;
    for(int i=5;i<argc;i++){
        pp_request q={number(argv[i],UINT64_MAX),{0,0,w,h},w,h,NULL,0};
        spt_observation o;
        clock_t begin=measure?clock():0;
        if((paged?spt_set_draw_paged:spt_set_draw)(s,&q,&dst,&o))return 2;
        if(measure)fprintf(stderr,"%.3f ",(double)(clock()-begin)*1000000/CLOCKS_PER_SEC);
        fprintf(stderr,"%" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 " %zu\n",
            o.events,o.next,o.layers,o.edges,o.resident_bytes);
        if(fwrite(dst.rgba,1,dst.capacity,stdout)!=dst.capacity)return 2;
    }
    free(dst.rgba);
    spt_set_close(s);
    return !!fflush(stdout);
}
