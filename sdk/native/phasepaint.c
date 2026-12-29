#include "phasepaint.h"
#include "surface.h"
#include "abi.h"
#include <stdlib.h>
#include <string.h>

#if __BYTE_ORDER__ != __ORDER_LITTLE_ENDIAN__
#error "This decoder requires little-endian Blood words"
#endif

enum { INDEX = 129, EVENT_WORDS = 54, MAX_BYTES = 32 * 1024 * 1024, MAX_PIXELS = 1720 * 720 };
enum { PITCH = 1720 };
typedef struct { uint16_t left, top, right, bottom; } bounds;
struct pp_scene {
    size_t words;
    uint64_t index[INDEX];
    bounds extents[64];
    uint32_t data[];
};
struct pp_renderer {
    const pp_scene *scene;
    uint64_t index[INDEX];
    uint32_t *ground;
    uint64_t hidden;
    bounds edits;
    int retained;
    uint32_t frame[];
};

uint32_t pp_abi_version(void) { return PP_ABI_VERSION; }

pp_result pp_open(const uint8_t *bytes, size_t n, const pp_limits *limits, pp_scene **out) {
    if (!out) return PP_INVALID;
    *out = NULL;
    if (!bytes || n < 32 || n % 4) return PP_INVALID;
    if (n > MAX_BYTES || (limits && n > limits->max_bytes)) return PP_LIMIT;
    if (memcmp(bytes, "LFB1", 4) && memcmp(bytes, "LFD1", 4)) return PP_UNSUPPORTED;
    pp_scene *s = malloc(sizeof *s + n);
    if (!s) return PP_NOMEM;
    s->words = n / 4;
    memcpy(s->data, bytes, n);
    if (!program_index(s->data, s->words, s->index, INDEX)) {
        free(s);
        return PP_INVALID;
    }
    uint64_t pixels = (uint64_t)s->data[1] * s->data[2];
    if (pixels > MAX_PIXELS || (limits && pixels > limits->max_pixels)) {
        free(s);
        return PP_LIMIT;
    }
    // Index every pose, including poses unreachable on the default schedule.
    // Blood has already checked that runs are nonempty and stay on one row.
    for (uint32_t i=0; i<s->data[5]; ++i) {
        const uint32_t *l=s->data+s->index[i];
        bounds box={PITCH,720,0,0};
        if (l[2]>1) for (uint32_t j=l[3]; j<l[3+l[2]]; j+=2) {
            uint32_t start=s->data[j], x=start%PITCH, y=start/PITCH;
            uint32_t end=x+(s->data[j+1]-start);
            if (x<box.left) box.left=x;
            if (y<box.top) box.top=y;
            if (end>box.right) box.right=end;
            if (y>=box.bottom) box.bottom=y+1;
        }
        s->extents[i]=box;
    }
    *out = s;
    return PP_OK;
}

pp_result pp_describe(const pp_scene *s, pp_scene_info *out) {
    if (!s || !out) return PP_INVALID;
    const uint32_t *d = s->data;
    *out = (pp_scene_info){d[1],d[2],d[3],d[4],d[5],d[6]};
    return PP_OK;
}

static const uint32_t *event(const pp_scene *s, uint32_t index) {
    return s->data + 8 + s->data[4]*3 + EVENT_WORDS*index;
}

pp_result pp_event_name(const pp_scene *s, uint32_t index, char name[49]) {
    if (!s || !name || index >= s->data[6]) return PP_INVALID;
    const uint32_t *e = event(s,index);
    for (uint32_t i=0; i<e[5]; ++i) name[i] = (char)e[6+i];
    name[e[5]] = 0;
    return PP_OK;
}

pp_result pp_create_renderer(const pp_scene *s, pp_renderer **out) {
    if (!out) return PP_INVALID;
    *out = NULL;
    if (!s) return PP_INVALID;
    pp_renderer *r = malloc(sizeof *r + s->data[1]*s->data[2]*4);
    if (!r) return PP_NOMEM;
    r->scene = s;
    r->ground = NULL;
    r->hidden=0;
    r->edits=(bounds){0};
    r->retained = 0;
    memcpy(r->index,s->index,sizeof r->index);
    *out = r;
    return PP_OK;
}

