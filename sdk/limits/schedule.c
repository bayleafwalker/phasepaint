#include "schedule.h"
#include "surface.h"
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

struct spt_set {
    uint32_t count,groups,events,limit;
    uint32_t id[64],period[64],pages[64];
    spt_track *tracks[64];
    spt_event windows[64];
    uint32_t *frame,*ground;
    pp_scene *scene;
    pp_renderer *renderer;
};

void spt_set_close(spt_set *s) {
    if (!s) return;
    free(s->frame);
    free(s->ground);
    pp_destroy_renderer(s->renderer);
    pp_close(s->scene);
    for(uint32_t i=0;i<s->count;i++) spt_close(s->tracks[i]);
    free(s);
}

pp_result spt_set_open(const spt_input *in,uint32_t count,const uint32_t *periods,uint32_t groups,
                       const spt_event *windows,uint32_t events,const spt_limits *policy,spt_set **out) {
    if(!out) return PP_INVALID;
    *out=NULL;
    if(!in || !count || count>64 || !periods || !groups || groups>count ||
       events>64 || (events&&!windows)) return PP_INVALID;
    spt_limits limits=policy?*policy:spt_defaults();
    if(!policy) limits.page_bytes=33554432;
    if(limits.page_bytes>33554432 || limits.page_bytes<64 ||
       limits.max_writes>64000000 || limits.max_bytes>67108864) return PP_INVALID;
    size_t remaining=limits.max_bytes;
    unsigned seen[64]={0};
    for(uint32_t i=0;i<count;i++){
        if(in[i].group>=groups) return PP_INVALID;
        seen[in[i].group]=1;
        if(in[i].size>remaining) return PP_LIMIT;
        remaining-=in[i].size;
    }
    for(uint32_t i=0;i<groups;i++) if(!seen[i]) return PP_INVALID;
    for(uint32_t i=0;i<events;i++){
        spt_event e=windows[i];
        if(e.group>=groups || e.start>=e.end || (periods[e.group]&&e.end>periods[e.group])) return PP_INVALID;
    }
    spt_set *s=calloc(1,sizeof *s);
    if(!s) return PP_NOMEM;
    s->count=count;s->groups=groups;s->events=events;s->limit=limits.page_bytes;
    memcpy(s->period,periods,groups*sizeof *periods);
    if(events) memcpy(s->windows,windows,events*sizeof *windows);
    uint32_t max_work=limits.max_writes;
    if(!max_work){spt_set_close(s);return PP_INVALID;}
    limits.page_bytes=33554432/count;
    limits.max_writes=max_work<count?1:max_work/count;
    int compact=0;
    size_t merged,work;
retry:
    merged=32;work=0;
    for(uint32_t i=0;i<count;i++){
        pp_result rc=spt_open(in[i].bytes,in[i].size,&limits,&s->tracks[i]);
        if(rc==PP_LIMIT && !compact){
            for(uint32_t j=0;j<i;j++){spt_close(s->tracks[j]);s->tracks[j]=NULL;}
            compact=1;
            limits.page_keys=1;
            limits.page_bytes=33554432;
            limits.max_writes=max_work;
            goto retry;
        }
        if(rc!=PP_OK){spt_set_close(s);return rc;}
        spt_track *t=s->tracks[i];
        merged+=t->info.largest_page_bytes-32;
        work+=t->info.busiest_page_writes;
        if(merged>33554432||work>max_work){spt_set_close(s);return PP_LIMIT;}
        s->id[i]=in[i].group;
        uint32_t period=periods[s->id[i]];
        spt_position pos;
        if(memcmp(t->data+1,s->tracks[0]->data+1,16) ||
           (period && (spt_seek(t,period-1,&pos)!=PP_OK || pos.index+1!=t->info.count))){
            spt_set_close(s);return PP_INVALID;
        }
    }
    *out=s;
    return PP_OK;
}

