#include "schedule.h"
#include "abi.h"
#include <stdlib.h>
#include <string.h>

#if __BYTE_ORDER__ != __ORDER_LITTLE_ENDIAN__
#error "Native Lifeblood requires little endian storage"
#endif

struct spt_track {
    spt_info info;
    uint32_t *offsets;
    pp_scene *scene;
    pp_renderer *renderer;
    uint32_t active;
    uint32_t data[];
};

spt_limits spt_defaults(void) {
    return (spt_limits){67108864,1048576,8388608,4096,64000000};
}

static void release(spt_track *t) {
    pp_destroy_renderer(t->renderer);
    pp_close(t->scene);
    t->renderer=NULL;
    t->scene=NULL;
}

void spt_close(spt_track *t) {
    if (!t) return;
    release(t);
    free(t->offsets);
    free(t);
}

pp_result spt_open(const uint8_t *input, size_t size, const spt_limits *policy, spt_track **out) {
    if (!out) return PP_INVALID;
    *out=NULL;
    if (!input || size<44 || size%4) return PP_INVALID;
    spt_limits l=policy?*policy:spt_defaults();
    if (l.max_bytes<44 || l.max_bytes>67108864 || !l.max_keys || l.max_keys>1048576 ||
        l.page_bytes<64 || l.page_bytes>33554432 || !l.page_keys || l.page_keys>4096 ||
        !l.max_writes || l.max_writes>64000000) return PP_INVALID;
    if (size>l.max_bytes) return PP_LIMIT;
    if (memcmp(input,"SPT1",4)) return PP_UNSUPPORTED;
    uint32_t keys;
    memcpy(&keys,input+24,4);
    if (keys>l.max_keys) return PP_LIMIT;
    spt_track *t=calloc(1,sizeof *t+size);
    if (!t) return PP_NOMEM;
    memcpy(t->data,input,size);
    const uint32_t budget[3]={l.page_bytes,l.page_keys,l.max_writes};
    uint32_t unused=0, cost[3]={0};
    uint32_t status=spt_index(t->data,size/4,budget,3,&unused,0,cost,3);
    if (status!=1) {spt_close(t);return status==2?PP_LIMIT:PP_INVALID;}
    const size_t count=(size_t)cost[0]+1;
    t->offsets=malloc(count*sizeof(uint32_t));
    if (!t->offsets) {spt_close(t);return PP_NOMEM;}
    if (spt_index(t->data,size/4,budget,3,t->offsets,count,cost,3)!=1) {
        spt_close(t);return PP_INTERNAL;
    }
    t->info=(spt_info){t->data[1],t->data[2],t->data[3],keys,cost[0],cost[1],cost[2],
                       size,count*sizeof(uint32_t)};
    *out=t;
    return PP_OK;
}

pp_result spt_describe(const spt_track *t, spt_info *out) {
    if (!t || !out) return PP_INVALID;
    *out=t->info;
    return PP_OK;
}

pp_result spt_seek(const spt_track *t, uint64_t sample, spt_position *out) {
    if (!t || !out) return PP_INVALID;
    uint64_t pos[4];
    if (!spt_locate(t->data,t->info.storage_bytes/4,t->offsets,t->info.pages+1,sample,pos,4))
        return PP_INTERNAL;
    *out=(spt_position){(uint32_t)pos[0],(uint32_t)pos[1],(uint32_t)pos[2],pos[3]};
    return PP_OK;
}

static uint32_t start(const spt_track *t,uint32_t key) {
    return key?t->data[7+key*3]:8+3*t->info.count;
}

// Generate only the addressed page. The SDK indexes its own immutable
// copy with the normal Blood LFB1 reader before any destination write.
static pp_result select_page(spt_track *t,uint32_t p) {
    if (t->renderer && t->active==p) return PP_OK;
    release(t);
    uint32_t first=t->offsets[p],last=t->offsets[p+1],n=last-first;
    uint32_t a=start(t,first),b=start(t,last);
    size_t bytes=(15+n+b-a)*4;
    if (bytes>t->info.largest_page_bytes) return PP_INTERNAL;
    uint32_t *words=malloc(bytes);
    if (!words) return PP_NOMEM;
    uint32_t header[14]={0x3142464c,t->info.width,t->info.height,t->info.hz,
                         1,1,0,t->data[4],n,n>1,0,t->data[5],0,n};
    memcpy(words,header,sizeof header);
    for (uint32_t j=0;j<=n;j++) words[14+j]=15+n+start(t,first+j)-a;
    memcpy(words+15+n,t->data+a,(b-a)*4);
    pp_result status=pp_open((uint8_t *)words,bytes,NULL,&t->scene);
    free(words);
    if (status==PP_OK) status=pp_create_renderer(t->scene,&t->renderer);
    if (status!=PP_OK) {release(t);return status;}
    t->active=p;
    return PP_OK;
}

pp_result spt_render(spt_track *t, const pp_request *request, const pp_target *target) {
    if (!t || !request || request->phase_count || !target) return PP_INVALID;
    spt_position pos;
    pp_result status=spt_seek(t,request->sample,&pos);
    if (status!=PP_OK) return status;
    status=select_page(t,pos.page);
    if (status!=PP_OK) return status;
    pp_request q=*request;
    q.sample=pos.slot;
    return pp_render(t->renderer,&q,target,NULL);
}