pp_result pp_set_ground(pp_renderer *r, const pp_target *src) {
    if (!r) return PP_INVALID;
    pp_result result=pp_copy_ground(&r->ground,r->scene->data[1],r->scene->data[2],src);
    if(result==PP_OK)r->retained=0;
    return result;
}

pp_result pp_update_ground(pp_renderer *r,pp_rect64 v,const pp_target *src) {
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
    uint32_t clocks=r->scene->data[4];
    return !hidden || (r->ground && (clocks==64 || !(hidden>>clocks)));
}

static int valid(const pp_scene *s, const pp_request *q) {
    if (!s || !q) return 0;
    if(!pp_view_fits(q,s->data[1],s->data[2])) return 0;
    if (q->phase_count && (!q->phases || q->phase_count!=s->data[4])) return 0;
    for (uint32_t i=0; i<q->phase_count; ++i)
        if (q->phases[i].numerator>=q->phases[i].denominator) return 0;
    return 1;
}

pp_result pp_render(pp_renderer *r, const pp_request *q, const pp_target *target, uint64_t *bits) {
    return pp_render_filtered(r,q,target,bits,0);
}

pp_result pp_render_filtered(pp_renderer *r, const pp_request *q, const pp_target *target, uint64_t *bits, uint64_t hidden) {
    if (!r || !valid(r->scene,q) || !target || !target->rgba ||
        !valid_mask(r,hidden)) return PP_INVALID;
    const pp_scene *s = r->scene;
    const uint32_t *d = s->data;
    size_t n = d[1]*d[2], w = q->output_width, h = q->output_height;
    if(!pp_target_fits(target,w,h))return PP_LIMIT;
    r->retained=0;
    uint64_t events;
    if (q->phase_count) {
        uint32_t pairs[128];
        for (size_t i=0; i<q->phase_count; ++i) {
            pairs[2*i] = q->phases[i].numerator;
            pairs[2*i+1] = q->phases[i].denominator;
        }
        size_t count = 2*q->phase_count;
        if (!(r->ground ? program_filtered(d,s->words,r->index,INDEX,r->frame,n,r->ground,n,0,pairs,count,hidden) :
              program_draw_phases(d,s->words,r->index,INDEX,r->frame,n,pairs,count)) ||
            !program_events_phases(d,s->words,pairs,count,&events,1)) return PP_INTERNAL;
    } else {
        if (!(r->ground ? program_filtered(d,s->words,r->index,INDEX,r->frame,n,r->ground,n,q->sample,d,0,hidden) :
              program_draw(d,s->words,r->index,INDEX,r->frame,n,q->sample))) return PP_INTERNAL;
        events = program_events(d,s->words,q->sample);
        if (blood_last_trap_code()) return PP_INTERNAL;
    }
    pp_transfer(r->frame,d[1],q,target);
    if (bits) *bits = events;
    return PP_OK;
}

pp_result pp_patch(pp_renderer *r,const pp_request *q,uint32_t *cells,size_t count,
                   const uint32_t **surface,uint64_t *bits) {
    return pp_patch_filtered(r,q,cells,count,surface,bits,0);
}

