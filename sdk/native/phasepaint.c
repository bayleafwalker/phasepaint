#include "phasepaint.h"
#include "panorama.h"
#include "surface.h"
#include "abi.h"
#include "stream-internal.h"
#include <stdlib.h>
#include <string.h>

#if __BYTE_ORDER__ != __ORDER_LITTLE_ENDIAN__
#error "This decoder requires little-endian Blood words"
#endif

enum { INDEX = 129, EVENT_WORDS = 54, MAX_BYTES = 32 * 1024 * 1024, MAX_PIXELS = 1720 * 720 };
enum { PITCH = 1720 };
// LFB2 boxes follow the program words, so other scenes keep their size.
enum { WIDE_WORDS = 64*4 };
typedef struct { uint16_t left, top, right, bottom; } bounds;
typedef struct { uint32_t left, top, right, bottom; } box;
struct pp_scene {
    pp_panorama *world;
    uint64_t *indexed;
    uint32_t indexed_hz, large;
    uint64_t span_limit;
    size_t words, capacity;
    uint64_t index[INDEX];
    bounds extents[64];
    pp_work work;
    uint32_t data[];
};
struct pp_renderer {
    const pp_scene *scene;
    uint64_t index[INDEX];
    uint32_t *strip;
    size_t strip_capacity;
    uint32_t *ground;
    uint32_t max_view, max_grid, max_strips;
    uint64_t *indexed;
    uint64_t hidden;
    bounds edits;
    int retained;
    uint32_t frame[];
};

uint32_t pp_abi_version(void) { return PP_ABI_VERSION; }

void *pp_internal_alloc(pp_open_heap *heap,size_t bytes) {
    if(heap && bytes>heap->usage.limit-heap->usage.resident){
        heap->limited=1;
        return NULL;
    }
    void *p=calloc(1,bytes);
    if(p && heap){
        heap->usage.resident+=bytes;
        if(heap->usage.peak<heap->usage.resident)heap->usage.peak=heap->usage.resident;
    }
    return p;
}

// Keep the large QFP index out of small layered scenes. The immutable
// template is copied once per view because the compositor tracks damage.
static pp_result finish_indexed(pp_open_heap *heap, pp_scene *s, const pp_work *budget, pp_scene **out) {
    size_t words = s->words;
    s->indexed = pp_internal_alloc(heap, q_layout()*sizeof(uint64_t));
    if (!s->indexed) {
        free(s);
        return PP_NOMEM;
    }
    uint64_t cost[4] = {0};
    s->indexed_hz = q_index(s->data, words, s->indexed, q_layout(), cost, 4);
    if (!s->indexed_hz) {
        pp_close(s);
        return PP_INVALID;
    }
    s->span_limit=budget?budget->max_spans:64000000;
    s->work = (pp_work){cost[0], cost[1], cost[2], cost[3]};
    if (cost[1] > 66000000 ||
        (budget && (cost[0] > budget->max_spans || cost[1] > budget->max_source_writes ||
                    s->work.max_wake_edges > budget->max_wake_edges ||
                    s->work.max_wake_spans > budget->max_wake_spans))) {
        pp_close(s);
        return PP_LIMIT;
    }
    *out = s;
    return PP_OK;
}

// QFP2 block payloads may begin at odd byte offsets. Keep palette prefixes
// across chunks and pass the delta carry only within the same block.
static pp_result stream_blocks(pp_read_exact read, void *ctx, pp_scene **scene, size_t capacity,
                               size_t limit, uint8_t *buf, size_t *exact) {
    uint32_t count;
    pp_result rc = read(ctx, &count, 4);
    if (rc)
        return rc;
    if (!count || count > 2048)
        return PP_INVALID;
    size_t used = 0;
    for (unsigned i = 0; i < count; ++i) {
        uint32_t header[2];
        if ((rc = read(ctx, header, 8)))
            return rc;
        uint32_t kind = header[0], n = header[1];
        if (kind > 6 || !n || n > MAX_BYTES / 4 - used ||
            ((kind == 3 || kind == 4) && (n % kind || n / kind > 2048)))
            return PP_INVALID;
        if (used + n > limit)
            return PP_LIMIT;
        if (scene && used + n > capacity) {
            if (exact) return PP_INVALID;
            capacity += capacity / 2;
            if (capacity > limit)
                capacity = limit;
            if (capacity < used + n)
                capacity = used + n;
            pp_scene *grown = realloc(*scene, sizeof **scene + 4 * capacity);
            if (!grown)
                return PP_NOMEM;
            *scene = grown;
        }
        size_t prefix = kind == 1 ? 1024 : 0;
        size_t stride = kind == 1 ? 1 : kind == 2 ? 2 : 4;
        if (prefix && (rc = read(ctx, buf, prefix)))
            return rc;
        for (size_t j = 0; j < n;) {
            size_t step = kind == 6 ? n : (65536 - prefix) / stride;
            if (step > n - j)
                step = n - j;
            size_t bytes = kind == 6 ? 8 : step * stride;
            if ((rc = read(ctx, buf + prefix, bytes)))
                return rc;
            if (scene && !q_chunk(buf, prefix + bytes, (*scene)->data, capacity, used + j, kind, step,
                         kind == 5 && j))
                return PP_INVALID;
            j += step;
        }
        used += n;
    }
    if (used < MAX_PIXELS + 6)
        return PP_INVALID;
    if (exact) {
        if (!scene) *exact = used;
        return !scene || used == capacity ? PP_OK : PP_INVALID;
    }
    (*scene)->words = used;
    if (capacity > used) {
        pp_scene *trim = realloc(*scene, sizeof **scene + 4 * used);
        if (trim) {
            *scene = trim;
            capacity = used;
        }
    }
    (*scene)->capacity=capacity;
    return PP_OK;
}

pp_result pp_internal_indexed(pp_read_exact read, void *ctx, int packed, size_t decoded,
                              size_t hint, const pp_limits *limits, const pp_work *budget,
                              pp_scene **out) {
    size_t limit = MAX_BYTES / 4;
    if (limits && limits->max_bytes / 4 < limit)
        limit = limits->max_bytes / 4;
    if (limit < MAX_PIXELS + 6 || (limits && limits->max_pixels < MAX_PIXELS))
        return PP_LIMIT;
    if (!packed && decoded > MAX_BYTES)
        return PP_LIMIT;
    if (!packed && (decoded % 4 || decoded / 4 < MAX_PIXELS + 6))
        return PP_INVALID;
    size_t capacity = packed ? hint : decoded / 4;
    if (capacity < MAX_PIXELS + 6 || capacity > limit)
        capacity = MAX_PIXELS + 6;
    pp_scene *s = calloc(1, sizeof *s + capacity * 4);
    if (!s)
        return PP_NOMEM;
    pp_result rc;
    if (packed) {
        uint8_t *buf = malloc(65536);
        rc = buf ? stream_blocks(read, ctx, &s, capacity, limit, buf, NULL) : PP_NOMEM;
        free(buf);
    } else {
        s->words = s->capacity = capacity;
        memcpy(s->data, "QFP1", 4);
        rc = read(ctx, s->data + 1, decoded - 4);
    }
    if (!rc)
        rc = read(ctx, NULL, 0);
    if (rc) {
        free(s);
        return rc;
    }
    return finish_indexed(NULL, s, budget, out);
}

