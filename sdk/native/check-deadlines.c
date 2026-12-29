// Fixed binary protocol for the SDK conformance runner. Read a decoded
// program, then crop, dimensions, start sample and length for each case.
#include "phasepaint.h"
#include <stdio.h>
#include <stdlib.h>

int main(void) {
    uint32_t bytes;
    if(fread(&bytes,4,1,stdin)!=1||bytes<32||bytes>33554432)return 2;
    uint8_t *input=malloc(bytes);
    if(!input||fread(input,1,bytes,stdin)!=bytes)return 2;
    pp_scene *scene;
    if(pp_open(input,bytes,NULL,&scene)!=PP_OK)return 3;
    free(input);
    pp_work work;
    if(pp_describe_work(scene,&work)!=PP_OK)return 4;
    uint64_t counts[]={work.max_spans,work.max_source_writes,work.max_wake_edges,work.max_wake_spans};
    if(fwrite(counts,8,4,stdout)!=4)return 5;
    for(;;){
        uint64_t in[8];
        size_t n=fread(in,1,sizeof in,stdin);
        if(!n&&feof(stdin))break;
        if(n!=sizeof in||in[4]>3440||in[5]>1440||!in[7]||in[7]>65536||
            in[7]-1>UINT64_MAX-in[6])return 6;
        pp_request q={in[6],{in[0],in[1],in[2],in[3]},in[4],in[5],NULL,0};
        for(uint64_t j=0;j<in[7];j++){
            uint64_t out[2];
            q.sample=in[6]+j;
            if(pp_next_visual_change(scene,&q,out)!=PP_OK||
               pp_next_change(scene,&q,out+1)!=PP_OK)return 7;
            if(fwrite(out,8,2,stdout)!=2)return 8;
        }
    }
    pp_close(scene);
    return fflush(stdout)!=0;
}
