#include "media.h"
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
    printf("Recovered after %zu individual read failures, %zu input bytes and %zu output bytes\n",
           reads,total,cap);
}