static pp_result open_indexed(pp_open_heap *heap,const uint8_t *bytes, size_t n, const pp_limits *limits,
                              const pp_work *budget, pp_scene **out) {
    int packed=bytes[3]=='2';
    if(n>(packed?35*1024*1024:MAX_BYTES) ||
       (limits && (n>limits->max_bytes || MAX_PIXELS>limits->max_pixels)))return PP_LIMIT;
    if(!packed && n%4)return PP_INVALID;
    uint32_t dummy=0;
    size_t words=packed?q_unpack(bytes,n,&dummy,0):n/4;
    if(words<6+MAX_PIXELS || words>MAX_BYTES/4)return PP_INVALID;
    if(limits && words*4>limits->max_bytes)return PP_LIMIT;
    pp_scene *s=pp_internal_alloc(heap,sizeof *s+words*4);
    if(!s)return PP_NOMEM;
    s->words=s->capacity=words;
    if(!packed)memcpy(s->data,bytes,n);
    else if(q_unpack(bytes,n,s->data,words)!=words){free(s);return PP_INVALID;}
    return finish_indexed(heap,s,budget,out);
}

static int large_magic(const uint8_t *magic) {
    return !memcmp(magic,"LFB2",4) || !memcmp(magic,"LFD2",4);
}

static box *wide_boxes(const pp_scene *s) {
    return (box *)(s->data+s->words);
}

// The scene was allocated with WIDE_WORDS of spare capacity when large.
static pp_result finish_layers(pp_scene *s,const pp_limits *limits,const pp_work *budget,pp_scene **out) {
    s->large=large_magic((const uint8_t *)s->data);
    if (!(s->large ? large_index(s->data, s->words, s->index, INDEX)
                   : program_index(s->data, s->words, s->index, INDEX))) {
        free(s);
        return PP_INVALID;
    }
    uint64_t pixels = (uint64_t)s->data[1] * s->data[2];
    if ((!s->large && pixels > MAX_PIXELS) || (limits && pixels > limits->max_pixels)) {
        free(s);
        return PP_LIMIT;
    }
    // The Blood index has validated each slice. Count even unreachable
    // poses because a caller may supply any phase independently.
    pp_work cost={0,pixels,2*s->data[6],0};
    for (uint32_t i=0; i<s->data[5]; ++i) {
        const uint32_t *l=s->data+s->index[i];
        uint32_t summary[7];
        if (!(s->large ? large_bounds(s->data,s->words,(uint32_t)s->index[i],summary,7)
                       : program_bounds(s->data,s->words,(uint32_t)s->index[i],summary,5))) {
            free(s);
            return PP_INVALID;
        }
        if (l[2]>1) {
            cost.max_wake_edges+=l[2];
            // Each pair of words is one run inspected on both sides.
            cost.max_wake_spans+=summary[2];
        }
        cost.max_spans+=summary[0];
        cost.max_source_writes+=summary[1];
        if(s->large)
            wide_boxes(s)[i]=(box){summary[3],summary[4],summary[5],summary[6]};
        else
            s->extents[i]=(bounds){summary[3]&65535,summary[3]>>16,
                                  summary[4]&65535,summary[4]>>16};
    }
    if(budget && (cost.max_spans>budget->max_spans ||
        cost.max_source_writes>budget->max_source_writes ||
        cost.max_wake_edges>budget->max_wake_edges ||
        cost.max_wake_spans>budget->max_wake_spans)){
        free(s);
        return PP_LIMIT;
    }
    s->work=cost;
    *out = s;
    return PP_OK;
}

static pp_result open_world(pp_open_heap *heap,const uint8_t *data,size_t n,
    pp_read_exact read,void *ctx,const pp_limits *limits,const pp_work *budget,pp_scene **out) {
    if(budget)return PP_UNSUPPORTED;
    // A small cut can be cheaper to expand once and close the inflater
    // before allocating geometry. Keep this branch below the window plus
    // zlib state on the supported Linux hosts.
    uint8_t *small=NULL;
    if(read && n<=54*1024){
        small=pp_internal_alloc(heap,n);
        if(!small)return PP_NOMEM;
        memcpy(small,data,4);
        pp_result rc=read(ctx,small+4,n-4);
        if(!rc)rc=read(ctx,NULL,0);
        if(rc){free(small);return rc;}
        data=small;
        read=NULL;
    }
    pp_scene *scene=pp_internal_alloc(heap,sizeof *scene);
    pp_result rc=scene?pp_internal_pan_open(heap,data,n,read,ctx,limits,&scene->world):PP_NOMEM;
    free(small);
    if(rc){free(scene);return rc;}
    *out=scene;
    return PP_OK;
}

// With a reader, data contains just the magic. A NULL destination with
// length four rewinds to the first block count. NULL,0 closes the inflater.
pp_result pp_internal_load(pp_open_heap *heap,const uint8_t *data,size_t n,
                           pp_read_exact read,void *ctx,const pp_limits *limits,
                           const pp_work *budget,pp_scene **out) {
    if(!memcmp(data,"PN01",4)||!memcmp(data,"PV01",4))
        return open_world(heap,data,n,read,ctx,limits,budget,out);
    int packed=!memcmp(data,"QFP2",4);
    int indexed=packed || !memcmp(data,"QFP1",4);
    if(!indexed && memcmp(data,"LFB1",4) && memcmp(data,"LFD1",4) && !large_magic(data))
        return PP_UNSUPPORTED;
    size_t extra=!indexed && large_magic(data)?WIDE_WORDS:0;
    if(indexed && !read)return open_indexed(heap,data,n,limits,budget,out);
    size_t limit=MAX_BYTES/4;
    if(limits && limits->max_bytes/4<limit)limit=limits->max_bytes/4;
    if(indexed && limits && limits->max_pixels<MAX_PIXELS)return PP_LIMIT;
    size_t words=n/4;
    uint8_t *buf=NULL;
    pp_result rc=PP_OK;
    if(packed){
        buf=pp_internal_alloc(heap,65536);
        if(!buf)return PP_NOMEM;
        rc=stream_blocks(read,ctx,NULL,0,limit,buf,&words);
        if(!rc)rc=read(ctx,NULL,4);
    }else if(words>limit)return PP_LIMIT;
    else if(n%4 || words<(indexed?MAX_PIXELS+6:8))return PP_INVALID;
    pp_scene *s=NULL;
    if(!rc){
        s=pp_internal_alloc(heap,sizeof *s+4*(words+extra));
        if(!s)rc=PP_NOMEM;
    }
    if(!rc){
        s->words=words;
        s->capacity=words+extra;
        if(packed)rc=stream_blocks(read,ctx,&s,words,limit,buf,&words);
        else if(read){
            memcpy(s->data,data,4);
            rc=read(ctx,s->data+1,n-4);
        }else memcpy(s->data,data,n);
    }
    if(buf){
        free(buf);
        heap->usage.resident-=65536;
    }
    if(!rc && read)rc=read(ctx,NULL,0);
    if(rc){free(s);return rc;}
    return indexed?finish_indexed(heap,s,budget,out):finish_layers(s,limits,budget,out);
}

pp_result pp_open(const uint8_t *bytes, size_t n, const pp_limits *limits, pp_scene **out) {
    return pp_open_bounded(bytes,n,limits,NULL,out);
}

pp_result pp_open_bounded(const uint8_t *bytes,size_t n,const pp_limits *limits,
                          const pp_work *budget,pp_scene **out) {
    if (!out) return PP_INVALID;
    *out = NULL;
    if (!bytes || n < 4) return PP_INVALID;
    if (!memcmp(bytes,"QFP1",4)||!memcmp(bytes,"QFP2",4))
        return open_indexed(NULL,bytes,n,limits,budget,out);
    if (!memcmp(bytes,"PN01",4)||!memcmp(bytes,"PV01",4))
        return open_world(NULL,bytes,n,NULL,NULL,limits,budget,out);
    if (n < 32 || n % 4) return PP_INVALID;
    if (n > MAX_BYTES || (limits && n > limits->max_bytes)) return PP_LIMIT;
    if (memcmp(bytes, "LFB1", 4) && memcmp(bytes, "LFD1", 4) && !large_magic(bytes))
        return PP_UNSUPPORTED;
    size_t extra = large_magic(bytes) ? WIDE_WORDS : 0;
    pp_scene *s = malloc(sizeof *s + n + 4*extra);
    if (!s) return PP_NOMEM;
    s->world=NULL;
    s->indexed=NULL;
    s->words = n / 4;
    s->capacity = n / 4 + extra;
    memcpy(s->data, bytes, n);
    return finish_layers(s,limits,budget,out);
}

