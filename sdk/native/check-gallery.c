// External mixed-profile host, plus optional allocation accounting on Linux.
#include "phasepaint.h"
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef TRACE_HEAP
#include "stream-internal.h"
static struct allocation { void *p; size_t bytes; } live[256];
static size_t used, peak, calls;
static unsigned fail, shrink;
void *__real_malloc(size_t);
void *__real_calloc(size_t,size_t);
void *__real_realloc(void *,size_t);
void __real_free(void *);

static size_t slot(void *p) {
    for(size_t i=0;i<256;i++)if(live[i].p==p)return i;
    abort();
}
static void *track(void *p,size_t n) {
    if(p){
        live[slot(NULL)]=(struct allocation){p,n};
        used+=n;
        if(used>peak)peak=used;
    }
    return p;
}
static int deny(void) {
    calls++;
    return fail && --fail==0;
}
void *__wrap_malloc(size_t n) {return deny()?NULL:track(__real_malloc(n),n);}
void *__wrap_calloc(size_t n,size_t m) {return deny()?NULL:track(__real_calloc(n,m),n*m);}
void __wrap_free(void *p) {
    if(p){
        size_t i=slot(p);
        used-=live[i].bytes;
        live[i]=(struct allocation){0};
    }
    __real_free(p);
}
void *__wrap_realloc(void *p,size_t n) {
    size_t i=slot(p);
    if(p && shrink && n<live[i].bytes){shrink--;return NULL;}
    void *next=__real_realloc(p,n);
    if(next && p){used-=live[i].bytes;live[i]=(struct allocation){0};}
    return track(next,n);
}
static pp_result read_exact(void *ctx,void *dst,size_t bytes) {
    return bytes && fread(dst,1,bytes,ctx)!=bytes ? PP_INVALID : PP_OK;
}
static void trim_failure(const char *file) {
    FILE *f=fopen(file,"rb");
    assert(f && !fseek(f,4,SEEK_SET));
    pp_scene *s;
    shrink=1;
    assert(!pp_internal_indexed(read_exact,f,1,0,8388608,NULL,NULL,&s));
    assert(!shrink);
    fclose(f);
    pp_gallery *g;
    pp_gallery_usage u;
    assert(!pp_gallery_create(UINT64_MAX,&g));
    assert(!pp_gallery_attach(g,s));
    assert(!pp_gallery_measure(g,&u));
    assert(u.resident==used && used>32*1024*1024);
    printf("Retained after refused shrink: %zu bytes\n",used);
    pp_gallery_destroy(g);
    pp_close(s);
    assert(!used);
}
#endif

static pp_scene *load(const char *file) {
    FILE *f=fopen(file,"rb");
    assert(f && !fseek(f,0,SEEK_END));
    size_t n=ftell(f);
    rewind(f);
    uint8_t *wire=malloc(n);
    assert(wire && fread(wire,1,n,f)==n);
    fclose(f);
    pp_scene *s;
    assert(!pp_open(wire,n,NULL,&s));
    free(wire);
    return s;
}

static pp_gallery_usage measure(pp_gallery *g) {
    pp_gallery_usage u;
    assert(!pp_gallery_measure(g,&u));
    assert(u.resident<=u.peak && u.peak<=u.limit);
    return u;
}

static void compare(pp_gallery_view *v,pp_scene *s,pp_request q) {
    pp_renderer *r;
    assert(!pp_create_renderer(s,&r));
    size_t bytes=4*q.output_width*q.output_height;
    pp_target target={malloc(bytes),bytes,4*q.output_width};
    assert(target.rgba);
    for(unsigned i=0;i<4;i++){
        q.sample=(uint64_t[]){UINT64_MAX,288,617,0}[i];
        const uint8_t *rgba;
        uint64_t bits,expected;
        assert(!pp_render(r,&q,&target,&expected));
#ifdef TRACE_HEAP
        size_t before=calls;
#endif
        assert(!pp_gallery_draw(v,&q,&rgba,&bits));
        assert(expected==bits && !memcmp(rgba,target.rgba,bytes));
#ifdef TRACE_HEAP
        assert(before==calls);
#endif
    }
    free(target.rgba);
    pp_destroy_renderer(r);
}

