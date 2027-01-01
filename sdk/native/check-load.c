#include "request.h"
#include "panorama.h"
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef TRACE_HEAP
#include "trace-heap.h"
#endif

typedef struct {
    pp_request q;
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
    f->q=request;
    if(pp_scene_panorama(s))f->q.world=(pp_rect64){23920,18360,10240,5600};
    assert(!pp_create_renderer(s,&r));
    assert(!pp_render(r,&f->q,&dst,&f->events));
    pp_destroy_renderer(r);
    pp_close(s);
}

static pp_result replace(pp_gallery *g,pp_gallery_slot *v,const fixture *f) {
    return pp_gallery_replace(g,v,f->wire,f->n,f->n,NULL,NULL,&f->q,1,0);
}

static void verify(pp_gallery_slot *v,const fixture *f) {
    assert(v->events==f->events && !memcmp(v->rgba,f->pixels,sizeof f->pixels));
    const uint8_t *rgba;
    uint64_t events;
    assert(!pp_gallery_draw(v->view,&f->q,&rgba,&events));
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

static void water(const fixture *full,const fixture *cut) {
    pp_gallery *g;
    pp_gallery_slot a={0},b={0};
    assert(!pp_gallery_create(UINT64_MAX,&g));
    assert(!replace(g,&a,full) && !replace(g,&b,cut));
    assert(!a.plan.scratch_bytes && !b.plan.scratch_bytes);
    const uint64_t times[]={288,553,UINT64_MAX,0,1ULL<<57,288};
    pp_phase holds[6]={{1,3},{0},{0},{0},{0},{1,2}};
    pp_request q=cut->q;
    pp_gallery_usage start,end;
    assert(!pp_gallery_measure(g,&start));
#ifdef TRACE_HEAP
    size_t initial=calls;
#endif
    for(size_t i=0;i<sizeof times/sizeof *times;i++){
        q.sample=times[i];
        q.phases=holds;
        q.phase_count=i%3==0?0:i%3==1?1:6;
        const uint8_t *left,*right;
        assert(!pp_gallery_draw(a.view,&q,&left,NULL));
        assert(!pp_gallery_draw(b.view,&q,&right,NULL));
        assert(!memcmp(left,right,sizeof cut->pixels));
    }
    const uint8_t *ignored=NULL;
    q.world.x--;
    assert(pp_gallery_draw(b.view,&q,&ignored,NULL)==PP_INVALID && !ignored);
    assert(!memcmp(a.rgba,b.rgba,sizeof cut->pixels));
    assert(!pp_gallery_measure(g,&end) && start.resident==end.resident);
#ifdef TRACE_HEAP
    assert(initial==calls);
#endif
    assert(!pp_gallery_clear(g,&a) && !pp_gallery_clear(g,&b));
    pp_gallery_destroy(g);

    // A destination ceiling must select a smaller grid without changing the camera.
    pp_limits limits={4*1024*1024,2000};
    assert(!pp_gallery_create(UINT64_MAX,&g));
    assert(pp_gallery_replace(g,&b,cut->wire,cut->n,cut->n,&limits,NULL,&cut->q,1,0)==PP_LIMIT);
    assert(!pp_gallery_replace(g,&b,cut->wire,cut->n,cut->n,&limits,NULL,&cut->q,1,1));
    assert(b.plan.width*b.plan.height<=2000);
    q=cut->q;
    q.output_width=b.plan.width;
    q.output_height=b.plan.height;
    assert(!pp_gallery_replace(g,&a,full->wire,full->n,full->n,NULL,NULL,&q,1,0));
    assert(!memcmp(a.rgba,b.rgba,b.plan.output_bytes));
    printf("water and world matched six seeks and fitted %u x %u\n",q.output_width,q.output_height);
    assert(!pp_gallery_clear(g,&a) && !pp_gallery_clear(g,&b));
    pp_gallery_destroy(g);
}

int main(int argc,char **argv) {
    assert(argc>=3);
    fixture base,detail;
    reference(&base,argv[1]);
    for(int i=2;i<argc;i++){
        if(!strcmp(argv[i],"--water")){
            fixture full,cut,control;
            assert(i+3<argc);
            reference(&full,argv[i+1]);
            reference(&cut,argv[i+2]);
            reference(&control,argv[i+3]);
            size_t changed=0;
            for(size_t j=0;j<sizeof cut.pixels;j+=4)
                changed+=memcmp(cut.pixels+j,control.pixels+j,4)!=0;
            assert(changed>0);
            printf("omitting off-camera sources changed %zu water pixels\n",changed);
            free(control.wire);
            water(&full,&cut);
            free(full.wire);
            free(cut.wire);
            continue;
        }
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
