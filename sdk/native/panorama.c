// Fixed grammar: no recursive JSON tree, callbacks or external assets.
#include "panorama.h"
#include "abi.h"
#include "surface.h"
#include "stream-internal.h"
// Blood's decoder entry is for this library only. Hidden here, as every build
// links this file, it stays out of the exported symbols.
__asm__(".hidden pp_internal_indexed");
#include <math.h>

enum {
    COORD = 4000000,
    PERIOD_MAX = 10000000,
    PAINTS = 2048,
    GROUPS = 2048,
    SHAPES = 20000,
    POINTS = 300000,
    WRITES = 320000000,
    EDGES = 12000000
};
typedef struct {
    int a, b, y0, y1, alpha, c, offset;
} pn_ink;
typedef struct {
    int ink, l, t, r, b;
    uint16_t type, n;
    const int *vertices;
} shape;
typedef struct {
    int c, offset, n, first, end, minx, miny, maxx, maxy;
    const int *path;
} group;

// Page tables keep paint order stable. Keep a complete path or
// polygon together so the Blood crossing loop gets one contiguous slice.
enum { INKS_PER_PAGE=64, GROUPS_PER_PAGE=32, SHAPES_PER_PAGE=256, COORDS_PER_PAGE=2048 };
typedef struct point_page {
    struct point_page *previous;
    int data[];
} point_page;
// Aligned runs retain paint order. Bounds are local to the shapes,
// before any group translations or water projection.
enum { RUN = 64 };
typedef struct { int l,t,r,b; } bounds;
typedef struct { bounds half[2]; } run_bounds;
struct pp_panorama {
    run_bounds *runs;
    pp_rect64 coverage;
    int w, h, hz, clocks, period[32], inks, groups, items, split, line, tide, amp, pitch;
    char names[32][49], title[481];
    pn_ink *colors[(PAINTS+INKS_PER_PAGE-1)/INKS_PER_PAGE];
    group *layers[(GROUPS+GROUPS_PER_PAGE-1)/GROUPS_PER_PAGE];
    shape *shapes[(SHAPES+SHAPES_PER_PAGE-1)/SHAPES_PER_PAGE];
    point_page *points;
    size_t allocated;
    uint32_t max_output;
};
static inline pn_ink *ink_at(const pp_panorama *p,unsigned i) {
    return p->colors[i/INKS_PER_PAGE]+i%INKS_PER_PAGE;
}
static inline group *group_at(const pp_panorama *p,unsigned i) {
    return p->layers[i/GROUPS_PER_PAGE]+i%GROUPS_PER_PAGE;
}
static inline shape *shape_at(const pp_panorama *p,unsigned i) {
    return p->shapes[i/SHAPES_PER_PAGE]+i%SHAPES_PER_PAGE;
}
void pp_panorama_close(pp_panorama *p) {
    if (!p) return;
    for(int i=0;i<p->inks;i+=INKS_PER_PAGE) free(p->colors[i/INKS_PER_PAGE]);
    for(int i=0;i<p->groups;i+=GROUPS_PER_PAGE) free(p->layers[i/GROUPS_PER_PAGE]);
    for(int i=0;i<p->items;i+=SHAPES_PER_PAGE) free(p->shapes[i/SHAPES_PER_PAGE]);
    while(p->points){
        point_page *prev=p->points->previous;
        free(p->points);
        p->points=prev;
    }
    free(p->runs);
    free(p);
}