pp_result pp_patch_filtered(pp_renderer *r,const pp_request *q,uint32_t *cells,size_t count,
                            const uint32_t **surface,uint64_t *bits,uint64_t hidden) {
    if(!r || !valid(r->scene,q) || !cells || !surface || !valid_mask(r,hidden))return PP_INVALID;
    const pp_scene *s=r->scene;
    const uint32_t *d=s->data;
    size_t w=d[1],h=d[2],area=w*h;
    if(q->world.x||q->world.y||q->world.width!=w||q->world.height!=h||
       q->output_width!=w||q->output_height!=h||count!=((w+7)/8)*((h+7)/8))return PP_INVALID;
    uint32_t pairs[128]={0};
    for(size_t i=0;i<q->phase_count;i++){
        pairs[2*i]=q->phases[i].numerator;
        pairs[2*i+1]=q->phases[i].denominator;
    }
    int reset=!r->retained;
    r->retained=0;
    bounds b=r->edits;
    uint64_t region=b.left | (uint64_t)b.top<<16 | (uint64_t)b.right<<32 | (uint64_t)b.bottom<<48;
    if(!program_patch_filtered(d,s->words,r->index,INDEX,r->frame,area,r->ground?r->ground:d,
                      r->ground?area:0,q->sample,pairs,2*q->phase_count,cells,count,reset,
                      reset?0:r->hidden,hidden,reset?0:region))
        return PP_INTERNAL;
    if(bits){
        if(!q->phase_count)*bits=program_events(d,s->words,q->sample);
        else if(!program_events_phases(d,s->words,pairs,2*q->phase_count,bits,1))return PP_INTERNAL;
    }
    r->hidden=hidden;
    r->edits=(bounds){0};
    r->retained=1;
    *surface=r->frame;
    return PP_OK;
}

void pp_destroy_renderer(pp_renderer *r) { if(r) free(r->ground); free(r); }
void pp_close(pp_scene *s) { free(s); }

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

// Exact intersection against the source rectangle. Occlusion and skipped
// samples when downscaling may still make an intersecting pose invisible.
static int intersects(const pp_scene *s, uint32_t i, pp_rect64 v) {
    bounds box=s->extents[i];
    uint32_t right=v.x+v.width, bottom=v.y+v.height;
    if (!box.right || box.left>=right || box.top>=bottom ||
        box.right<=v.x || box.bottom<=v.y) return 0;
    if (box.left>=v.x && box.right<=right && box.top>=v.y && box.bottom<=bottom)
        return 1;
    const uint32_t *d=s->data, *layer=d+s->index[i];
    uint32_t first=v.y*PITCH+v.x, last=(bottom-1)*PITCH+right;
    for (uint32_t p=0; p<layer[2]; ++p) {
        uint32_t a=layer[3+p], b=layer[4+p];
        // Spans in each pose are ordered and disjoint. Seek to the first
        // run whose exclusive end exceeds the first pixel of the viewport.
        uint32_t lo=a, hi=b;
        while (lo<hi) {
            uint32_t mid=lo+2*((hi-lo)/4);
            if (d[mid+1]<=first) lo=mid+2;
            else hi=mid;
        }
        for (uint32_t j=lo; j<b && d[j]<last; j+=2) {
            uint32_t x=d[j]%PITCH;
            if (x<right && x+(d[j+1]-d[j])>v.x) return 1;
        }
    }
    return 0;
}

static pp_result next_change(const pp_scene *s, const pp_request *q, uint64_t *delta,
                             int include_events) {
    if (!valid(s,q) || !delta) return PP_INVALID;
    *delta=0;
    if (q->phase_count) return PP_OK;
    const uint32_t *d=s->data;
    for (uint32_t i=0; i<d[5]; ++i) {
        const uint32_t *layer=d+s->index[i];
        if (layer[2]==1 || !intersects(s,i,q->world)) continue;
        const uint32_t *clock=d+8+3*layer[1];
        uint64_t now=((q->sample%clock[0])*clock[1]+clock[2])%clock[0];
        uint64_t pose=now*layer[2]/clock[0];
        edge(clock,q->sample,pose+(clock[1]<=clock[0]/2),layer[2],delta);
    }
    if (!include_events) return PP_OK;
    for (uint32_t i=0; i<d[6]; ++i) {
        const uint32_t *e=event(s,i), *clock=d+8+3*e[0];
        edge(clock,q->sample,e[1],e[2],delta);
        edge(clock,q->sample,e[3],e[4],delta);
    }
    return PP_OK;
}

pp_result pp_next_change(const pp_scene *s, const pp_request *q, uint64_t *delta) {
    return next_change(s,q,delta,1);
}

pp_result pp_next_visual_change(const pp_scene *s, const pp_request *q, uint64_t *delta) {
    return next_change(s,q,delta,0);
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