pp_result pp_describe_work(const pp_scene *s,pp_work *out){
    if(!s||!out)return PP_INVALID;
    if(s->world)return PP_UNSUPPORTED;
    *out=s->work;
    return PP_OK;
}

const pp_panorama *pp_scene_panorama(const pp_scene *s) {
    return s?s->world:NULL;
}

pp_result pp_describe(const pp_scene *s, pp_scene_info *out) {
    if (!s || !out) return PP_INVALID;
    const uint32_t *d = s->data;
    if(s->indexed){
        *out=(pp_scene_info){PITCH,720,s->indexed_hz,0,d[4],0};
        return PP_OK;
    }
    if(s->world)return pp_panorama_describe(s->world,out);
    *out = (pp_scene_info){d[1],d[2],d[3],d[4],d[5],d[6]};
    return PP_OK;
}

static const uint32_t *event(const pp_scene *s, uint32_t index) {
    return s->data + 8 + s->data[4]*3 + EVENT_WORDS*index;
}

pp_result pp_event_name(const pp_scene *s, uint32_t index, char name[49]) {
    if (!s || s->world || s->indexed || !name || index >= s->data[6]) return PP_INVALID;
    const uint32_t *e = event(s,index);
    for (uint32_t i=0; i<e[5]; ++i) name[i] = (char)e[6+i];
    name[e[5]] = 0;
    return PP_OK;
}

pp_result pp_create_renderer(const pp_scene *s, pp_renderer **out) {
    if (!out) return PP_INVALID;
    *out = NULL;
    if (!s) return PP_INVALID;
    // LFB2 views size their frame on first use, from the output.
    pp_renderer *r = malloc(sizeof *r + (s->world||s->large?0:s->indexed?8*MAX_PIXELS:s->data[1]*s->data[2]*4));
    if (!r) return PP_NOMEM;
    r->scene = s;
    r->strip = NULL;
    r->strip_capacity = 0;
    r->max_view=0;
    r->indexed=NULL;
    if(s->indexed){
        r->indexed=malloc(q_layout()*sizeof(uint64_t));
        if(!r->indexed){free(r);return PP_NOMEM;}
        memcpy(r->indexed,s->indexed,q_layout()*sizeof(uint64_t));
    }
    r->ground = NULL;
    r->hidden=0;
    r->edits=(bounds){0};
    r->retained = 0;
    memcpy(r->index,s->index,sizeof r->index);
    *out = r;
    return PP_OK;
}

pp_result pp_create_layer_view(const pp_scene *s, uint32_t max_pixels, pp_renderer **out) {
    if (!out) return PP_INVALID;
    *out=NULL;
    if (!s || !max_pixels) return PP_INVALID;
    if (s->indexed || s->world) return PP_UNSUPPORTED;
    if (max_pixels>3440*1440) return PP_LIMIT;
    size_t area=s->data[1]*s->data[2];
    pp_renderer *r=calloc(1,sizeof *r+4*(max_pixels<area?max_pixels:area));
    if (!r) return PP_NOMEM;
    r->scene=s;
    r->max_view=max_pixels;
    memcpy(r->index,s->index,sizeof r->index);
    *out=r;
    return PP_OK;
}

pp_result pp_create_indexed_view(const pp_scene *s, uint32_t max_pixels, pp_renderer **out) {
    return pp_create_indexed_grid(s,max_pixels,max_pixels,out);
}

pp_result pp_create_indexed_grid(const pp_scene *s, uint32_t max_pixels,
                                 uint32_t grid, pp_renderer **out) {
    return pp_create_indexed_strips(s,max_pixels,grid,1,out);
}

pp_result pp_create_indexed_strips(const pp_scene *s,uint32_t max_pixels,uint32_t grid,
                                   uint32_t strips,pp_renderer **out) {
    if (!out) return PP_INVALID;
    *out=NULL;
    if (!s || !max_pixels || !grid || !strips) return PP_INVALID;
    if (!s->indexed) return PP_UNSUPPORTED;
    if (strips>64 || s->work.max_spans>s->span_limit/strips) return PP_LIMIT;
    if (grid>131072 || max_pixels>3440*1440) return PP_LIMIT;
    if (grid>max_pixels) grid=max_pixels;
    // The existing per-renderer layer index supplies 128 u64 scratch words.
    // Zero cache tags mean no source position has been sampled yet.
    pp_renderer *r=calloc(1,sizeof *r+12*grid);
    if (!r) return PP_NOMEM;
    r->scene=s;
    r->max_view=max_pixels;
    r->max_grid=grid;
    r->max_strips=strips;
    *out=r;
    return PP_OK;
}

pp_result pp_set_ground(pp_renderer *r, const pp_target *src) {
    if (!r) return PP_INVALID;
    // A ground is as large as its canvas.
    if(r->scene->world||r->scene->indexed||r->scene->large)return PP_UNSUPPORTED;
    pp_result result=pp_copy_ground(&r->ground,r->scene->data[1],r->scene->data[2],src);
    if(result==PP_OK)r->retained=0;
    return result;
}

pp_result pp_update_ground(pp_renderer *r,pp_rect64 v,const pp_target *src) {
    if(r && r->scene->large)return PP_UNSUPPORTED;
    if(!r || !r->ground || !src)return PP_INVALID;
    size_t w=r->scene->data[1],h=r->scene->data[2];
    if(!v.width || !v.height || v.width>w || v.height>h ||
       v.x>w-v.width || v.y>h-v.height || !pp_opaque_rows(src,v.width,v.height))
        return PP_INVALID;
    for(size_t y=0;y<v.height;y++)
        memcpy(r->ground+(v.y+y)*w+v.x,src->rgba+y*src->stride,v.width*4);
    if(r->retained){
        bounds *b=&r->edits;
        if(!b->right || v.x<b->left)b->left=v.x;
        if(!b->bottom || v.y<b->top)b->top=v.y;
        if(v.x+v.width>b->right)b->right=v.x+v.width;
        if(v.y+v.height>b->bottom)b->bottom=v.y+v.height;
    }
    return PP_OK;
}

static int valid_mask(const pp_renderer *r,uint64_t hidden) {
    if(r->scene->world||r->scene->indexed)return !hidden;
    uint32_t clocks=r->scene->data[4];
    // LFB2 has no editable ground, and hides over the flat background.
    return !hidden || ((r->ground || r->scene->large) && (clocks==64 || !(hidden>>clocks)));
}

static int valid(const pp_scene *s, const pp_request *q) {
    if (!s || s->world || s->indexed || !q) return 0;
    if(!pp_view_fits(q,s->data[1],s->data[2])) return 0;
    if (q->phase_count && (!q->phases || q->phase_count>s->data[4])) return 0;
    for (uint32_t i=0; i<q->phase_count; ++i)
        if (q->phases[i].numerator && q->phases[i].numerator>=q->phases[i].denominator) return 0;
    return 1;
}

