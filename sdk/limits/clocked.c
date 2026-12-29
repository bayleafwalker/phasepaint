#include "clocked.h"
#include <stdlib.h>
#include <string.h>

struct spt_clocked {
    pp_scene *control;
    spt_set *body;
    pp_scene_info info;
};

void spt_clocked_close(spt_clocked *plate) {
    if (!plate) return;
    pp_close(plate->control);
    spt_set_close(plate->body);
    free(plate);
}

static uint32_t word(const uint8_t *bytes, size_t i) {
    uint32_t value;
    memcpy(&value,bytes+4*i,4);
    return value;
}

// Both component readers have validated lengths, offsets and ordering.
// Compare the binding using unaligned loads from the caller's byte slices.
static pp_result bind_plate(spt_clocked *p, const uint8_t *c, const uint8_t *g) {
    uint32_t n=p->info.layers;
    if (word(g,1)!=n || word(g,2)!=n || word(g,3)!=0) return PP_INVALID;
    size_t pos=4+3*n, head=8+3*p->info.clocks+54*p->info.events;
    p->info.width=word(g,pos+1);
    p->info.height=word(g,pos+2);
    for (uint32_t i=0; i<n; ++i) {
        uint32_t count=word(c,head+2);
        size_t dir=4+n+2*i;
        // The control reader checks the first offset and monotonicity.
        if (word(c,head+3+count)!=head+4+count ||
            word(g,4+i)!=count || word(g,dir)!=i ||
            word(g,pos+3)!=p->info.hz || word(g,pos+4)!=word(c,7) ||
            word(g,pos+5)!=word(c,head) || word(g,pos+6)!=count) return PP_INVALID;
        for (uint32_t j=0; j<count; ++j)
            if (word(g,pos+8+3*j)!=j || word(g,pos+9+3*j)) return PP_INVALID;
        head+=4+count;
        pos=word(g,dir+1)/4;
    }
    return PP_OK;
}

pp_result spt_clocked_open(const uint8_t *control, size_t cn, const uint8_t *group, size_t gn,
                           const spt_limits *policy, spt_clocked **out) {
    if (!out) return PP_INVALID;
    *out=NULL;
    if (!control || !group || cn<32 || gn<16) return PP_INVALID;
    const size_t cap=64u*1024*1024;
    size_t limit=policy ? policy->max_bytes : cap;
    if (limit>cap) return PP_INVALID;
    if (cn>limit || gn>limit-cn || cn>4*(8+3*64+54*64+64*(4+4096))) return PP_LIMIT;
    if (memcmp(control,"LFB1",4)) return PP_UNSUPPORTED;
    if (word(control,1)!=1 || word(control,2)!=1) return PP_INVALID;
    spt_clocked *p=calloc(1,sizeof *p);
    if (!p) return PP_NOMEM;
    pp_result rc=pp_open(control,cn,NULL,&p->control);
    if (rc==PP_OK) rc=pp_describe(p->control,&p->info);
    if (rc==PP_OK) rc=spt_group_open(group,gn,policy,&p->body);
    if (rc==PP_OK) rc=bind_plate(p,control,group);
    if (rc!=PP_OK) { spt_clocked_close(p); return rc; }
    *out=p;
    return PP_OK;
}

pp_result spt_clocked_describe(const spt_clocked *p, pp_scene_info *out) {
    if (!p || !out) return PP_INVALID;
    *out=p->info;
    return PP_OK;
}

pp_result spt_clocked_event_name(const spt_clocked *p, uint32_t index, char name[49]) {
    return p ? pp_event_name(p->control,index,name) : PP_INVALID;
}

pp_result spt_clocked_ground(spt_clocked *plate,const pp_target *src) {
    return plate ? spt_set_ground(plate->body,src) : PP_INVALID;
}

pp_result spt_clocked_draw(spt_clocked *p, const pp_request *q, const pp_target *target,
                          spt_observation *out) {
    if (!p || !out) return PP_INVALID;
    pp_control_state state;
    pp_result rc=pp_control(p->control,q,&state);
    if (rc!=PP_OK) return rc;
    pp_request resolved=*q;
    resolved.phases=state.poses;
    resolved.phase_count=p->info.layers;
    spt_observation obs;
    rc=spt_set_draw(p->body,&resolved,target,&obs);
    if (rc!=PP_OK) return rc;
    obs.events=state.events;
    obs.next=state.next;
    obs.layers=state.layers;
    obs.edges=state.edges;
    *out=obs;
    return PP_OK;
}
