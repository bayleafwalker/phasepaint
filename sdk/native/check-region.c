#include "media.h"
#include "panorama.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static uint8_t input[8<<20],output[(3<<20)+1];
static size_t length,calls,consumed,fail;
static pp_result fetch(void *ctx,size_t offset,uint8_t *dst,size_t n) {
    assert(ctx==input && offset<=length && n<=length-offset);
    if (++calls==fail) return PP_INTERNAL;
    memcpy(dst,input+offset,n);
    consumed+=n;
    return PP_OK;
}

static pp_result run(size_t budget,size_t cap,size_t *written) {
    pp_rect64 v={23920,18360,10240,5600};
    calls=consumed=0;
    *written=SIZE_MAX;
    output[cap]=23;
    pp_result rc=pp_read_region(fetch,input,length,budget,v,output,cap,written);
    assert(output[cap]==23 && consumed<=budget && (rc==PP_OK || !*written));
    return rc;
}

int main(void) {
    length=fread(input,1,sizeof input,stdin);
    assert(length>16 && !ferror(stdin));
    size_t written;
    assert(run(length,sizeof output-1,&written)==PP_OK && written>4);
    size_t total=consumed,reads=calls,cap=written;
    assert(total<length && reads>2 && !memcmp(output,"PN01",4));
    assert(run(total-1,cap,&written)==PP_LIMIT && calls==2);
    assert(run(total,cap-1,&written)==PP_LIMIT);
    for (fail=1;fail<=reads;++fail)
        assert(run(total,cap,&written)==PP_INTERNAL && calls==fail);
    assert(run(total,cap,&written)==PP_OK && written==cap && consumed==total);
    fail=0;
    pp_rect64 v={23920,18360,10240,5600},coverage;
    assert(pp_read_covered_region(fetch,input,length,total,v,output,19,&written)==PP_LIMIT && !written);
    assert(pp_read_covered_region(fetch,input,length,total,v,output,cap+19,&written)==PP_LIMIT && !written);
    assert(pp_read_covered_region(fetch,input,length,total,v,output,cap+20,&written)==PP_OK && written==cap+20);
    pp_panorama *p=NULL;
    assert(pp_panorama_open(output,written,&p)==PP_OK);
    assert(pp_panorama_coverage(p,&coverage)==PP_OK && !memcmp(&coverage,&v,sizeof v));
    assert(!pp_panorama_contains(p,(pp_rect64){UINT64_MAX,0,1,1}));
    pp_request req={UINT64_MAX,v,1,1,NULL,0};
    uint32_t pixel=0;
    pp_target dst={(uint8_t *)&pixel,4,4};
    assert(pp_panorama_render(p,&req,NULL,&dst)==PP_OK);
    req.world.x--;
    pixel=123;
    uint64_t delta;
    pp_panorama_work work;
    assert(pp_panorama_render(p,&req,NULL,&dst)==PP_INVALID && pixel==123);
    assert(pp_panorama_estimate(p,&req,&work)==PP_INVALID);
    assert(pp_panorama_playback(p,&req,&work)==PP_INVALID);
    assert(pp_panorama_next(p,&req,&delta)==PP_INVALID);
    pp_panorama_close(p);
    printf("Recovered after %zu individual read failures, %zu input bytes and %zu output bytes\n",
           reads,total,cap);
}