typedef struct {
    pp_panorama *world;
    pp_open_heap *heap;
    int used, capacity, failed;
} builder;
static void *page(builder *b,size_t bytes) {
    void *block=pp_internal_alloc(b->heap,bytes);
    if(block)b->world->allocated+=bytes;
    else b->failed=1;
    return block;
}
// Keep tiny scenes small. The first page grows once, before recording
// its ninth entry. No record keeps a pointer into another record page.
// On failure the original page still belongs to the scene.
enum { INITIAL=8 };
static void *records(builder *b,void *prior,size_t stride,int entries,int index) {
    if(!prior)return page(b,(index?entries:INITIAL)*stride);
    void *block=page(b,entries*stride);
    if(!block)return prior;
    memcpy(block,prior,INITIAL*stride);
    free(prior);
    b->world->allocated-=INITIAL*stride;
    if(b->heap)b->heap->usage.resident-=INITIAL*stride;
    return block;
}
static const int *store_coords(builder *b,const int *values,int n) {
    pp_panorama *p=b->world;
    if(b->capacity-b->used<n){
        b->capacity=p->points?COORDS_PER_PAGE:128;
        point_page *block=page(b,sizeof *block+b->capacity*sizeof(int));
        if(!block)return NULL;
        block->previous=p->points;
        p->points=block;
        b->used=0;
    }
    int *out=p->points->data+b->used;
    memcpy(out,values,n*sizeof *out);
    b->used+=n;
    return out;
}
#include "strings-json.h"
static int more(reader *r) {
    if (r->bad || peek(r) == ']')
        return 0;
    take(r, ',');
    return !r->bad;
}
static int split_number(reader *r, int lo, int hi) {
    // Canonical arrays start each integer immediately after a delimiter.
    if (r->s == r->end || *r->s <= ' ') peek(r);
    int sign = r->s != r->end && *r->s == '-' ? -1 : 1;
    if (sign < 0)
        r->s++;
    if (!json_available(r) || *r->s < '0' || *r->s > '9') {
        r->bad = 1;
        return 0;
    }
    int x = *r->s++ - '0';
    if (x) {
        do {
            while (r->s != r->end && *r->s >= '0' && *r->s <= '9') {
                x = x * 10 + (*r->s++ - '0');
                if (x > 0xffffff) {
                    r->bad = 1;
                    return 0;
                }
            }
        } while (r->s == r->end && json_available(r));
    }
    x *= sign;
    if (x < lo || x > hi)
        r->bad = 1;
    return x;
}
// Eight digits fit the format. With room for a sign and a delimiter,
// canonical integers need no refill checks inside the digit loop.
static inline int num(reader *r,int lo,int hi) {
    if(r->s && r->end-r->s>=10){
        const uint8_t *at=r->s;
        int negative=*at=='-';
        at+=negative;
        if(*at>='0' && *at<='9'){
            int x=*at++-'0';
            if(x)while(*at>='0' && *at<='9'){
                x=x*10+(*at++-'0');
                if(x>0xffffff){ r->bad=1; return 0; }
            }
            r->s=at;
            if(negative)x=-x;
            if(x<lo || x>hi)r->bad=1;
            return x;
        }
    }
    return split_number(r,lo,hi);
}
static int field(reader *r, int lo, int hi) {
    take(r, ',');
    return num(r, lo, hi);
}
static int min_i(int a, int b) { return a < b ? a : b; }
static int max_i(int a, int b) { return a > b ? a : b; }
static int coords(reader *r, int *values, int comma) {
    int count=0;
    do {
        if (count>=128) return 0;
        if (comma) take(r, ',');
        values[count++] = num(r, -COORD, COORD);
        comma = 1;
    } while (!r->bad && peek(r) == ',');
    take(r, ']');
    return r->bad ? 0 : count;
}
static int groups(reader *r, builder *build, int *total) {
    pp_panorama *p=build->world;
    int values[128];
    take(r, '[');
    if (peek(r) != ']')
        do {
            if (p->groups >= GROUPS) return 0;
            if (!(p->groups%GROUPS_PER_PAGE) || p->groups==INITIAL) {
                group **slot=&p->layers[p->groups/GROUPS_PER_PAGE];
                *slot=records(build,*slot,sizeof **slot,GROUPS_PER_PAGE,p->groups);
                if(build->failed)return 0;
            }
            group *g = group_at(p,p->groups++);
            take(r, '[');
            g->c = num(r, -1, p->clocks - 1);
            g->offset = field(r, 0, PERIOD_MAX);
            take(r, ',');
            take(r, '[');
            g->n = coords(r, values, 0);
            if (g->n < 2 || g->n % 2)
                return 0;
            g->path=store_coords(build,values,g->n);
            if(!g->path)return 0;
            const int *path = g->path;
            g->minx = g->maxx = path[0];
            g->miny = g->maxy = path[1];
            if (g->c >= 0)
                for (int j = 2; j < g->n; j += 2) {
                    g->minx = min_i(g->minx, path[j]);
                    g->maxx = max_i(g->maxx, path[j]);
                    g->miny = min_i(g->miny, path[j + 1]);
                    g->maxy = max_i(g->maxy, path[j + 1]);
                }
            take(r, ',');
            take(r, '[');
            g->first = p->items;
            do {
                if (p->items >= SHAPES) return 0;
                if (!(p->items%SHAPES_PER_PAGE) || p->items==INITIAL) {
                    shape **slot=&p->shapes[p->items/SHAPES_PER_PAGE];
                    *slot=records(build,*slot,sizeof **slot,SHAPES_PER_PAGE,p->items);
                    if(build->failed)return 0;
                }
                shape *s = shape_at(p,p->items++);
                take(r, '[');
                s->ink = num(r, 0, p->inks - 1);
                s->type = field(r, 0, 2);
                s->n = coords(r, values, 1);
                if (!s->n || s->n % 2 || (s->type == 2 ? s->n < 6 : s->n != 4) ||
                    (*total += s->n) > POINTS)
                    return 0;
                if(s->type==2 && !(s->vertices=store_coords(build,values,s->n)))return 0;
                const int *a = values;
                if (s->type != 2 && (a[0] >= a[2] || a[1] >= a[3]))
                    return 0;
                s->l = s->r = a[0];
                s->t = s->b = a[1];
                for (int j = 2; j < s->n; j += 2) {
                    s->l = min_i(s->l, a[j]);
                    s->r = max_i(s->r, a[j]);
                    s->t = min_i(s->t, a[j + 1]);
                    s->b = max_i(s->b, a[j + 1]);
                }
            } while (more(r));
            g->end = p->items;
            take(r, ']');
            take(r, ']');
        } while (more(r));
    take(r, ']');
    return !r->bad;
}
// Compare two partitions using total box area. World coordinates
// span at most eight million units per axis, so both products fit i64.
static int64_t partition(const shape *s,int vertical,int split,run_bounds *run) {
    bounds *half=run->half;
    int seen[2]={0};
    for(int j=0;j<RUN;j++){
        int side=(vertical?s[j].t+s[j].b:s[j].l+s[j].r)>split;
        bounds *box=half+side;
        if(!seen[side]){
            *box=(bounds){s[j].l,s[j].t,s[j].r,s[j].b};
            seen[side]=1;
        }else{
            box->l=min_i(box->l,s[j].l);
            box->r=max_i(box->r,s[j].r);
            box->t=min_i(box->t,s[j].t);
            box->b=max_i(box->b,s[j].b);
        }
    }
    // The minimum always belongs to side zero. Duplicate that box
    // when all centres coincide along this axis.
    if(!seen[1])half[1]=half[0];
    int64_t area=0;
    for(int k=0;k<2;k++)
        area+=(int64_t)(half[k].r-half[k].l)*(half[k].b-half[k].t);
    return area;
}
static int index_runs(builder *build) {
    pp_panorama *p=build->world;
    int count=p->items/RUN;
    if(!count)return 1;
    p->runs=page(build,count*sizeof *p->runs);
    if(!p->runs)return 0;
    for(int i=0;i<count;i++){
        const shape *s=shape_at(p,i*RUN);
        // Bisect each range of doubled centres. Keep each
        // shape whole, including strokes that cross the split. No
        // reordering or extra paint indices are needed.
        int left=s->l+s->r,right=left,top=s->t+s->b,bottom=top;
        for(int j=1;j<RUN;j++){
            int x=s[j].l+s[j].r,y=s[j].t+s[j].b;
            left=min_i(left,x);
            right=max_i(right,x);
            top=min_i(top,y);
            bottom=max_i(bottom,y);
        }
        run_bounds alternate;
        int64_t area=partition(s,0,left+(right-left)/2,&p->runs[i]);
        if(top!=bottom && partition(s,1,top+(bottom-top)/2,&alternate)<area)
            p->runs[i]=alternate;
    }
    return 1;
}
_Static_assert(SHAPES_PER_PAGE%RUN==0,"runs must fit within shape pages");
static int parse(reader *r, builder *build) {
    pp_panorama *p=build->world;
    take(r, '[');
    if (!text(r, p->title, 160, 0))
        return 0;
    p->w = field(r, 1, COORD);
    p->h = field(r, 1, COORD);
    p->hz = field(r, 1, 240);
    take(r, ',');
    take(r, '[');
    if (peek(r) != ']')
        do {
            if (p->clocks >= 32)
                return 0;
            int i = p->clocks++;
            take(r, '[');
            if (!text(r, p->names[i], 48, 1))
                return 0;
            for (int j = 0; j < i; j++)
                if (!strcmp(p->names[i], p->names[j]))
                    return 0;
            p->period[i] = field(r, 1, PERIOD_MAX);
            take(r, ']');
        } while (more(r));
    take(r, ']');
    take(r, ',');
    take(r, '[');
    do {
        if (p->inks >= PAINTS) return 0;
        if (!(p->inks%INKS_PER_PAGE) || p->inks==INITIAL) {
            pn_ink **slot=&p->colors[p->inks/INKS_PER_PAGE];
            *slot=records(build,*slot,sizeof **slot,INKS_PER_PAGE,p->inks);
            if(build->failed)return 0;
        }
        pn_ink *a = ink_at(p,p->inks++);
        take(r, '[');
        a->a = num(r, 0, 0xffffff);
        a->b = field(r, 0, 0xffffff);
        a->y0 = field(r, -COORD, COORD);
        a->y1 = field(r, a->y0, COORD);
        a->alpha = field(r, 1, 255);
        a->c = field(r, -1, p->clocks - 1);
        a->offset = field(r, 0, PERIOD_MAX);
        take(r, ']');
    } while (more(r));
    int total = 0;
    take(r, ']');
    take(r, ',');
    if (!groups(r, build, &total))
        return 0;
    p->split = p->groups;
    take(r, ',');
    if (peek(r) == 'n') {
        for (const char *c="null"; *c; ++c)
            if (!json_available(r) || *r->s++ != *c) return 0;
    } else {
        take(r, '[');
        p->line = num(r, 1, p->h - 1);
        p->tide = field(r, 0, p->clocks - 1);
        p->amp = field(r, 0, p->w);
        p->pitch = field(r, 1, p->h);
        take(r, ']');
    }
    take(r, ',');
    if (!groups(r, build, &total))
        return 0;
    take(r, ']');
    return !r->bad && peek(r) < 0;
}
pp_result pp_panorama_open(const uint8_t *data, size_t n, pp_panorama **out) {
    return pp_panorama_open_limited(data, n, NULL, out);
}
static uint32_t pv_word(const uint8_t *b) {
    return b[0] | (uint32_t)b[1]<<8 | (uint32_t)b[2]<<16 | (uint32_t)b[3]<<24;
}
pp_result pp_panorama_coverage(const pp_panorama *p, pp_rect64 *out) {
    if (!p || !out) return PP_INVALID;
    *out = p->coverage;
    return PP_OK;
}
static int pn_rect(pp_rect64 r) {
    return r.x<COORD && r.y<COORD && r.width && r.height &&
           r.width<=COORD-r.x && r.height<=COORD-r.y;
}
int pp_coverage_contains(const pp_rect64 *boxes,size_t count,pp_rect64 v) {
    if (!boxes || !count || count>128 || !pn_rect(v)) return 0;
    uint32_t edges[512],order[128];
    for (size_t i=0;i<count;i++) {
        pp_rect64 b=boxes[i];
        if (!pn_rect(b)) return 0;
        edges[4*i]=b.x;
        edges[4*i+1]=b.y;
        edges[4*i+2]=b.x+b.width;
        edges[4*i+3]=b.y+b.height;
    }
    return pn_union_covers(edges,4*count,order,128,v.x,v.y,v.x+v.width,v.y+v.height);
}
int pp_panorama_contains(const pp_panorama *p, pp_rect64 v) {
    if (!p || !v.width || !v.height) return 0;
    pp_rect64 c = p->coverage;
    return v.x >= c.x && v.y >= c.y && v.width <= c.width && v.height <= c.height &&
           v.x-c.x <= c.width-v.width && v.y-c.y <= c.height-v.height;
}
pp_result pp_panorama_open_limited(const uint8_t *data, size_t n, const pp_limits *limits,
                                   pp_panorama **out) {
    return pp_internal_pan_open(NULL,data,n,NULL,NULL,limits,out);
}