// Independently enumerate each allowed pass count, including limits that
// leave an incomplete row. The planner must pick the fewest passes.
static void policy_check(pp_scene *s,uint64_t overhead) {
    pp_gallery *g;
    assert(!pp_gallery_create(UINT64_MAX,&g));
    assert(!pp_gallery_attach(g,s));
    uint64_t base=measure(g).resident;
    pp_gallery_destroy(g);
    uint32_t seed=1234567;
    for(unsigned i=0;i<4096;i++){
        seed=1664525u*seed+1013904223u;
        uint32_t w=1+(seed>>16)%3440, h=1+seed%1440;
        uint32_t cols=1+((seed>>8)%1720), rows=1+(seed>>16)%720;
        pp_request q={0,{0,0,cols,rows},w,h,NULL,0};
        if(cols>w)cols=w;
        if(rows>h)rows=h;
        uint32_t available=(seed>>1)%160000, bound=1+seed%64;
        uint32_t n=1;
        while(n<=bound){
            uint32_t cells=cols*((rows+n-1)/n);
            if(cells<=131072 && cells<=available)break;
            n++;
        }
        assert(!pp_gallery_create(base+overhead+4*w*h+12*available,&g));
        assert(!pp_gallery_attach(g,s));
        pp_gallery_plan plan;
        pp_result rc=pp_gallery_preflight(g,s,&q,bound,0,&plan);
        if(n>bound)assert(rc==PP_LIMIT);
        else {
            assert(!rc && plan.passes==n);
            assert(plan.scratch_bytes==12*cols*((rows+n-1)/n));
        }
        pp_gallery_destroy(g);
    }
}