static void wake(spt_observation *o,uint64_t sample,uint64_t delta,uint64_t layer,uint64_t edge) {
    if(!delta || delta>UINT64_MAX-sample) return;
    uint64_t when=sample+delta;
    if(!o->next || when<o->next){o->next=when;o->layers=o->edges=0;}
    if(when==o->next){o->layers|=layer;o->edges|=edge;}
}

pp_result spt_set_ground(spt_set *s,const pp_target *src) {
    if(!s)return PP_INVALID;
    const spt_info *info=&s->tracks[0]->info;
    pp_result rc=pp_copy_ground(&s->ground,info->width,info->height,src);
    if(rc==PP_OK){
        pp_destroy_renderer(s->renderer);
        s->renderer=NULL;
        pp_close(s->scene);
        s->scene=NULL;
    }
    return rc;
}

static pp_result compose(spt_set *s,const uint32_t *page,size_t bytes) {
    pp_destroy_renderer(s->renderer);s->renderer=NULL;
    pp_close(s->scene);s->scene=NULL;
    uint32_t *dst=malloc(bytes);
    if(!dst) return PP_NOMEM;
    const uint32_t *src=s->tracks[0]->data;
    uint32_t header[]={0x3142464c,src[1],src[2],src[3],s->count,s->count,0,src[4]};
    memcpy(dst,header,sizeof header);
    uint32_t pos=8+3*s->count;
    for(uint32_t i=0;i<s->count;i++){
        const spt_track *t=s->tracks[i];
        pos=spt_layer(t->data,t->info.storage_bytes/4,t->offsets[page[i]],t->offsets[page[i]+1],
                      i,pos,dst,bytes/4);
        if(!pos){free(dst);return PP_INTERNAL;}
    }
    pp_result rc=pos==bytes/4?pp_open((uint8_t*)dst,bytes,NULL,&s->scene):PP_INTERNAL;
    free(dst);
    if(rc!=PP_OK) return rc;
    rc=pp_create_renderer(s->scene,&s->renderer);
    if(rc==PP_OK && s->ground){
        pp_target base={(uint8_t*)s->ground,(size_t)src[1]*src[2]*4,src[1]*4};
        rc=pp_set_ground(s->renderer,&base);
        if(rc!=PP_OK){pp_destroy_renderer(s->renderer);s->renderer=NULL;}
    }
    if(rc==PP_OK) memcpy(s->pages,page,s->count*sizeof *page);
    return rc;
}