pp_result pp_indexed_work(const pp_scene *s,const pp_request *q,uint32_t cells,
                          uint32_t strips,pp_work *work,uint32_t *passes) {
    if (!s || !q || !work || !passes || !cells || !strips) return PP_INVALID;
    if (!s->indexed) return PP_UNSUPPORTED;
    if (!pp_view_fits(q,PITCH,720) || q->phase_count) return PP_INVALID;
    if (strips>64 || s->work.max_spans>s->span_limit/strips) return PP_LIMIT;
    uint32_t n=life_indexed_passes(q->output_width,q->output_height,
                                   q->world.width,q->world.height,cells);
    if (!n || n>strips) return PP_LIMIT;
    *work=s->work;
    work->max_spans*=strips;
    *passes=n;
    return PP_OK;
}

pp_result pp_fit_indexed_grid(const pp_scene *s,const pp_request *q,uint64_t bytes,
                              uint32_t cells,pp_request *out) {
    return pp_fit_indexed_strips(s,q,bytes,cells,1,out);
}

pp_result pp_fit_indexed_strips(const pp_scene *s,const pp_request *q,uint64_t bytes,
                                uint32_t cells,uint32_t strips,pp_request *out) {
    if (!s || !q || !out || !cells || !strips) return PP_INVALID;
    if (!s->indexed) return PP_UNSUPPORTED;
    if (!pp_view_fits(q,PITCH,720) || q->phase_count) return PP_INVALID;
    if (cells>131072 || strips>64 || s->work.max_spans>s->span_limit/strips) return PP_LIMIT;
    uint32_t grid=life_fit_indexed(q->output_width,q->output_height,
                                   q->world.width,q->world.height,bytes,cells,strips);
    if (!grid) return PP_LIMIT;
    *out=*q;
    out->output_width=grid>>16;
    out->output_height=grid&65535;
    return PP_OK;
}

pp_result pp_fit_playback(const pp_scene *s, const pp_request *q, uint64_t max_output_bytes,
                          const pp_panorama_work *limit, pp_request *out) {
    pp_scene_info info;
    if (!q || !out || pp_describe(s,&info) || !pp_view_fits(q,info.width,info.height) ||
        q->phase_count>info.clocks || (q->phase_count && !q->phases)) return PP_INVALID;
    for (uint32_t i=0; i<q->phase_count; ++i)
        if (q->phases[i].numerator && q->phases[i].numerator>=q->phases[i].denominator)
            return PP_INVALID;
    if (limit && !s->world) return PP_UNSUPPORTED;
    pp_request candidate=*q;
    uint32_t previous=0;
    for (uint32_t i=0; i<24; ++i) {
        uint32_t grid=life_fit_grid(q->output_width,q->output_height,i);
        if (!grid) return PP_INTERNAL;
        if (grid==previous) continue;
        previous=grid;
        candidate.output_width=grid>>16;
        candidate.output_height=grid&65535;
        if (4*candidate.output_width*candidate.output_height>max_output_bytes) continue;
        if (s->world) {
            pp_panorama_work work;
            pp_result rc=pp_panorama_playback(s->world,&candidate,&work);
            if (rc==PP_LIMIT) continue;
            if (rc!=PP_OK) return rc;
            if (limit && (work.writes>limit->writes || work.edges>limit->edges)) continue;
        }
        *out=candidate;
        return PP_OK;
    }
    return PP_LIMIT;
}

static int held_at(const pp_request *q,uint32_t i) {
    return i<q->phase_count && q->phases[i].denominator;
}

// Resolve omitted clocks through the Blood schedule at the requested sample.
static size_t resolve_pairs(const uint32_t *d,const pp_request *q,uint32_t pairs[128]) {
    if (!q->phase_count) return 0;
    for (uint32_t i=0;i<d[4];i++) {
        const uint32_t *c=d+8+3*i;
        pp_phase p=held_at(q,i)?q->phases[i]:(pp_phase){phase(q->sample,c[0],c[1],c[2]),c[0]};
        pairs[2*i]=p.numerator;
        pairs[2*i+1]=p.denominator;
    }
    return 2*d[4];
}

pp_result pp_render(pp_renderer *r, const pp_request *q, const pp_target *target, uint64_t *bits) {
    return pp_render_filtered(r,q,target,bits,0);
}

static pp_result patch_output(pp_renderer *r,const pp_request *q,const pp_target *target,
                              uint64_t *bits,uint64_t hidden,uint32_t *prior,size_t length,
                              uint32_t *cells,size_t count_cells,int reset,int same,pp_indexed_state *state);

pp_result pp_patch_view(pp_renderer *r,const pp_request *q,uint32_t *prior,size_t length,
                        uint32_t *cells,size_t count,int reset,uint64_t *bits,uint64_t hidden) {
    if(!r || !q || !prior || !cells || (reset!=0 && reset!=1))return PP_INVALID;
    if(r->scene->world){
        if(hidden)return PP_UNSUPPORTED;
        pp_result rc=pp_internal_pan_patch(r->scene->world,q,&r->strip,&r->strip_capacity,
                                           prior,length,cells,count,reset,NULL);
        if(rc==PP_OK && bits)*bits=0;
        return rc;
    }
    return patch_output(r,q,NULL,bits,hidden,prior,length,cells,count,reset,0,NULL);
}

pp_result pp_patch_sequence(pp_renderer *r,const pp_request *q,uint32_t *prior,size_t length,
                            uint32_t *cells,size_t count,pp_patch_layout *layout,
                            uint64_t *bits,uint64_t hidden) {
    if(!r || !q || !prior || !cells || !layout)return PP_INVALID;
    uint32_t w=q->output_width,h=q->output_height;
    pp_patch_layout next={w,h,q->world.width<w?q->world.width:w,q->world.height<h?q->world.height:h};
    int reset=layout->width!=w || layout->height!=h;
    int same=!reset && layout->cols==next.cols && layout->rows==next.rows;
    pp_result result=r->scene->world ? pp_patch_view(r,q,prior,length,cells,count,reset,bits,hidden)
        : patch_output(r,q,NULL,bits,hidden,prior,length,cells,count,reset,same,NULL);
    if(result==PP_OK)*layout=next;
    return result;
}

pp_result pp_update_panorama(pp_renderer *r,const pp_request *q,uint32_t *prior,size_t length,
                             uint32_t *cells,size_t count,pp_panorama_state *state) {
    if(!r || !q || !prior || !cells || !state)return PP_INVALID;
    if(!r->scene->world)return PP_UNSUPPORTED;
    int reset=state->width!=q->output_width || state->height!=q->output_height;
    return pp_internal_pan_patch(r->scene->world,q,&r->strip,&r->strip_capacity,
                                 prior,length,cells,count,reset,state);
}

pp_result pp_update_indexed(pp_renderer *r,const pp_request *q,uint32_t *prior,size_t length,
                            uint32_t *cells,size_t count,pp_indexed_state *state) {
    if(!r || !q || !prior || !cells || !state)return PP_INVALID;
    if(!r->scene->indexed)return PP_UNSUPPORTED;
    return patch_output(r,q,NULL,NULL,0,prior,length,cells,count,0,0,state);
}

static int over_capacity(const pp_renderer *r,const pp_request *q) {
    if (!r->max_view) return 0;
    uint64_t w=q->output_width,h=q->output_height;
    if (w*h>r->max_view) return 1;
    if (!r->scene->indexed) return 0;
    uint32_t n=life_indexed_passes(w,h,q->world.width,q->world.height,r->max_grid);
    return !n || n>r->max_strips;
}

