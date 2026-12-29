#include "schedule.h"
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>

// Cross-host witness. Two tracks share a three-pose gate, a third
// overlaps them on a separate turn. The last pages contain one pose.
int main(void){
    uint32_t a[]={0x31545053,3,1,60,0xff000000,0xff000001,3,0,0,0,19,2,0,21,4,0,23,0,3,0,1,2,3};
    uint32_t b[]={0x31545053,3,1,60,0xff000000,0xff000002,3,0,0,0,17,2,0,19,4,0,19,1,3};
    uint32_t c[]={0x31545053,3,1,60,0xff000000,0xff000003,3,0,0,0,19,3,0,19,5,0,21,1,2,0,1};
    spt_input in[]={{(uint8_t*)a,sizeof a,0},{(uint8_t*)b,sizeof b,0},{(uint8_t*)c,sizeof c,1}};
    uint32_t periods[]={6,7};
    spt_event events[]={{0,2,4},{1,0,3},{1,0,7}};
    spt_limits policy=spt_defaults();
    policy.page_keys=2;
    spt_set *s=NULL;
    periods[0]=4;
    assert(spt_set_open(in,3,periods,2,events,3,&policy,&s)==PP_INVALID && !s);
    periods[0]=6;
    events[2].end=8;
    assert(spt_set_open(in,3,periods,2,events,3,&policy,&s)==PP_INVALID && !s);
    events[2].end=7;
    pp_request q={0,{0,0,3,1},3,1,NULL,0};
    uint32_t pixels[4]={0};
    pp_target dst={(uint8_t*)pixels,sizeof pixels,16};
    spt_observation o={0};
    policy.max_writes=5;
    assert(spt_set_open(in,3,periods,2,events,3,&policy,&s)==PP_LIMIT && !s);
    policy.max_writes=6;
    assert(spt_set_open(in,3,periods,2,events,3,&policy,&s)==PP_OK);
    spt_set_close(s);
    policy.max_writes=64000000;
    policy.page_bytes=171;
    assert(spt_set_open(in,3,periods,2,events,3,&policy,&s)==PP_OK);
    assert(spt_set_draw(s,&q,&dst,&o)==PP_LIMIT && !pixels[0] && !o.resident_bytes);
    spt_set_close(s);
    policy.page_bytes=172;
    assert(spt_set_open(in,3,periods,2,events,3,&policy,&s)==PP_OK);
    memset(a,0,sizeof a);memset(events,0,sizeof events);memset(periods,0,sizeof periods);
    pp_phase overrides[]={{1,1},{0,0}};
    q.phases=overrides;q.phase_count=2;
    assert(spt_set_draw(s,&q,&dst,&o)==PP_INVALID && !pixels[0]);
    overrides[0]=(pp_phase){0,0};
    for(int mode=0;mode<3;mode++){
        if(mode==1)overrides[0]=(pp_phase){1,3};
        if(mode==2)overrides[1]=(pp_phase){UINT32_MAX-1,UINT32_MAX};
        for(int i=42;i>=0;i--){
            q.sample=i==42?UINT64_MAX:(uint64_t)i*13%42;
            assert(spt_set_draw(s,&q,&dst,&o)==PP_OK && !pixels[3]);
            uint32_t ref[4]={0};
            pp_target other={(uint8_t*)ref,sizeof ref,16};
            spt_observation old={0};
            assert(spt_set_draw_paged(s,&q,&other,&old)==PP_OK);
            assert(!memcmp(ref,pixels,sizeof ref) && o.events==old.events && o.next==old.next &&
                   o.layers==old.layers && o.edges==old.edges && o.resident_bytes==old.resident_bytes);
            pp_request crop=q;
            crop.world=(pp_rect64){1,0,1,1};
            crop.output_height=2;
            uint32_t rows[8]={0};
            pp_target padded={(uint8_t*)rows,27,16};
            assert(spt_set_draw(s,&crop,&padded,&old)==PP_LIMIT && !rows[0]);
            padded.capacity=28;
            assert(spt_set_draw(s,&crop,&padded,&old)==PP_OK && !rows[3] && !rows[7]);
            for(int k=0;k<3;k++)assert(rows[k]==pixels[1] && rows[k+4]==pixels[1]);
            printf("%" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 " %zu %u %u %u\n",
                   o.events,o.next,o.layers,o.edges,o.resident_bytes,pixels[0]&255,pixels[1]&255,pixels[2]&255);
        }
    }
    spt_set_close(s);
    uint32_t turn=6;
    assert(spt_set_open(in+1,1,&turn,1,NULL,0,&policy,&s)==PP_OK);
    uint32_t backdrop[4]={0xffaabbcc,0xff556677,0xff010203,0};
    pp_target base={(uint8_t*)backdrop,sizeof backdrop,16};
    q.sample=0;q.phases=NULL;q.phase_count=0;
    assert(spt_set_ground(s,&base)==PP_OK);
    backdrop[2]=0;
    assert(spt_set_ground(s,&base)==PP_INVALID);
    // Find a sample where one pixel is uncovered.
    int seen=0;
    for(q.sample=0;q.sample<42;q.sample++){
        uint32_t ref[4]={0};
        pp_target other={(uint8_t*)ref,sizeof ref,16};
        assert(spt_set_draw(s,&q,&dst,&o)==PP_OK);
        assert(spt_set_draw_paged(s,&q,&other,&o)==PP_OK);
        assert(!memcmp(ref,pixels,sizeof ref));
        if(pixels[2]==0xff010203)seen++;
    }
    assert(seen==28 && spt_set_ground(s,NULL)==PP_OK);
    spt_set_close(s);
    return 0;
}