static pp_result evaluate(spt_set *s,const pp_request *q,const pp_target *target,spt_observation *result,int direct) {
    if(!s || !q || !target || !result || q->phase_count>s->groups || (q->phase_count&&!q->phases)) return PP_INVALID;
    const size_t width=s->tracks[0]->info.width,height=s->tracks[0]->info.height;
    if(!target->rgba || !pp_view_fits(q,width,height))return PP_INVALID;
    if(!pp_target_fits(target,q->output_width,q->output_height))return PP_LIMIT;
    spt_observation obs={.resident_bytes=32};
    uint64_t time[64];
    uint32_t page[64],held[64];
    pp_phase slots[64];
    for(uint32_t i=0;i<s->groups;i++){
        pp_phase phase=i<q->phase_count?q->phases[i]:(pp_phase){0,0};
        held[i]=phase.denominator;
        if(!spt_local(q->sample,s->period[i],phase.numerator,phase.denominator,&time[i],1))return PP_INVALID;
    }
    for(uint32_t i=0;i<s->events;i++){
        spt_event e=s->windows[i];
        uint64_t answer[2],bit=UINT64_C(1)<<i;
        if(!spt_window(time[e.group],s->period[e.group],e.start,e.end,answer,2))return PP_INTERNAL;
        if(answer[0])obs.events|=bit;
        if(!held[e.group])wake(&obs,q->sample,answer[1],0,bit);
    }
    for(uint32_t i=0;i<s->count;i++){
        spt_track *t=s->tracks[i];
        uint32_t g=s->id[i];
        spt_position pos;
        pp_result rc=spt_seek(t,time[g],&pos);
        if(rc!=PP_OK)return rc;
        page[i]=pos.page;
        uint32_t first=t->offsets[pos.page],last=t->offsets[pos.page+1];
        slots[i]=(pp_phase){pos.slot,last-first};
        obs.resident_bytes+=4*(7+last-first+start(t,last)-start(t,first));
        uint64_t next=pos.next?pos.next:s->period[g];
        if(next && !held[g] && t->info.count>1)wake(&obs,q->sample,next-time[g],UINT64_C(1)<<i,0);
    }
    if(obs.resident_bytes>s->limit)return PP_LIMIT;
    if(direct){
        if(!s->frame){
            s->frame=malloc(width*height*4);
            if(!s->frame)return PP_NOMEM;
        }
        if(s->ground)memcpy(s->frame,s->ground,width*height*4);
        for(uint32_t i=0;i<s->count;i++){
            const spt_track *t=s->tracks[i];
            uint32_t key=t->offsets[page[i]]+slots[i].numerator;
            uint32_t a=start(t,key),b=start(t,key+1);
            if(pp_ink(s->frame,width*height,width,(i||s->ground)?0:t->data[4],t->data[5],t->data+a,b-a)!=PP_OK)
                return PP_INTERNAL;
        }
        pp_transfer(s->frame,width,q,target);
        *result=obs;
        return PP_OK;
    }
    if(!s->renderer || memcmp(s->pages,page,s->count*sizeof *page)){
        pp_result rc=compose(s,page,obs.resident_bytes);
        if(rc!=PP_OK)return rc;
    }
    pp_request request=*q;
    request.phases=slots;request.phase_count=s->count;
    pp_result rc=pp_render(s->renderer,&request,target,NULL);
    if(rc==PP_OK)*result=obs;
    return rc;
}

pp_result spt_set_draw(spt_set *s,const pp_request *q,const pp_target *target,spt_observation *result){
    return evaluate(s,q,target,result,1);
}

pp_result spt_set_draw_paged(spt_set *s,const pp_request *q,const pp_target *target,spt_observation *result){
    return evaluate(s,q,target,result,0);
}

// SPG1 directories may be unaligned, including the two u64 timestamps.
static uint32_t word(const uint8_t *p){
    uint32_t value;
    memcpy(&value,p,sizeof value);
    return value;
}
static uint64_t stamp64(const uint8_t *p){
    uint64_t value;
    memcpy(&value,p,sizeof value);
    return value;
}
pp_result spt_group_open(const uint8_t *data,size_t size,const spt_limits *policy,spt_set **out){
    if(!out) return PP_INVALID;
    *out=NULL;
    if(!data || size<16 || size%4)return PP_INVALID;
    if(size>67108864 || (policy && size>policy->max_bytes))return PP_LIMIT;
    if(memcmp(data,"SPG1",4))return PP_UNSUPPORTED;
    uint32_t n=word(data+4),g=word(data+8),e=word(data+12);
    if(!n || n>64 || !g || g>n || e>64)return PP_INVALID;
    size_t at=16+4*g+20*e+8*n;
    if(at>size)return PP_INVALID;
    const uint8_t *p=data+16;
    uint32_t periods[64];
    spt_event events[64];
    spt_input inputs[64];
    for(uint32_t i=0;i<g;i++,p+=4)periods[i]=word(p);
    for(uint32_t i=0;i<e;i++,p+=20)events[i]=(spt_event){word(p),stamp64(p+4),stamp64(p+12)};
    for(uint32_t i=0;i<n;i++,p+=8){
        uint32_t end=word(p+4);
        if(end<=at || end>size || end%4)return PP_INVALID;
        inputs[i]=(spt_input){data+at,end-at,word(p)};
        at=end;
    }
    if(at!=size)return PP_INVALID;
    return spt_set_open(inputs,n,periods,g,events,e,policy,out);
}