int main(int argc,char **argv) {
    assert(argc==3);
#ifdef TRACE_HEAP
    trim_failure(argv[1]);
#endif
    pp_scene *indexed=load(argv[1]), *layer=load(argv[2]);
    pp_gallery *g;
    assert(pp_gallery_create(0,&g)==PP_LIMIT && !g);
    assert(!pp_gallery_create(UINT64_MAX,&g));
    uint64_t empty=measure(g).resident;
    assert(!pp_gallery_attach(g,indexed));
    assert(pp_gallery_attach(g,indexed)==PP_INVALID);
    assert(!pp_gallery_attach(g,layer));
    uint64_t base=measure(g).resident;
#ifdef TRACE_HEAP
    assert(used==base);
    peak=used;
#endif
    pp_request a={617,{0,0,1720,720},501,213,NULL,0};
    pp_phase held={2,5};
    pp_request b={288,{0,0,96,48},137,55,&held,1};
    pp_gallery_plan pa,pb;
    assert(!pp_gallery_preflight(g,indexed,&a,64,0,&pa));
    assert(pa.passes==1 && pa.scratch_bytes==12*501*213);
    assert(!pp_gallery_preflight(g,layer,&b,1,0,&pb));
    assert(pb.scratch_bytes==4*96*48);
    uint64_t each=pb.additional_bytes;
    uint64_t split=pa.additional_bytes-pa.scratch_bytes+12*501*9;
    pp_gallery_destroy(g);
    policy_check(indexed,pa.additional_bytes-pa.scratch_bytes-pa.output_bytes);
    assert(!pp_gallery_create(base-1,&g));
    assert(!pp_gallery_attach(g,indexed));
    assert(pp_gallery_attach(g,layer)==PP_LIMIT);
    pp_gallery_destroy(g);

    // Eight views of each scene, all single-pass. Release out of order.
    uint64_t cap=base+8*each+8*pa.additional_bytes;
    assert(!pp_gallery_create(cap,&g));
    assert(!pp_gallery_attach(g,indexed) && !pp_gallery_attach(g,layer));
    pp_gallery_view *views[16],*v;
    for(int i=0;i<8;i++){
        assert(!pp_gallery_acquire(g,layer,&b,1,0,&pb,&views[i]));
        assert(pb.resident_after==base+(i+1)*each);
    }
    for(int i=8;i<16;i++){
        assert(!pp_gallery_acquire(g,indexed,&a,64,0,&pa,&views[i]));
        assert(pa.passes==1);
    }
    assert(measure(g).resident==cap);
#ifdef TRACE_HEAP
    assert(used==cap);
#endif
    for(int i=0;i<8;i++)pp_gallery_release(views[2*i]);
    assert(measure(g).resident==base+(cap-base)/2);
    // Destroy the remaining views with the gallery.
    printf("8 + 8 single-pass views: %" PRIu64 " bytes\n",cap);
    pp_gallery_destroy(g);
    assert(!pp_gallery_create(base+15*each+split,&g));
    assert(!pp_gallery_attach(g,indexed) && !pp_gallery_attach(g,layer));
#ifdef TRACE_HEAP
    peak=used;
#endif
    assert(pp_gallery_preflight(g,indexed,&a,65,0,&pa)==PP_INVALID);
    assert(pp_gallery_preflight(g,indexed,&a,0,1,&pa)==PP_INVALID);
    assert(pp_gallery_preflight(g,layer,&b,1,2,&pb)==PP_INVALID);
    for(int i=0;i<15;i++)assert(!pp_gallery_acquire(g,layer,&b,1,0,&pb,&views[i]));
    assert(pp_gallery_preflight(g,indexed,&a,23,0,&pa)==PP_LIMIT);
    assert(!pp_gallery_acquire(g,indexed,&a,24,0,&pa,&views[15]));
    assert(pa.passes==24 && pa.additional_bytes==split);
    pp_gallery_usage u=measure(g);
    assert(u.resident==u.limit && u.resident==u.peak);
#ifdef TRACE_HEAP
    assert(peak==u.peak && used==u.resident);
#endif
    printf("16 views: shared=%" PRIu64 " layer=%" PRIu64 " indexed=%" PRIu64 " total=%" PRIu64 "\n",
           base,each,split,u.resident);
    assert(pp_gallery_detach(g,layer)==PP_INVALID);
    assert(pp_gallery_acquire(g,indexed,&a,64,1,&pa,&v)==PP_LIMIT && !v);
    for(int i=0;i<15;i++)compare(views[i],layer,b);
    compare(views[15],indexed,a);
    for(int i=15;i>=0;i--)pp_gallery_release(views[i]);
    assert(measure(g).resident==base && measure(g).peak==u.limit);
    assert(!pp_gallery_detach(g,layer) && !pp_gallery_detach(g,indexed));
    assert(measure(g).resident==empty);
    pp_gallery_destroy(g);

    assert(!pp_gallery_create(base+split-1,&g));
    assert(!pp_gallery_attach(g,indexed) && !pp_gallery_attach(g,layer));
    assert(pp_gallery_acquire(g,indexed,&a,24,0,&pa,&v)==PP_LIMIT && !v);
    assert(!pp_gallery_preflight(g,indexed,&a,27,0,&pa));
    assert(pa.passes==27 && pa.scratch_bytes==12*501*8);
    assert(!pp_gallery_preflight(g,indexed,&a,24,1,&pa));
    assert(pa.width==470 && pa.height==200 && pa.resident_after<=base+split-1);
#ifdef TRACE_HEAP
    for(unsigned index=1;index<=2;index++){
        fail=index;
        assert(pp_gallery_acquire(g,indexed,&a,24,1,&pa,&v)==PP_NOMEM && !v);
        assert(!fail && used==base && measure(g).resident==base);
    }
#endif
    assert(!pp_gallery_acquire(g,indexed,&a,24,1,&pa,&v));
    const uint8_t *pixels=NULL;
    assert(pp_gallery_draw(v,&a,&pixels,NULL)==PP_LIMIT && !pixels);
    a.output_width=pa.width;
    a.output_height=pa.height;
    compare(v,indexed,a);
    pp_gallery_destroy(g);
    pp_close(indexed);
    pp_close(layer);
#ifdef TRACE_HEAP
    assert(!used);
#endif
}