pp_result pp_render_filtered(pp_renderer *r, const pp_request *q, const pp_target *target, uint64_t *bits, uint64_t hidden) {
    if(r && r->scene->world){
        if(hidden)return PP_UNSUPPORTED;
        if(!q)return PP_INVALID;
        pp_result result=pp_panorama_render(r->scene->world,q,NULL,target);
        if(result==PP_OK && bits)*bits=0;
        return result;
    }
    if(!target || !target->rgba)return PP_INVALID;
    return patch_output(r,q,target,bits,hidden,NULL,0,NULL,0,0,0,NULL);
}

static pp_result patch_output(pp_renderer *r,const pp_request *q,const pp_target *target,
                              uint64_t *bits,uint64_t hidden,uint32_t *prior,size_t length,
                              uint32_t *cells,size_t count_cells,int reset,int same,pp_indexed_state *state) {
    if(r && r->scene->indexed){
        if(!q||!pp_view_fits(q,PITCH,720))return PP_INVALID;
        if(hidden||q->phase_count)return PP_UNSUPPORTED;
        uint32_t w=q->output_width,h=q->output_height;
        if(prior){
            if(length!=w*h || count_cells!=((w+7)/8)*((h+7)/8))return PP_INVALID;
        }else if(!target||!target->rgba)return PP_INVALID;
        else if(!pp_target_fits(target,w,h))return PP_LIMIT;
        const pp_scene *s=r->scene;
        pp_request local=*q;
        pp_rect64 v=q->world;
        uint32_t cols=v.width<q->output_width?v.width:q->output_width;
        uint32_t rows=v.height<q->output_height?v.height:q->output_height;
        size_t pitch=PITCH;
        if(over_capacity(r,q))return PP_LIMIT;
        if(r->max_view && cols*rows>r->max_grid){
            // Global row centres can repeat across output rows. Select the
            // strip in sampled coordinates, never by rounding a subcamera.
            uint32_t step=r->max_grid/cols, row=0;
            uint16_t column[3440];
            for(uint32_t x=0;x<w;x++)column[x]=(2*x+1)*cols/(2*w);
            if(prior && !state)memset(cells,0,count_cells*sizeof(*cells));
            for(uint32_t first=0;first<rows;first+=step){
                uint32_t n=rows-first<step?rows-first:step;
                if(!q_strip(s->data,s->words,s->indexed,q_layout(),r->index,INDEX,
                    r->frame+r->max_grid,2*r->max_grid,r->frame,r->max_grid,
                    q->sample,v.x,v.y,v.width,v.height,cols,rows,first,n))return PP_INTERNAL;
                for(;row<h;row++){
                    uint32_t line=(2*row+1)*rows/(2*h)-first;
                    if(line>=n)break;
                    const uint32_t *src=r->frame+line*cols;
                    for(uint32_t x=0;x<w;x++){
                        uint32_t ink=src[column[x]];
                        if(prior){
                            size_t pos=row*w+x;
                            if(!state && (reset || prior[pos]!=ink))cells[(row/8)*((w+7)/8)+x/8]=1;
                            prior[pos]=ink;
                        }else memcpy(target->rgba+row*target->stride+4*x,&ink,4);
                    }
                }
            }
            if(state){
                state->full=1;
                state->layout=(pp_patch_layout){w,h,cols,rows};
                state->camera=v;
            }
            if(bits)*bits=0;
            return PP_OK;
        }
        if(prior || cols*rows<=131072){
            if(r->max_view){
                if(!q_compact(s->data,s->words,s->indexed,q_layout(),r->index,INDEX,
                              r->frame+r->max_grid,2*r->max_grid,r->frame,r->max_grid,
                              q->sample,v.x,v.y,v.width,v.height,cols,rows))return PP_INTERNAL;
            }else if(!q_view(s->data,s->words,r->indexed,q_layout(),r->frame+MAX_PIXELS,MAX_PIXELS,
                       r->frame,MAX_PIXELS,q->sample,v.x,v.y,v.width,v.height,cols,rows))
                return PP_INTERNAL;
            local.world=(pp_rect64){0,0,cols,rows};
            pitch=cols;
        }else if(!q_draw(s->data,s->words,r->indexed,q_layout(),r->frame+MAX_PIXELS,MAX_PIXELS,
                        r->frame,MAX_PIXELS,q->sample))return PP_INTERNAL;
        if(state){
            pp_patch_layout old=state->layout;
            pp_rect64 camera=state->camera;
            int moving=v.x!=camera.x || v.y!=camera.y || v.width!=camera.width || v.height!=camera.height;
            int dense=q_dense(r->frame,cols*rows,cols,rows,state->probes,256,moving);
            same=old.width==w && old.height==h && old.cols==cols && old.rows==rows;
            if(!same || dense){
                pp_target dst={(uint8_t*)prior,length*4,w*4};
                pp_transfer(r->frame,pitch,&local,&dst);
                state->full=1;
                state->layout=(pp_patch_layout){w,h,cols,rows};
                state->camera=v;
                return PP_OK;
            }
        }
        if(prior){
            int ok=same?program_repeat(r->frame,cols*rows,cols,rows,prior,length,w,h,cells,count_cells):
                        program_delta(r->frame,cols*rows,cols,rows,prior,length,w,h,cells,count_cells,reset);
            if(!ok)return PP_INTERNAL;
        }else pp_transfer(r->frame,pitch,&local,target);
        if(state){
            state->full=0;
            state->camera=v;
        }
        if(bits)*bits=0;
        return PP_OK;
    }
    if (!r || !valid(r->scene,q) || !valid_mask(r,hidden)) return PP_INVALID;
    const pp_scene *s = r->scene;
    const uint32_t *d = s->data;
    size_t n = d[1]*d[2], w = q->output_width, h = q->output_height;
    if(r->max_view && w*h>r->max_view)return PP_LIMIT;
    if(prior){
        if(length!=w*h || count_cells!=((w+7)/8)*((h+7)/8))return PP_INVALID;
    }else if(!pp_target_fits(target,w,h))return PP_LIMIT;
    r->retained=0;
    uint32_t pairs[128];
    size_t count=resolve_pairs(d,q,pairs);
    pp_request local=*q;
    pp_rect64 v=q->world;
    size_t cols=v.width<w?v.width:w, rows=v.height<h?v.height:h;
    size_t pitch=d[1];
    const uint32_t *frame=r->frame;
    if(s->large){
        uint32_t *scratch=r->frame;
        if(!r->max_view){
            if(cols*rows>r->strip_capacity){
                uint32_t *grown=malloc(4*cols*rows);
                if(!grown)return PP_NOMEM;
                free(r->strip);
                r->strip=grown;
                r->strip_capacity=cols*rows;
            }
            scratch=r->strip;
        }
        if(!large_view(d,s->words,r->index,INDEX,scratch,cols*rows,q->sample,pairs,count,
                       v.x,v.y,v.width,v.height,cols,rows,hidden))return PP_INTERNAL;
        frame=scratch;
        local.world=(pp_rect64){0,0,cols,rows};
        pitch=cols;
    }else if(cols*rows<n){
        if(!program_view(d,s->words,r->index,INDEX,r->frame,cols*rows,q->sample,
                         pairs,count,v.x,v.y,v.width,v.height,cols,rows,
                         r->ground?r->ground:d,r->ground?n:0,hidden))return PP_INTERNAL;
        local.world=(pp_rect64){0,0,cols,rows};
        pitch=cols;
    }else if(r->ground){
        if(!program_filtered(d,s->words,r->index,INDEX,r->frame,n,r->ground,n,
                             q->sample,pairs,count,hidden))return PP_INTERNAL;
    }else if(!(count?program_draw_phases(d,s->words,r->index,INDEX,r->frame,n,pairs,count):
                    program_draw(d,s->words,r->index,INDEX,r->frame,n,q->sample)))return PP_INTERNAL;
    uint64_t events;
    if (count) {
        if(!program_events_phases(d,s->words,pairs,count,&events,1))return PP_INTERNAL;
    } else {
        events = program_events(d,s->words,q->sample);
        if (blood_last_trap_code()) return PP_INTERNAL;
    }
    if(prior){
        int ok=same?program_repeat(frame,cols*rows,cols,rows,prior,length,w,h,cells,count_cells):
                    program_delta(frame,cols*rows,cols,rows,prior,length,w,h,cells,count_cells,reset);
        if(!ok)return PP_INTERNAL;
    }else pp_transfer(frame,pitch,&local,target);
    if (bits) *bits = events;
    return PP_OK;
}