size_t pp_internal_pan_bytes(const pp_panorama *p) {
    return p->allocated;
}

// The four-byte magic has already been consumed. Keep a single forward
// window. JSON strings, integer digits and literals can straddle refills.
enum { PAN_WINDOW = 16384 };
typedef struct {
    reader json;
    pp_read_exact read;
    void *ctx;
    uint8_t *window;
    size_t left;
    pp_result error;
} pan_input;

static int refill(reader *r) {
    pan_input *input=(pan_input *)r;
    if (!input->left || input->error) return 0;
    size_t n=input->left<PAN_WINDOW?input->left:PAN_WINDOW;
    input->error=input->read(input->ctx,input->window,n);
    if (input->error) {
        r->bad=1;
        return 0;
    }
    input->left-=n;
    r->s=input->window;
    r->end=r->s+n;
    return 1;
}

pp_result pp_internal_pan_open(pp_open_heap *heap,const uint8_t *data,size_t n,
                               pp_read_exact read,void *ctx,const pp_limits *limits,
                               pp_panorama **out) {
    if (!out)
        return PP_INVALID;
    *out = NULL;
    if (!data || n < 6)
        return PP_INVALID;
    size_t prefix = !memcmp(data,"PV01",4) ? 20 : 0;
    if (n < prefix+6) return PP_INVALID;
    if (n-prefix > 3 * 1024 * 1024 || (limits && (n > limits->max_bytes || !limits->max_pixels)))
        return PP_LIMIT;
    uint8_t header[24];
    if (prefix && read) {
        memcpy(header,data,4);
        pp_result rc=read(ctx,header+4,prefix);
        if (rc) return rc;
        data=header;
    }
    if (prefix && memcmp(data+prefix,"PN01",4)) return PP_INVALID;
    if (!prefix && memcmp(data, "PN01", 4))
        return PP_UNSUPPORTED;
    pp_panorama *p = pp_internal_alloc(heap, sizeof *p);
    if (!p)
        return PP_NOMEM;
    p->max_output = limits ? limits->max_pixels : 3440 * 1440;
    p->allocated=sizeof *p;
    builder build={.world=p,.heap=heap};
    pan_input input={.read=read,.ctx=ctx,.left=n-prefix-4};
    if (read) {
        input.window=pp_internal_alloc(heap,min_i(input.left,PAN_WINDOW));
        if (!input.window) {
            pp_panorama_close(p);
            return PP_NOMEM;
        }
        input.json.refill=refill;
    } else {
        input.json.s=data+prefix+4;
        input.json.end=data+n;
    }
    int valid=parse(&input.json,&build) && index_runs(&build);
    free(input.window);
    pp_result rc=build.failed?PP_NOMEM:input.error;
    if (!rc && !valid) rc=PP_INVALID;
    if (!rc && read) rc=read(ctx,NULL,0);
    if (rc) {
        pp_panorama_close(p);
        return rc;
    }
    p->coverage = (pp_rect64){0,0,p->w,p->h};
    if (prefix) {
        pp_rect64 c = {pv_word(data+4),pv_word(data+8),pv_word(data+12),pv_word(data+16)};
        if (!pp_panorama_contains(p,c)) {
            pp_panorama_close(p);
            return PP_INVALID;
        }
        p->coverage = c;
    }
    *out = p;
    return PP_OK;
}
pp_result pp_panorama_describe(const pp_panorama *p, pp_scene_info *out) {
    if (!p || !out)
        return PP_INVALID;
    *out = (pp_scene_info){p->w, p->h, p->hz, p->clocks, p->groups, 0};
    return PP_OK;
}
pp_result pp_panorama_clock(const pp_panorama *p, uint32_t i, char name[49], uint32_t *period) {
    if (!p || i >= (unsigned)p->clocks || !name || !period)
        return PP_INVALID;
    memcpy(name, p->names[i], 49);
    *period = p->period[i];
    return PP_OK;
}

