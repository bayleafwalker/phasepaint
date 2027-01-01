#include "request.h"
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef TRACE_HEAP
#include "trace-heap.h"
#endif

typedef struct {
    uint8_t *wire;
    size_t n;
    uint8_t pixels[137*55*4];
    uint64_t events;
} fixture;
static const pp_request request={288,{0,0,96,48},137,55,NULL,0};

static void reference(fixture *f,const char *path) {
    FILE *file=fopen(path,"rb");
    assert(file && !fseek(file,0,SEEK_END));
    f->n=ftell(file);
    rewind(file);
    f->wire=malloc(f->n);
    assert(f->wire && fread(f->wire,1,f->n,file)==f->n);
    fclose(file);
    pp_scene *s;
    pp_renderer *r;
    pp_edition e;
    pp_target dst={f->pixels,sizeof f->pixels,137*4};
    assert(!pp_open_edition(f->wire,f->n,f->n,NULL,NULL,&e,&s));
    assert(!pp_create_renderer(s,&r));
    assert(!pp_render(r,&request,&dst,&f->events));
    pp_destroy_renderer(r);
    pp_close(s);
}

static pp_result replace(pp_gallery *g,pp_gallery_slot *v,const fixture *f) {
    return pp_gallery_replace(g,v,f->wire,f->n,f->n,NULL,NULL,&request,1,0);
}

static void verify(pp_gallery_slot *v,const fixture *f) {
    assert(v->events==f->events && !memcmp(v->rgba,f->pixels,sizeof f->pixels));
    const uint8_t *rgba;
    uint64_t events;
    assert(!pp_gallery_draw(v->view,&request,&rgba,&events));
    assert(events==f->events && !memcmp(rgba,f->pixels,sizeof f->pixels));
}

static uint64_t run(fixture *base,fixture *detail,uint64_t limit,int refuse) {
#ifdef TRACE_HEAP
    size_t before=used;
    peak=used;
    reallocs=0;
#endif
    pp_gallery *g;
    pp_gallery_slot v={0};
    assert(!pp_gallery_create(limit,&g));
    assert(!replace(g,&v,base));
    pp_gallery_usage start,end;
    assert(!pp_gallery_measure(g,&start));
    pp_gallery_view *old=v.view;
    assert(pp_gallery_replace(g,&v,detail->wire,detail->n,detail->n-1,NULL,NULL,&request,1,0)==PP_LIMIT);
    if(limit==UINT64_MAX){
        pp_request bad=request;
        bad.world.x=UINT64_MAX;
        assert(pp_gallery_replace(g,&v,detail->wire,detail->n,detail->n,NULL,NULL,&bad,1,0)==PP_INVALID);
        pp_gallery_view *shared;
        pp_gallery_plan plan;
        assert(!pp_gallery_acquire(g,v.scene,&request,1,0,&plan,&shared));
        assert(pp_gallery_clear(g,&v)==PP_INVALID && replace(g,&v,detail)==PP_INVALID);
        pp_gallery_release(shared);
    }
    if(detail->wire[0]==31){
        detail->wire[detail->n-8]^=1;
        assert(replace(g,&v,detail)==PP_INVALID);
        detail->wire[detail->n-8]^=1;
    }
    assert(old==v.view);
    verify(&v,base);
    pp_result rc;
#ifdef TRACE_HEAP
    for(unsigned i=1;;i++){
        assert(i<32);
        fail=i;
        rc=replace(g,&v,detail);
        fail=0;
        assert(!pp_gallery_measure(g,&end));
        assert(end.resident==used-before && end.peak==peak-before && !reallocs);
        if(rc!=PP_NOMEM)break;
        assert(end.resident==start.resident && old==v.view);
        verify(&v,base);
    }
#else
    rc=replace(g,&v,detail);
#endif
    assert(rc==(refuse?PP_LIMIT:PP_OK));
    assert(!pp_gallery_measure(g,&end) && end.peak<=limit);
    if(refuse)assert(end.resident==start.resident && old==v.view);
    verify(&v,refuse?base:detail);
    assert(!pp_gallery_clear(g,&v) && !v.view && !v.scene);
    pp_gallery_destroy(g);
#ifdef TRACE_HEAP
    assert(used==before);
#endif
    return end.peak;
}

// A small layered scene can fit while its inflater cannot. Exercise the
// opening boundary without a view whose destination might hide that peak.
static void opening(const fixture *f) {
    uint64_t cap=UINT64_MAX;
    for(int pass=0;pass<3;pass++){
#ifdef TRACE_HEAP
        size_t before=used;
        peak=used;
#endif
        pp_gallery *g;
        pp_gallery_usage u,start;
        assert(!pp_gallery_create(cap,&g));
        assert(!pp_gallery_measure(g,&start));
        pp_scene *scene=NULL;
        pp_edition edition={.crc=42};
        pp_result rc=pp_gallery_open_edition(g,f->wire,f->n,f->n,NULL,NULL,&edition,&scene);
        assert(!pp_gallery_measure(g,&u));
#ifdef TRACE_HEAP
        assert(used-before==u.resident && peak-before==u.peak);
#endif
        if(pass==2){
            assert(rc==PP_LIMIT && !scene && edition.crc==42 && u.resident==start.resident);
        }else{
            assert(!rc && scene && (!pass || cap==u.peak));
            if(f->wire[0]==31 && edition.media.format[0]=='L')assert(u.peak>u.resident);
            cap=u.peak-pass;
            assert(!pp_gallery_detach(g,scene));
            pp_close(scene);
        }
        pp_gallery_destroy(g);
#ifdef TRACE_HEAP
        assert(used==before);
#endif
    }
}

int main(int argc,char **argv) {
    assert(argc>=3);
    fixture base,detail;
    reference(&base,argv[1]);
    for(int i=2;i<argc;i++){
        reference(&detail,argv[i]);
        opening(&detail);
        uint64_t bytes=run(&base,&detail,UINT64_MAX,0);
        assert(run(&base,&detail,bytes,0)==bytes);
        assert(run(&base,&detail,bytes-1,1)<bytes);
        uint32_t hash=2166136261u;
        for(size_t j=0;j<sizeof detail.pixels;j++)hash=(hash^detail.pixels[j])*16777619u;
        printf("replacement %d peak %" PRIu64 " bytes, rgba %08" PRIx32 " events %" PRIu64
               ", exact cap and rollback passed\n",i-1,bytes,hash,detail.events);
        free(detail.wire);
    }
    free(base.wire);
    return 0;
}
