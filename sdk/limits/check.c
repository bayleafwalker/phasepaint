#include "schedule.h"
#include <assert.h>
#include <string.h>

int main(void) {
    // At UINT64_MAX the third cell of the second row lights up.
    uint32_t wire[]={0x31545053,3,2,60,0xff000000,0xffffffff,2,0,
                     0,0,14,UINT32_MAX,UINT32_MAX,16,1722,1723};
    spt_track *t=NULL;
    spt_limits l=spt_defaults();
    assert(spt_open(NULL,sizeof wire,NULL,&t)==PP_INVALID && !t);
    l.max_bytes=sizeof wire-1;
    assert(spt_open((uint8_t *)wire,sizeof wire,&l,&t)==PP_LIMIT && !t);
    l.max_bytes=sizeof wire;
    l.max_keys=1;
    assert(spt_open((uint8_t *)wire,sizeof wire,&l,&t)==PP_LIMIT && !t);
    l.max_keys=2;
    assert(spt_open((uint8_t *)wire,sizeof wire,&l,&t)==PP_OK && t);
    memset(wire,0,sizeof wire);
    spt_position pos;
    assert(spt_seek(t,UINT64_MAX-1,&pos)==PP_OK && pos.index==0 && pos.next==UINT64_MAX);
    assert(spt_seek(t,UINT64_MAX,&pos)==PP_OK && pos.index==1 && !pos.next);
    assert(spt_seek(NULL,0,&pos)==PP_INVALID && spt_describe(t,NULL)==PP_INVALID);
    uint8_t bytes[24],initial[24];
    memset(bytes,99,sizeof bytes);
    memcpy(initial,bytes,sizeof initial);
    pp_request req={UINT64_MAX,{1,0,2,2},2,2,NULL,0};
    pp_target dst={bytes,19,12};
    assert(spt_render(t,&req,&dst)==PP_LIMIT && !memcmp(bytes,initial,sizeof bytes));
    dst.capacity=20;
    req.phase_count=1;
    assert(spt_render(t,&req,&dst)==PP_INVALID && !memcmp(bytes,initial,sizeof bytes));
    req.phase_count=0;
    req.world.x=UINT64_MAX;
    assert(spt_render(t,&req,&dst)==PP_INVALID && !memcmp(bytes,initial,sizeof bytes));
    req.world.x=1;
    assert(spt_render(t,&req,&dst)==PP_OK);
    for (unsigned i=0;i<24;i++) {
        unsigned n=i%12;
        uint8_t expected=n>=8?99:((i>=16 || n%4==3)?255:0);
        assert(bytes[i]==expected);
    }
    spt_close(t);
    spt_close(NULL);
    return 0;
}