pp_result pp_expand_patch(const uint32_t *source,uint32_t cols,uint32_t rows,
                          const uint32_t *damage,size_t damage_count,
                          uint32_t *prior,size_t length,uint32_t width,uint32_t height,
                          uint32_t *cells,size_t count,int reset) {
    if(!source || !damage || !prior || !cells || (reset!=0 && reset!=1) ||
       !cols || !rows || cols>PITCH || rows>720 || width<cols || height<rows ||
       width>3440 || height>1440 || length!=width*height ||
       damage_count!=((cols+7)/8)*((rows+7)/8) || count!=((width+7)/8)*((height+7)/8))
        return PP_INVALID;
    if(!program_expand(source,cols*rows,cols,rows,prior,length,width,height,
                       cells,count,damage,damage_count,reset))return PP_INTERNAL;
    return PP_OK;
}

pp_result pp_patch(pp_renderer *r,const pp_request *q,uint32_t *cells,size_t count,
                   const uint32_t **surface,uint64_t *bits) {
    return pp_patch_filtered(r,q,cells,count,surface,bits,0);
}

pp_result pp_patch_filtered(pp_renderer *r,const pp_request *q,uint32_t *cells,size_t count,
                            const uint32_t **surface,uint64_t *bits,uint64_t hidden) {
    // A borrowed source surface is as large as its canvas.
    if(r && (r->scene->large || (r->max_view && !r->scene->indexed)))return PP_UNSUPPORTED;
    if(!r || !valid(r->scene,q) || !cells || !surface || !valid_mask(r,hidden))return PP_INVALID;
    const pp_scene *s=r->scene;
    const uint32_t *d=s->data;
    size_t w=d[1],h=d[2],area=w*h;
    if(q->world.x||q->world.y||q->world.width!=w||q->world.height!=h||
       q->output_width!=w||q->output_height!=h||count!=((w+7)/8)*((h+7)/8))return PP_INVALID;
    uint32_t pairs[128]={0};
    size_t pair_count=resolve_pairs(d,q,pairs);
    int reset=!r->retained;
    r->retained=0;
    bounds b=r->edits;
    uint64_t region=b.left | (uint64_t)b.top<<16 | (uint64_t)b.right<<32 | (uint64_t)b.bottom<<48;
    if(!program_patch_filtered(d,s->words,r->index,INDEX,r->frame,area,r->ground?r->ground:d,
                      r->ground?area:0,q->sample,pairs,pair_count,cells,count,reset,
                      reset?0:r->hidden,hidden,reset?0:region))
        return PP_INTERNAL;
    if(bits){
        if(!q->phase_count)*bits=program_events(d,s->words,q->sample);
        else if(!program_events_phases(d,s->words,pairs,pair_count,bits,1))return PP_INTERNAL;
    }
    r->hidden=hidden;
    r->edits=(bounds){0};
    r->retained=1;
    *surface=r->frame;
    return PP_OK;
}

void pp_destroy_renderer(pp_renderer *r) { if(r){free(r->strip);free(r->indexed);free(r->ground);} free(r); }
void pp_close(pp_scene *s) { if(s){free(s->indexed);pp_panorama_close(s->world);} free(s); }

// A boundary with fractional residue b/d first includes ceil(b * modulus / d).
// Walk towards each threshold in the shorter signed step direction. Rounding
// up is conservative even when one step crosses several thresholds at once.
static void edge(const uint32_t *clock, uint64_t time, uint64_t b, uint64_t den, uint64_t *best) {
    uint64_t mod=clock[0], step=clock[1];
    if (!step) return;
    uint64_t now=((time%mod)*step+clock[2])%mod;
    uint64_t threshold=(b*mod+den-1)/den;
    uint64_t distance;
    if (step <= mod/2) distance=(threshold+mod-1-now)%mod+1;
    else {
        distance=(now+mod-threshold)%mod+1;
        step=mod-step;
    }
    uint64_t dt=(distance+step-1)/step;
    if (dt<=UINT64_MAX-time && (!*best || dt<*best)) *best=dt;
}

static pp_result next_change(const pp_scene *s, const pp_request *q, uint64_t *delta,
                             int include_events, uint64_t hidden) {
    if(s && s->indexed){
        if(!q||!delta||!pp_view_fits(q,PITCH,720))return PP_INVALID;
        if(hidden||q->phase_count)return PP_UNSUPPORTED;
        pp_rect64 v=q->world;
        uint64_t scratch[94];
        *delta=q_wake(s->data,s->words,s->indexed,q_layout(),scratch,94,q->sample,v.x,v.y,v.width,v.height);
        return PP_OK;
    }
    if(s && s->world){
        return pp_panorama_next(s->world,q,delta);
    }
    if (!valid(s,q) || !delta) return PP_INVALID;
    *delta=0;
    const uint32_t *d=s->data;
    for (uint32_t i=0; i<d[5]; ++i) {
        const uint32_t *layer=d+s->index[i];
        box b;
        if(s->large)b=wide_boxes(s)[i];
        else b=(box){s->extents[i].left,s->extents[i].top,s->extents[i].right,s->extents[i].bottom};
        pp_rect64 v=q->world;
        if (layer[2]==1 || held_at(q,layer[1]) || (hidden & (UINT64_C(1)<<layer[1])) || !b.right || b.left>=v.x+v.width || b.top>=v.y+v.height ||
            b.right<=v.x || b.bottom<=v.y) continue;
        const uint32_t *clock=d+8+3*layer[1];
        uint64_t now=((q->sample%clock[0])*clock[1]+clock[2])%clock[0];
        uint64_t pose=now*layer[2]/clock[0];
        if (!clock[1]) continue;
        int forward=clock[1]<=clock[0]/2;
        uint32_t count=layer[2], boundary=(pose+forward)%count;
        // Walk from the active pose towards the first projected change.
        // Each run participates in at most two comparisons per query.
        for (uint32_t j=0;j<count;j++) {
            uint32_t prev=boundary?boundary-1:count-1;
            if ((s->large?large_difference:program_difference)(d,s->words,
                layer[3+prev],layer[4+prev],layer[3+boundary],layer[4+boundary],
                v.x,v.y,v.width,v.height,q->output_width,q->output_height)) {
                edge(clock,q->sample,boundary,count,delta);
                break;
            }
            boundary=forward?(boundary+1)%count:prev;
        }
    }
    if (!include_events) return PP_OK;
    for (uint32_t i=0; i<d[6]; ++i) {
        const uint32_t *e=event(s,i), *clock=d+8+3*e[0];
        if (held_at(q,e[0])) continue;
        edge(clock,q->sample,e[1],e[2],delta);
        edge(clock,q->sample,e[3],e[4],delta);
    }
    return PP_OK;
}

pp_result pp_next_filtered(const pp_renderer *r,const pp_request *q,uint64_t *delta,
                           uint64_t hidden,int include_events) {
    if (!r || !valid_mask(r,hidden) || (include_events!=0 && include_events!=1)) return PP_INVALID;
    if(q && over_capacity(r,q))return PP_LIMIT;
    return next_change(r->scene,q,delta,include_events,hidden);
}