typedef struct {
    int top, bottom, w, h, x, y, vw, vh, step[32], held[32], rows[1440], origins[1440], count;
    uint32_t flat[1440], clip[4];
    int strips, reflection;
    const uint32_t *cached_steps;
    // Last opaque rectangle covering every column, in compositing order.
    uint16_t cover[1440];
} view;
static int setup(const pp_panorama *p, const pp_request *q, view *v) {
    if (!p || !q || !pp_view_fits(q, p->w, p->h) || !pp_panorama_contains(p,q->world) || q->phase_count > (unsigned)p->clocks ||
        (q->phase_count && !q->phases))
        return 0;
    v->w = q->output_width;
    v->h = q->output_height;
    v->strips = 0;
    v->cached_steps = NULL;
    v->clip[0] = 0;
    v->clip[1] = v->w;
    v->top = 0;
    v->bottom = v->h;
    v->x = q->world.x;
    v->y = q->world.y;
    v->vw = q->world.width;
    v->vh = q->world.height;
    for (int i = 0; i < p->clocks; i++) {
        pp_phase a = (unsigned)i < q->phase_count ? q->phases[i] : (pp_phase){0, 0};
        if (a.numerator && (a.numerator >= a.denominator))
            return 0;
        v->held[i] = a.denominator || p->period[i] == 1;
        v->step[i] = a.denominator ? (uint64_t)a.numerator * p->period[i] / a.denominator
                                   : q->sample % p->period[i];
    }
    return 1;
}
static int sampled_y(const view *v,int j) {
    return v->y+(int64_t)(2*j+1)*v->vh/(2*v->h);
}
static void project(const pp_panorama *p, view *v, int mirror, int draw) {
    v->reflection=mirror?2*p->line:0;
    v->count=mirror?v->h-pn_column(p->line-v->y,v->vh,v->h):v->h;
    if (!v->count) return;
    if (!draw) {
        // Culling, estimates and damage use only the two extrema.
        // No row origins or ripple evaluations until actual composition.
        v->rows[0]=mirror?v->reflection-1-sampled_y(v,v->h-1):sampled_y(v,0);
        v->rows[v->count-1]=mirror?v->reflection-1-sampled_y(v,v->h-v->count)
                                   :sampled_y(v,v->h-1);
        return;
    }
    int first = mirror ? v->h - v->bottom : v->top;
    int end = min_i(v->count,mirror ? v->h - v->top : v->bottom);
    for (int j = first; j < end; j++) {
        int y=sampled_y(v,mirror?v->h-1-j:j);
        v->rows[j] = mirror ? v->reflection - 1 - y : y;
        v->origins[j] = v->x;
        if (mirror) {
            uint32_t id = (y - p->line) / p->pitch;
            int n = p->period[p->tide];
            uint64_t step = v->step[p->tide];
            v->origins[j] += pn_ripple(id, step, n, p->amp);
        }
    }
}
static int lower(const view *v, int y) {
    if (!v->count || y <= v->rows[0]) return 0;
    if (y > v->rows[v->count-1]) return v->count;
    // Invert the same centre rule as x. The mirror reverses output
    // order and maps y to 2*line-1-y, so its lower bound counts
    // direct samples at or above 2*line-y.
    if (v->reflection)
        return v->h-pn_column(v->reflection-y-v->y,v->vh,v->h);
    return pn_column(y-v->y,v->vh,v->h);
}
static int tint(const pn_ink *a, int step, int n) { return pn_tint(a->a, a->b, step, n); }
static int round_up(double n) { return (int)n + (n > (int)n); }
static int phase_color(const pp_panorama *p, const view *v, const pn_ink *a) {
    return a->c < 0 ? a->a : tint(a, v->step[a->c] + a->offset, p->period[a->c]);
}
static int row_color(const pn_ink *a, int y, int color) {
    if (a->c >= 0 || a->y0 == a->y1) return color;
    int t = y <= a->y0 ? 0 : y >= a->y1 ? 255 : (int64_t)255 * (y - a->y0) / (a->y1 - a->y0);
    return pn_mix(a->a, a->b, t);
}
static void row(const pp_panorama *p, view *v, const pp_target *out, const shape *s, int j,
                int dx, int dy, int mirror, int color, const pn_ink *second, int upper) {
    const pn_ink *a = ink_at(p,s->ink);
    int y = v->rows[j] - dy, x = v->origins[j] - dx;
    color = row_color(a,y,color);
    if (second) upper = row_color(second,y,upper);
    int edges[64];
    edges[0]=s->l;
    edges[1]=s->r;
    if (s->type == 1) {
        double f = (double)(2 * y - s->t - s->b + 1) / (s->b - s->t);
        double d = (s->r - s->l) * sqrt(1 - f * f);
        edges[0] = round_up((s->l + s->r - d - 1) / 2);
        edges[1] = round_up((s->l + s->r + d - 1) / 2);
    }
    int screen = mirror ? v->h - 1 - j : j;
    uint8_t *dst = out->rgba + (screen - v->top) * out->stride;
    const int *vertices=s->type==2?s->vertices:&s->l;
    v->flat[screen]=pn_scan(dst,v->w*4,vertices,s->type==2?s->n:0,edges,s->type==2?64:2,
                            v->clip,2*v->strips,x,y,v->vw,color,a->alpha,
                            v->flat[screen],upper,second?second->alpha:0);
}
static void translation(const pp_panorama *p, const group *g, int step, int *x, int *y) {
    const int *a = g->path;
    int n = g->c < 0 ? 1 : p->period[g->c];
    int q = ((step + g->offset) % n) * (g->n / 2), i = 2 * (q / n), b = (i + 2) % g->n;
    *x = a[i] + pn_floor((int64_t)(a[b] - a[i]) * (q % n), n);
    *y = a[i + 1] + pn_floor((int64_t)(a[b + 1] - a[i + 1]) * (q % n), n);
}
// A later opaque layer can cancel earlier movement, even when two
// adjoining rectangles each cover part of the same 8-row damage band.
typedef struct {
    const pp_panorama_state *old;
    uint8_t rows[1440];
    int32_t columns[431];
    int wide;
} damage;
static void mark_columns(damage *d, const view *v, const shape *s, int dx, int reach) {
    if (d->wide) return;
    if (s->l+dx-reach <= v->x && s->r+dx+reach >= v->x+v->vw) {
        d->wide = 1;
        return;
    }
    pn_mark_columns(d->columns,(v->w+7)/8+1,s->l+dx-v->x-reach,s->r+dx-v->x+reach,v->vw,v->w);
}
static void mark(damage *d, const view *v, int mirror, int first, int end,
                 const shape *s, int dx, int reach) {
    if (first >= end) return;
    memset(d->rows + (mirror ? v->h-end : first),1,end-first);
    mark_columns(d,v,s,dx,reach);
}
_Static_assert(3*SHAPES <= UINT16_MAX, "panorama paint order must fit");
static void remember(pp_panorama_state *state, const pp_request *q,
                     const view *v, int clocks, int rows) {
    if (!state) return;
    state->camera = q->world;
    state->width = v->w;
    state->height = v->h;
    state->rows_drawn = rows;
    for (int i=0; i<clocks; i++) state->steps[i] = v->step[i];
}
// Only skip whole runs inside this group. A patch must also erase the
// old position. A playback bound must cover every future translation.
static int misses(const bounds *box,const view *v,int reach,
                   int x0,int x1,int y0,int y1) {
    return !v->count || box->r+x1<=v->x-reach || box->l+x0>=v->x+v->vw+reach ||
           box->b+y1<=v->rows[0] || box->t+y0>v->rows[v->count-1];
}
static int outside(const run_bounds *run,const view *v,int reach,
                   int x0,int x1,int y0,int y1) {
    return misses(&run->half[0],v,reach,x0,x1,y0,y1) &&
           misses(&run->half[1],v,reach,x0,x1,y0,y1);
}
// Optional row intervals belong to this renderer. One word per
// shape, plus one per reflected shape. Zero denotes an empty interval.
static pp_panorama_work walk(const pp_panorama *p, view *v, const pp_target *out, int playback,
                             uint32_t *intervals, damage *dirty) {
    pp_panorama_work work = {v->w * v->h, 0};
    // A walk either marks damage or paints one request. The last
    // animated ink therefore has a single change flag or base colour
    // throughout the walk, including reflections. Gradients stay per row.
    const pn_ink *last_ink = NULL;
    int last_value = 0;
    if (!out && !playback) memset(v->cover,0,v->h*sizeof *v->cover);
    for (int pass = 0; pass < 3; pass++) {
        int mirror = pass == 1;
        if (mirror && !p->line)
            continue;
        int reach = mirror ? 2 * p->amp : 0;
        int ripple = dirty && mirror && p->amp &&
                     dirty->old->steps[p->tide] != (uint32_t)v->step[p->tide];
        project(p, v, mirror, out!=NULL);
        uint32_t *ranges = intervals ? intervals + (mirror ? p->items : 0) : NULL;
        int start = mirror ? v->h - v->bottom : v->top;
        int stop = mirror ? v->h - v->top : v->bottom;
        for (int i = pass == 2 ? p->split : 0; i < (pass == 2 ? p->groups : p->split); i++) {
            const group *g = group_at(p,i);
            int dx, dy;
            translation(p, g, g->c < 0 ? 0 : v->step[g->c], &dx, &dy);
            int oldx = dx, oldy = dy;
            if (dirty && g->c >= 0)
                translation(p, g, dirty->old->steps[g->c], &oldx, &oldy);
            int moved = oldx != dx || oldy != dy;
            // Intervals bound every horizontal ripple. Only translation
            // can change them for this camera. The previous projection
            // may belong to a different retained output on this renderer.
            int cached = ranges && !out && v->cached_steps &&
                         (g->c<0 || v->cached_steps[g->c]==(uint32_t)v->step[g->c]);
            int old_cached = moved && v->cached_steps &&
                             v->cached_steps[g->c]==dirty->old->steps[g->c];
            int sweep = playback && g->c >= 0 && !v->held[g->c];
            int x0 = sweep ? g->minx : dx, x1 = sweep ? g->maxx : dx;
            int y0 = sweep ? g->miny : dy, y1 = sweep ? g->maxy : dy;
            for (int k = g->first; k < g->end; k++) {
                if (!(k%RUN) && k+RUN<=g->end && !(ranges && out) &&
                    outside(&p->runs[k/RUN],v,reach,x0,x1,y0,y1) &&
                    (!moved || outside(&p->runs[k/RUN],v,reach,oldx,oldx,oldy,oldy))) {
                    if (ranges) memset(ranges+k,0,RUN*sizeof *ranges);
                    k+=RUN-1;
                    continue;
                }
                const shape *s = shape_at(p,k);
                int order = pass*SHAPES + k + 1;
                int first, end;
                if (moved) {
                    if (old_cached) {
                        uint32_t old=ranges[k];
                        if (old) mark(dirty,v,mirror,old&65535,old>>16,s,oldx,reach);
                    } else if (s->r + oldx > v->x - reach && s->l + oldx < v->x + v->vw + reach)
                        mark(dirty,v,mirror,lower(v,s->t+oldy),lower(v,s->b+oldy),s,oldx,reach);
                }
                if (ranges && (out || cached)) {
                    uint32_t span = ranges[k];
                    if (!span) continue;
                    first = span & 65535;
                    end = span >> 16;
                } else {
                    if (ranges) ranges[k] = 0;
                    if (s->r + x1 <= v->x - reach || s->l + x0 >= v->x + v->vw + reach)
                        continue;
                    first = lower(v, s->t + y0);
                    end = lower(v, s->b + y1);
                    if (first == end) continue;
                }
                if (!out) {
                    if (ranges && !cached) ranges[k] = (uint32_t)end << 16 | first;
                    const pn_ink *a = ink_at(p,s->ink);
                    // Current and previous origins both lie within reach.
                    // A row gradient has no horizontal variation.
                    int uniform = !playback && !s->type &&
                        s->l + dx <= v->x - reach && s->r + dx >= v->x + v->vw + reach;
                    int covers = uniform && a->alpha == 255;
                    int top = mirror ? v->h-end : first;
                    if (covers)
                        for (int j=0; j<end-first; j++) v->cover[top+j] = order;
                    if (dirty) {
                        int c = a->c;
                        int color_change = 0;
                        if (!moved && c >= 0 && dirty->old->steps[c] != (uint32_t)v->step[c]) {
                            if (last_ink != a) {
                                last_ink = a;
                                last_value = tint(a,dirty->old->steps[c]+a->offset,p->period[c]) !=
                                             phase_color(p,v,a);
                            }
                            color_change = last_value;
                        }
                        if (moved || color_change)
                            mark(dirty,v,mirror,first,end,s,dx,reach);
                        else if (covers)
                            memset(dirty->rows+top,0,end-first);
                        else if (ripple && !uniform) {
                            // A ripple moves the boundaries of a stationary
                            // rectangle. Its row colour is constant in x.
                            if (!s->type && !dirty->wide) {
                                int left = s->l+dx-v->x, right = s->r+dx-v->x;
                                size_t count = (v->w+7)/8+1;
                                pn_mark_columns(dirty->columns,count,left-reach,left+reach,v->vw,v->w);
                                pn_mark_columns(dirty->columns,count,right-reach,right+reach,v->vw,v->w);
                            } else mark_columns(dirty,v,s,dx,reach);
                            for (int j=top; j<top+end-first; j++)
                                if (!dirty->rows[j]) dirty->rows[j] = 2;
                        }
                    }
                    int64_t cols = ((int64_t)(s->r - s->l) * v->w + v->vw - 1) / v->vw;
                    int lines = end - first;
                    if (sweep) {
                        // Translation preserves source height.
                        int64_t rows = ((int64_t)(s->b - s->t) * v->h + v->vh - 1) / v->vh;
                        if (rows < lines) lines = (int)rows;
                    }
                    work.writes += lines * (cols < v->w ? cols : v->w);
                    work.edges += lines * (s->type == 2 ? s->n / 2 : 1);
                    continue;
                }
                if (first < start) first = start;
                if (end > stop) end = stop;
                if (first >= end) continue;
                const pn_ink *a = ink_at(p,s->ink);
                // Only pair adjacent translucent rectangles in the same
                // translation group. Both have already paid the full work
                // cost and neither can be an opaque row cutoff.
                const pn_ink *second = NULL;
                if (!s->type && a->alpha < 255 && k+1 < g->end) {
                    const shape *next = shape_at(p,k+1);
                    if (!next->type && next->l == s->l && next->r == s->r &&
                        next->t == s->t && next->b == s->b && ink_at(p,next->ink)->alpha < 255) {
                        second = ink_at(p,next->ink);
                        ++k;
                    }
                }
                int color = a->a;
                if (a->c >= 0) {
                    if (last_ink != a) {
                        last_ink = a;
                        last_value = phase_color(p,v,a);
                    }
                    color = last_value;
                }
                if (s->type == 2 && end-first>1) {
                    int edges[64];
                    uint8_t active[64];
                    int top=mirror?v->h-end:first, height=end-first;
                    uint8_t *base=out->rgba+(top-v->top)*out->stride;
                    size_t length=(height-1)*out->stride+v->w*4;
                    pn_polygon(base,length,s->vertices,s->n,active,64,edges,64,
                               v->rows+first,height,v->origins+first,height,
                               v->cover+top,height,v->flat+top,height,v->clip,2*v->strips,
                               out->stride,v->w*4,order,mirror,dx,dy,v->vw,
                               color,a->alpha,a->b,a->y0,a->c<0?a->y1:a->y0);
                    continue;
                }
                int upper = second ? phase_color(p,v,second) : 0;
                for (int j = first; j < end; j++)
                    if (order >= v->cover[mirror ? v->h-1-j : j])
                        row(p, v, out, s, j, dx, dy, mirror, color, second, upper);
            }
        }
    }
    return work;
}
static pp_result estimate(const pp_panorama *p, const pp_request *q, pp_panorama_work *work, int playback) {
    view v;
    if (!work || !setup(p, q, &v))
        return PP_INVALID;
    if ((unsigned)(v.w * v.h) > p->max_output)
        return PP_LIMIT;
    *work = walk(p, &v, NULL, playback, NULL, NULL);
    return work->writes > WRITES || work->edges > EDGES ? PP_LIMIT : PP_OK;
}
pp_result pp_panorama_estimate(const pp_panorama *p, const pp_request *q, pp_panorama_work *work) {
    return estimate(p, q, work, 0);
}
pp_result pp_panorama_playback(const pp_panorama *p, const pp_request *q, pp_panorama_work *work) {
    return estimate(p, q, work, 1);
}
pp_result pp_panorama_render(const pp_panorama *p, const pp_request *q,
                             const pp_panorama_work *limit, const pp_target *out) {
    view v;
    if (!setup(p, q, &v) || !out || !out->rgba || !pp_target_fits(out, v.w, v.h))
        return PP_INVALID;
    if ((unsigned)(v.w * v.h) > p->max_output)
        return PP_LIMIT;
    pp_panorama_work cost = walk(p, &v, NULL, 0, NULL, NULL);
    if (cost.writes > WRITES || cost.edges > EDGES ||
        (limit && (cost.writes > limit->writes || cost.edges > limit->edges)))
        return PP_LIMIT;
    for (int i = 0; i < v.h; i++)
        v.flat[i] = v.cover[i] ? 0 : pn_paint(out->rgba + out->stride * i, v.w * 4, 0, v.w, 0, 255, 0, 0, 0);
    walk(p, &v, out, 0, NULL, NULL);
    return PP_OK;
}

// A retained destination only needs a strip of newly composed pixels.
// Keep strips aligned to damage cells and bound scratch at one MiB.
pp_result pp_internal_pan_patch(const pp_panorama *p, const pp_request *q,
                                uint32_t **scratch, size_t *capacity,
                                uint32_t *prior, size_t length, uint32_t *cells,
                                size_t count, int reset, pp_panorama_state *state) {
    view v;
    if (!setup(p, q, &v) || length != (size_t)v.w*v.h ||
        count != (size_t)((v.w+7)/8)*((v.h+7)/8)) return PP_INVALID;
    if (reset) {
        pp_target output = {(uint8_t *)prior, length*4, v.w*4};
        pp_result rc = pp_panorama_render(p,q,NULL,&output);
        if (rc == PP_OK) {
            for (size_t i = 0; i < count; i++) cells[i] = 1;
            remember(state,q,&v,p->clocks,v.h);
        }
        return rc;
    }
    if (length > p->max_output) return PP_LIMIT;
    // At most 40,000 words for intervals, leaving >=64 aligned rows
    // even at 3440 pixels. Mirror ranges use only the pre-water groups.
    int reflected = p->line && p->split ? group_at(p,p->split-1)->end : 0;
    int ranges = p->items + reflected;
    // Place the projection before the strip so resizing the strip
    // cannot relocate a live cache entry. A zero width denotes cold.
    uint32_t camera[]={v.w,v.h,v.x,v.y,v.vw,v.vh};
    int header=6+p->clocks;
    int rows = min_i(v.h, ((262144 - ranges - header) / v.w) & ~7);
    size_t words = (size_t)v.w * rows + ranges + header;
    if (words > *capacity) {
        free(*scratch);
        *capacity = 0;
        *scratch = malloc(words*4);
        if (!*scratch) return PP_NOMEM;
        *capacity = words;
        (*scratch)[0]=0;
    }
    uint32_t *key=*scratch,*intervals=key+header,*pixels_base=intervals+ranges;
    if (key[0] && !memcmp(key,camera,sizeof camera)) v.cached_steps=key+6;
    damage changed = {.old=state};
    int reuse = state && state->camera.x == q->world.x && state->camera.y == q->world.y &&
                state->camera.width == q->world.width && state->camera.height == q->world.height;
    if (reuse)
        for (int i=0; i<p->clocks; i++)
            if (state->steps[i] >= (uint32_t)p->period[i]) return PP_INVALID;
    pp_panorama_work cost = walk(p, &v, NULL, 0, intervals, reuse ? &changed : NULL);
    // Preflight visits every interval, even when the resulting work
    // exceeds admission limits. Never pair old keys with new ranges.
    memcpy(key,camera,sizeof camera);
    for(int i=0;i<p->clocks;i++)key[6+i]=v.step[i];
    if (cost.writes > WRITES || cost.edges > EDGES) return PP_LIMIT;
    pp_target output = {(uint8_t *)pixels_base, (size_t)v.w*rows*4, v.w*4};
    size_t pitch = (v.w+7)/8;
    if (reuse) {
        if (!pn_damage_bands(changed.rows,v.h,v.y,v.vh,p->line,p->pitch,
                             p->line ? state->steps[p->tide] : 0,
                             p->line ? v.step[p->tide] : 0,
                             p->line ? p->period[p->tide] : 1,p->amp)) return PP_INTERNAL;
        if (!changed.wide) {
            v.strips = pn_strips(changed.columns,pitch+1,v.w,v.clip,4);
            if (!v.strips) return PP_INTERNAL;
            if (v.strips == 1 && !v.clip[0] && v.clip[1] == (unsigned)v.w) v.strips = 0;
        }
        memset(cells,0,count*sizeof *cells);
    }
    int drawn = 0;
    for (int base = 0; base < v.h; base += rows) {
        v.top = base;
        v.bottom = min_i(v.h, base + rows);
        if (reuse) {
            while (v.top < v.bottom && !changed.rows[v.top/8]) v.top += 8;
            if (v.top >= v.bottom) continue;
            while (!changed.rows[(v.bottom-1)/8]) v.bottom = (v.bottom-1) & ~7;
        }
        drawn += v.bottom-v.top;
        int height = v.bottom - v.top;
        for (int j = v.top; j < v.bottom; ++j) {
            v.flat[j] = 0;
            if (v.cover[j]) continue;
            if (!v.strips)
                v.flat[j] = pn_paint(output.rgba + output.stride*(j-v.top),v.w*4,0,v.w,0,255,0,0,0);
            else
                for (int k=0; k<v.strips; k++)
                    v.flat[j] = pn_paint(output.rgba + output.stride*(j-v.top), v.w*4,
                                         v.clip[2*k],v.clip[2*k+1],0,255,0,0,0);
        }
        walk(p, &v, &output, 0, intervals, NULL);
        size_t pixels = v.w * height;
        if (v.strips) {
            // The gap in scratch is intentionally uninitialized.
            for (int k=0; k<v.strips; k++)
                if (!pn_strip_delta(pixels_base,pixels,prior+v.top*v.w,pixels,
                                    cells+(v.top/8)*pitch,pitch*((height+7)/8),
                                    v.w,height,v.clip[2*k],v.clip[2*k+1])) return PP_INTERNAL;
        } else if (!program_delta(pixels_base,pixels,v.w,height,prior+v.top*v.w,pixels,v.w,height,
                           cells+(v.top/8)*pitch,pitch*((height+7)/8),0)) return PP_INTERNAL;
    }
    remember(state,q,&v,p->clocks,drawn);
    return PP_OK;
}