pp_result pp_next_change(const pp_scene *s, const pp_request *q, uint64_t *delta) {
    return next_change(s,q,delta,1,0);
}

pp_result pp_next_visual_change(const pp_scene *s, const pp_request *q, uint64_t *delta) {
    return next_change(s,q,delta,0,0);
}

pp_result pp_ink(uint32_t *frame,size_t area,uint32_t width,uint32_t clear,
                 uint32_t ink,const uint32_t *runs,size_t words) {
    if(!frame || !runs || area>MAX_PIXELS || words>2*area)return PP_INVALID;
    return program_ink(frame,area,width,clear,ink,runs,words)?PP_OK:PP_INVALID;
}

// Unlike next_change(), an empty control layer can select an external
// picture. Its pose boundaries still participate in the deadline.
static void control_wake(pp_control_state *state, uint64_t time, const uint32_t *clock,
                         uint64_t now, uint64_t b, uint64_t den,
                         uint64_t layer, uint64_t event_bit) {
    // Match the plate host's forward sweep even for a large positive step.
    uint64_t mod=clock[0], step=clock[1];
    if (!step) return;
    uint64_t threshold=(b*mod+den-1)/den;
    uint64_t distance=threshold>now ? threshold-now : threshold+mod-now;
    uint64_t dt=(distance+step-1)/step;
    if (dt>UINT64_MAX-time) return;
    uint64_t next=time+dt;
    if (!state->next || next<state->next) {
        state->next=next;
        state->layers=state->edges=0;
    }
    if (next==state->next) {
        state->layers|=layer;
        state->edges|=event_bit;
    }
}

pp_result pp_control(const pp_scene *s, const pp_request *q, pp_control_state *out) {
    if (s && (s->world||s->indexed)) return PP_UNSUPPORTED;
    if (!s || !q || !out || q->phase_count>s->data[4] ||
        (q->phase_count && !q->phases)) return PP_INVALID;
    const uint32_t *d=s->data;
    pp_control_state state={0};
    uint32_t pairs[128]={0};
    uint64_t held=0;
    for (uint32_t i=0; i<d[4]; ++i) {
        pp_phase p=i<q->phase_count ? q->phases[i] : (pp_phase){0,0};
        if (!p.denominator && !p.numerator) {
            const uint32_t *clock=d+8+3*i;
            p=(pp_phase){phase(q->sample,clock[0],clock[1],clock[2]),clock[0]};
            if (p.numerator>=p.denominator) return PP_INTERNAL;
        } else {
            if (p.numerator>=p.denominator) return PP_INVALID;
            held|=UINT64_C(1)<<i;
        }
        pairs[2*i]=p.numerator;
        pairs[2*i+1]=p.denominator;
    }
    if (d[6] && !program_events_phases(d,s->words,pairs,2*d[4],&state.events,1))
        return PP_INTERNAL;
    for (uint32_t i=0; i<d[5]; ++i) {
        const uint32_t *layer=d+s->index[i];
        uint32_t c=layer[1], count=layer[2];
        state.poses[i]=(pp_phase){0,count};
        if (count==1) continue; // includes static clock 64
        uint32_t pick=slot(pairs[2*c],pairs[2*c+1],count);
        if (pick>=count) return PP_INTERNAL;
        state.poses[i].numerator=pick;
        if (held & (UINT64_C(1)<<c)) continue;
        const uint32_t *clock=d+8+3*c;
        control_wake(&state,q->sample,clock,pairs[2*c],pick+1,count,UINT64_C(1)<<i,0);
    }
    for (uint32_t i=0; i<d[6]; ++i) {
        const uint32_t *e=event(s,i), *clock=d+8+3*e[0];
        if (held & (UINT64_C(1)<<e[0])) continue;
        control_wake(&state,q->sample,clock,pairs[2*e[0]],e[1],e[2],0,UINT64_C(1)<<i);
        control_wake(&state,q->sample,clock,pairs[2*e[0]],e[3],e[4],0,UINT64_C(1)<<i);
    }
    *out=state;
    return PP_OK;
}

// A registered scene remains charged when its last renderer is released.
// This lets hosts suspend presentation without paying to decode it again.
typedef struct registration {
    const pp_scene *scene;
    struct registration *next;
} registration;

struct pp_gallery {
    pp_gallery_usage usage;
    registration *scenes;
    pp_gallery_view *views;
};

struct pp_gallery_view {
    pp_gallery *owner;
    pp_gallery_view *next;
    pp_renderer *renderer;
    uint64_t charge;
    uint32_t width, height;
    uint8_t rgba[];
};

int pp_internal_exclusive(const pp_gallery *g,const pp_scene *scene,const pp_gallery_view *view) {
    if(!g)return 0;
    if(!scene)return !view;
    int found=0;
    for(const pp_gallery_view *v=g->views;v;v=v->next){
        if(v->renderer->scene!=scene)continue;
        if(v!=view)return 0;
        found=1;
    }
    return found;
}

void pp_internal_observe(pp_gallery *g,const pp_open_heap *heap) {
    if(heap->usage.peak>g->usage.peak)g->usage.peak=heap->usage.peak;
}

static uint64_t registration_bytes(const pp_scene *s) {
    return sizeof(registration)+sizeof(*s)+4*s->capacity+(s->indexed?8*q_layout():0)
           +(s->world?pp_internal_pan_bytes(s->world):0);
}

static void charge(pp_gallery *g,uint64_t bytes) {
    g->usage.resident+=bytes;
    if(g->usage.peak<g->usage.resident)g->usage.peak=g->usage.resident;
}

pp_result pp_gallery_create(uint64_t bytes,pp_gallery **out) {
    if(!out)return PP_INVALID;
    *out=NULL;
    if(bytes<sizeof(pp_gallery))return PP_LIMIT;
    pp_gallery *g=calloc(1,sizeof *g);
    if(!g)return PP_NOMEM;
    g->usage.limit=bytes;
    charge(g,sizeof *g);
    *out=g;
    return PP_OK;
}

pp_result pp_gallery_measure(const pp_gallery *g,pp_gallery_usage *out) {
    if(!g || !out)return PP_INVALID;
    *out=g->usage;
    return PP_OK;
}

static int attached(const pp_gallery *g,const pp_scene *s) {
    for(registration *p=g->scenes;p;p=p->next)if(p->scene==s)return 1;
    return 0;
}

pp_result pp_gallery_attach(pp_gallery *g,const pp_scene *s) {
    if(!g || !s || attached(g,s))return PP_INVALID;
    uint64_t bytes=registration_bytes(s);
    if(bytes>g->usage.limit-g->usage.resident)return PP_LIMIT;
    registration *p=malloc(sizeof *p);
    if(!p)return PP_NOMEM;
    *p=(registration){s,g->scenes};
    g->scenes=p;
    charge(g,bytes);
    return PP_OK;
}

pp_result pp_gallery_detach(pp_gallery *g,const pp_scene *s) {
    if(!g || !s)return PP_INVALID;
    for(pp_gallery_view *v=g->views;v;v=v->next)
        if(v->renderer->scene==s)return PP_INVALID;
    registration **link=&g->scenes;
    while(*link && (*link)->scene!=s)link=&(*link)->next;
    if(!*link)return PP_INVALID;
    registration *p=*link;
    *link=p->next;
    g->usage.resident-=registration_bytes(s);
    free(p);
    return PP_OK;
}

pp_result pp_gallery_preflight(const pp_gallery *g,const pp_scene *s,const pp_request *q,
                                uint32_t passes,int fit,pp_gallery_plan *out) {
    if(!g || !s || !q || !out || !passes || passes>64 || (fit!=0 && fit!=1) ||
       !attached(g,s))return PP_INVALID;
    uint64_t available=g->usage.limit-g->usage.resident;
    size_t fixed=sizeof(pp_gallery_view)+sizeof(pp_renderer);
    if(available<fixed)return PP_LIMIT;
    if(s->world){
        pp_request selected;
        pp_result rc=pp_fit_playback(s,q,available-fixed,NULL,&selected);
        if(rc)return rc;
        if(!fit && (selected.output_width!=q->output_width ||
                     selected.output_height!=q->output_height))return PP_LIMIT;
        pp_gallery_plan p={.width=selected.output_width,.height=selected.output_height,.passes=1};
        p.output_bytes=4*p.width*p.height;
        p.additional_bytes=fixed+p.output_bytes;
        p.resident_after=g->usage.resident+p.additional_bytes;
        *out=p;
        return PP_OK;
    }
    if(s->indexed){
        if(!pp_view_fits(q,PITCH,720) || q->phase_count)return PP_INVALID;
        if(s->work.max_spans && s->span_limit/s->work.max_spans<passes)
            passes=s->span_limit/s->work.max_spans;
        if(!passes)return PP_LIMIT;
    }else{
        if(!valid(s,q))return PP_INVALID;
        passes=0;
    }
    uint32_t plan[2];
    uint32_t grid=life_gallery_plan(q->output_width,q->output_height,q->world.width,
        q->world.height,s->data[1]*s->data[2],passes,available-fixed,fit,plan,2);
    if(!grid)return PP_LIMIT;
    pp_gallery_plan p={.width=grid>>16,.height=grid&65535,.passes=plan[1],.work=s->work};
    p.work.max_spans*=p.passes;
    p.output_bytes=4*p.width*p.height;
    p.scratch_bytes=plan[0]*(s->indexed?12:4);
    p.additional_bytes=fixed+p.scratch_bytes+p.output_bytes;
    if(p.additional_bytes>available)return PP_INTERNAL;
    p.resident_after=g->usage.resident+p.additional_bytes;
    *out=p;
    return PP_OK;
}

static pp_result view_renderer(const pp_scene *s,pp_gallery_plan p,pp_renderer **out) {
    uint32_t area=p.width*p.height;
    if(s->world)return pp_create_renderer(s,out);
    if(s->indexed)return pp_create_indexed_strips(s,area,p.scratch_bytes/12,p.passes,out);
    return pp_create_layer_view(s,area,out);
}

// Only the slot owner can transfer a live destination. Keep the old
// renderer charged until the candidate has returned its first frame.
pp_result pp_internal_reuse(pp_gallery_view *v,const pp_scene *s,const pp_request *q,
                            uint32_t passes,int fit,pp_gallery_plan *plan,uint64_t *events) {
    if(!v)return PP_UNSUPPORTED;
    pp_gallery *g=v->owner;
    size_t saved=sizeof *v+4*v->width*v->height;
    pp_gallery trial=*g;
    trial.usage.resident-=saved;
    pp_gallery_plan p;
    pp_result rc=pp_gallery_preflight(&trial,s,q,passes,fit,&p);
    if(rc)return rc;
    // Layered and compact indexed draws finish all fallible work in
    // private scratch before pp_transfer. Panorama validates before clear.
    // Strip draws can still fail after writing an earlier row.
    if(p.passes!=1 || p.width*p.height!=v->width*v->height)return PP_UNSUPPORTED;
    pp_renderer *r;
    rc=view_renderer(s,p,&r);
    if(rc)return rc;
    p.additional_bytes-=saved;
    charge(g,p.additional_bytes);
    pp_request first=*q;
    first.output_width=p.width;
    first.output_height=p.height;
    pp_target dst={v->rgba,p.output_bytes,4*p.width};
    rc=pp_render(r,&first,&dst,events);
    if(rc){
        pp_destroy_renderer(r);
        g->usage.resident-=p.additional_bytes;
        return rc;
    }
    pp_destroy_renderer(v->renderer);
    g->usage.resident-=v->charge-saved;
    v->charge=saved+p.additional_bytes;
    v->renderer=r;
    v->width=p.width;
    v->height=p.height;
    *plan=p;
    return PP_OK;
}

pp_result pp_gallery_acquire(pp_gallery *g,const pp_scene *s,const pp_request *q,
                             uint32_t passes,int fit,pp_gallery_plan *plan,pp_gallery_view **out) {
    if(!out || !plan)return PP_INVALID;
    *out=NULL;
    pp_gallery_plan p;
    pp_result rc=pp_gallery_preflight(g,s,q,passes,fit,&p);
    if(rc)return rc;
    size_t bytes=sizeof(pp_gallery_view)+p.output_bytes;
    pp_gallery_view *v=malloc(bytes);
    if(!v)return PP_NOMEM;
    charge(g,bytes);
    rc=view_renderer(s,p,&v->renderer);
    if(rc){
        g->usage.resident-=bytes;
        free(v);
        return rc;
    }
    charge(g,p.additional_bytes-bytes);
    v->charge=p.additional_bytes;
    v->width=p.width;
    v->height=p.height;
    v->owner=g;
    v->next=g->views;
    g->views=v;
    *out=v;
    *plan=p;
    return PP_OK;
}

pp_result pp_gallery_draw(pp_gallery_view *v,const pp_request *q,const uint8_t **rgba,uint64_t *events) {
    if(!v || !q || !rgba)return PP_INVALID;
    if(q->output_width!=v->width || q->output_height!=v->height)return PP_LIMIT;
    pp_target dst={v->rgba,4*v->width*v->height,4*v->width};
    pp_result rc=pp_render(v->renderer,q,&dst,events);
    if(!rc)*rgba=v->rgba;
    return rc;
}

void pp_gallery_release(pp_gallery_view *v) {
    if(!v)return;
    pp_gallery *g=v->owner;
    pp_gallery_view **link=&g->views;
    while(*link!=v)link=&(*link)->next;
    *link=v->next;
    g->usage.resident-=v->charge;
    pp_destroy_renderer(v->renderer);
    free(v);
}

void pp_gallery_destroy(pp_gallery *g) {
    if(!g)return;
    while(g->views)pp_gallery_release(g->views);
    while(g->scenes)pp_gallery_detach(g,g->scenes->scene);
    free(g);
}

uint32_t pp_internal_template_valid(const uint8_t *b, size_t n) {
    return tk_template_valid(b,n);
}
uint64_t pp_internal_column_hold(const uint8_t *b, size_t n, uint32_t key, uint32_t slot) {
    return tc_hold(b,n,key,slot);
}
uint32_t pp_internal_take_find(const uint8_t *b, size_t n, uint32_t count, uint64_t us) {
    return tk_find(b,n,count,us);
}
uint64_t pp_internal_take_sample(uint64_t base, uint64_t elapsed, uint32_t hz) {
    return tk_sample(base,elapsed,hz);
}
uint64_t pp_internal_take_deadline(uint64_t us, uint64_t origin, uint64_t delta, uint32_t hz) {
    return tk_deadline(us,origin,delta,hz);
}

uint32_t pp_internal_gallery_find(const uint8_t *b, size_t n, const uint8_t *key, size_t len) {
    return tg_find(b,n,key,len);
}

uint32_t pp_internal_archive(const uint8_t *b, size_t n, uint32_t offsets[257]) {
    return tg_archive(b,n,offsets,257);
}

uint32_t pp_internal_gallery_row(const uint8_t *b, size_t n, const uint8_t *key, size_t len) {
    return tg_row(b,n,key,len);
}