pp_result pp_panorama_next(const pp_panorama *p, const pp_request *q, uint64_t *delta) {
    view v;
    if (!delta || !setup(p, q, &v))
        return PP_INVALID;
    if ((unsigned)(v.w * v.h) > p->max_output)
        return PP_LIMIT;
    int wait = PERIOD_MAX + 1;
    unsigned char paints[PAINTS] = {0}, paths[GROUPS] = {0};
    for (int reverse = 0; reverse <= (p->line != 0); reverse++) {
        project(p, &v, reverse, 0);
        int reach = reverse ? (3 * p->amp + 1) / 2 : 0;
        for (int i = 0; i < (reverse ? p->split : p->groups); i++) {
            const group *g = group_at(p,i);
            for (int j = g->first; j < g->end; j++) {
                if (!(j%RUN) && j+RUN<=g->end &&
                    outside(&p->runs[j/RUN],&v,reach,g->minx,g->maxx,g->miny,g->maxy)) {
                    j+=RUN-1;
                    continue;
                }
                const shape *s = shape_at(p,j);
                if (lower(&v, s->t + g->miny) == lower(&v, s->b + g->maxy))
                    continue;
                int l = s->l + g->minx - v.x - reach, r = s->r + g->maxx - v.x + reach;
                if (pn_column(l, v.vw, v.w) >= pn_column(r, v.vw, v.w))
                    continue;
                if (reverse && p->amp && !v.held[p->tide]) {
                    *delta = q->sample == UINT64_MAX ? 0 : 1;
                    return PP_OK;
                }
                paths[i] = 1;
                paints[s->ink] = 1;
            }
        }
    }
    for (int i = 0; wait > 1 && i < p->groups; i++) {
        const group *g = group_at(p,i);
        int c = g->c;
        if (!paths[i] || c < 0 || v.held[c] || (g->minx == g->maxx && g->miny == g->maxy))
            continue;
        int n = p->period[c], count = g->n / 2, u = (v.step[c] + g->offset) % n * count;
        const int *z = g->path;
        int a = 2 * (u / n), b = (a + 2) % g->n;
        wait = min_i(wait, pn_path_wait(z[b] - z[a], z[b + 1] - z[a + 1], u % n, n, count));
    }
    for (int i = 0; wait > 1 && i < p->inks; i++) {
        const pn_ink *a = ink_at(p,i);
        int c = a->c;
        if (!paints[i] || c < 0 || v.held[c] || a->a == a->b)
            continue;
        int n = p->period[c];
        wait = min_i(wait, pn_color_wait(a->a, a->b, (v.step[c] + a->offset) % n, n));
    }
    *delta = wait > PERIOD_MAX || (uint64_t)wait > UINT64_MAX - q->sample ? 0 : wait;
    return PP_OK;
}

const char *pp_panorama_title(const pp_panorama *p) { return p ? p->title : NULL; }
