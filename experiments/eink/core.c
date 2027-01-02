#include "core.h"

#define DAY 86400u

static uint32_t luma(uint32_t c) { return (299*(c&255) + 587*((c>>8)&255) + 114*((c>>16)&255) + 500)/1000; }

/* For one ink: the pair of panel colours and the mix (in sixteenths) that comes
 * closest, with a small penalty for mixing colours that are far apart. */
static void dither(const pp_panel *q, const int32_t c[3], uint8_t lut[16]) {
    static const uint8_t bayer[16] = {0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5};
    int32_t best = INT32_MAX; int a = 0, b = 0, m = 0;
    for (int i = 0; i < q->colours; i++)
        for (int j = i; j < q->colours; j++)
            for (int k = 0; k <= 16; k++) {
                int32_t err = 0, far = 0;
                static const int32_t weight[3] = {3,6,1};
                for (int n = 0; n < 3; n++) {
                    int32_t d = 16*c[n] - (q->rgb[i][n]*(16-k) + q->rgb[j][n]*k);
                    int32_t s = q->rgb[i][n] - q->rgb[j][n];
                    err += weight[n]*d*d;
                    far += weight[n]*s*s;
                }
                err += k*(16-k)*far/8;
                if (err < best) { best = err; a = i; b = j; m = k; }
            }
    for (int n = 0; n < 16; n++) lut[n] = (uint8_t)(bayer[n] < m ? b : a);
}

int pp_open(pp_core *p, const uint32_t *d, size_t count, const pp_panel *panel, const pp_clock *clocks) {
    if (count < 8 || (d[0] != 0x3142464cu && d[0] != 0x3242464cu)) return -1;
    p->data = d; p->panel = *panel;
    p->w = d[1]; p->h = d[2]; p->hz = d[3]; p->clocks = d[4]; p->layers = d[5];
    p->stride = d[0] == 0x3142464cu ? 1720 : p->w;
    if (!p->w || p->w > PP_MAX_W || !p->h || !p->hz || p->clocks > 64 || !p->layers || p->layers > 64 || d[6] > 64) return -1;
    if (!panel->interval || !panel->xalign || !panel->yalign || panel->colours < 2 || panel->colours > 8 ||
        !panel->max_rects || panel->max_rects > PP_MAX_RECTS ||
        panel->width > PP_MAX_PANEL || panel->width < p->w || panel->height < p->h) return -1;
    p->scale = panel->width/p->w;
    if (panel->height/p->h < p->scale) p->scale = panel->height/p->h;
    p->left = (panel->width - p->scale*p->w)/2;
    p->top = (panel->height - p->scale*p->h)/2;
    size_t at = 8 + 3*(size_t)p->clocks + 54*(size_t)d[6];
    for (uint32_t c = 0; c < p->clocks; c++) {
        if (at > count || !d[8+3*c] || d[9+3*c] >= d[8+3*c]) return -1;
        p->clock[c] = clocks[c];
        if (clocks[c].mode == PP_STRETCH && !clocks[c].value) return -1;
    }
    for (uint32_t i = 0; i < p->layers; i++) {
        if (at + 4 > count) return -1;
        uint32_t clock = d[at+1], poses = d[at+2];
        if (!poses || poses > 4096 || (clock >= p->clocks && (clock != 64 || poses != 1)) || at + 4 + poses > count) return -1;
        p->layer[i] = (uint32_t)at;
        size_t run = at + 4 + poses;
        for (uint32_t n = 0; n <= poses; n++) {
            uint32_t end = d[at+3+n];
            if (end < run || end > count || (end - run)%2) return -1;
            run = end;
        }
        at = run;
    }
    uint32_t lo = 255, hi = 0;
    for (uint32_t i = 0; i <= p->layers; i++) {
        uint32_t y = luma(i ? d[p->layer[i-1]] : d[7]);
        if (y < lo) lo = y;
        if (y > hi) hi = y;
    }
    for (uint32_t i = 0; i <= p->layers; i++) {
        uint32_t ink = i ? d[p->layer[i-1]] : d[7];
        int32_t c[3] = {(int32_t)(ink&255), (int32_t)((ink>>8)&255), (int32_t)((ink>>16)&255)};
        if (panel->gray) {
            uint32_t y = luma(ink);
            if (hi > lo) y = (y - lo)*255/(hi - lo);
            c[0] = c[1] = c[2] = (int32_t)y;
        }
        dither(panel, c, p->lut[i]);
    }
    return 0;
}

static uint64_t turn_of(const pp_core *p, uint32_t c) {
    uint32_t mod = p->data[8+3*c], a = mod, b = p->data[9+3*c];
    while (b) { uint32_t t = a%b; a = b; b = t; }
    return mod/a;
}

/* The sample number a clock shows at grid time g: the whole slow-panel policy. */
static uint64_t sample_at(const pp_core *p, uint32_t c, uint64_t g) {
    if (p->clock[c].mode == PP_HOLD) return p->clock[c].value;
    if (p->clock[c].mode == PP_LIVE) return g*p->hz;
    return g*turn_of(p, c)/p->clock[c].value;
}

static uint32_t phase_of(const pp_core *p, uint32_t c, uint64_t s) {
    const uint32_t *k = p->data + 8 + 3*c;
    return (uint32_t)((s%k[0]*k[1] + k[2])%k[0]);
}

static void choose(pp_core *p, uint64_t g, uint16_t *pose) {
    for (uint32_t i = 0; i < p->layers; i++) {
        const uint32_t *l = p->data + p->layer[i];
        uint32_t c = l[1];
        pose[i] = c == 64 ? 0 : (uint16_t)((uint64_t)phase_of(p, c, sample_at(p, c, g))*l[2]/p->data[8+3*c]);
    }
}

static int same_pose(const pp_core *p) {
    for (uint32_t i = 0; i < p->layers; i++) if (p->pose[0][i] != p->pose[1][i]) return 0;
    return 1;
}

/* One painting row of ink indices. Runs are sorted, so search for the first. */
static void compose(const pp_core *p, const uint16_t *pose, uint32_t y, uint8_t *row) {
    uint32_t start = y*p->stride, end = start + p->w;
    for (uint32_t x = 0; x < p->w; x++) row[x] = 0;
    for (uint32_t i = 0; i < p->layers; i++) {
        const uint32_t *l = p->data + p->layer[i];
        uint32_t lo = l[3+pose[i]], hi = l[4+pose[i]], first = 0, n = (hi - lo)/2;
        while (n) {
            uint32_t half = n/2;
            if (p->data[lo + 2*(first+half)] < start) { first += half+1; n -= half+1; } else n = half;
        }
        for (uint32_t at = lo + 2*first; at < hi && p->data[at] < end; at += 2) {
            uint32_t a = p->data[at] - start, b = p->data[at+1] - start;
            if (b > p->w) b = p->w;
            for (uint32_t x = a; x < b; x++) row[x] = (uint8_t)(i+1);
        }
    }
}

/* Panel row y from a composed painting row. Dither depends only on ink and
 * panel position, so an unchanged painting pixel cannot change on the panel. */
static void paint_row(const pp_core *p, const uint8_t *ink, uint32_t y, uint32_t x0, uint32_t x1, uint8_t *out) {
    int inside = y >= p->top && y < p->top + p->scale*p->h;
    for (uint32_t x = x0; x < x1; x++) {
        uint8_t i = inside && x >= p->left && x < p->left + p->scale*p->w ? ink[(x - p->left)/p->scale] : 0;
        *out++ = p->lut[i][(y&3)*4 + (x&3)];
    }
}

static uint32_t painting_row(const pp_core *p, uint32_t y) {
    return y >= p->top && y < p->top + p->scale*p->h ? (y - p->top)/p->scale : 0;
}

void pp_row(pp_core *p, uint64_t g, uint32_t y, uint32_t x0, uint32_t x1, uint8_t *out) {
    choose(p, g, p->pose[0]);
    compose(p, p->pose[0], painting_row(p, y), p->ink[0]);
    paint_row(p, p->ink[0], y, x0, x1, out);
}

static uint32_t area(pp_rect r) { return (uint32_t)r.w*r.h; }
static pp_rect join(pp_rect a, pp_rect b) {
    uint32_t x = a.x < b.x ? a.x : b.x, y = a.y < b.y ? a.y : b.y;
    uint32_t r = a.x+a.w > b.x+b.w ? a.x+a.w : b.x+b.w, t = a.y+a.h > b.y+b.h ? a.y+a.h : b.y+b.h;
    pp_rect j = {(uint16_t)x, (uint16_t)y, (uint16_t)(r-x), (uint16_t)(t-y)};
    return j;
}

/* Extend a rectangle that touches the segment, or start one; over the limit,
 * merge the pair that wastes least. */
static void add(pp_plan *r, pp_rect *list, int limit, uint32_t x0, uint32_t x1, uint32_t y) {
    pp_rect s = {(uint16_t)x0, (uint16_t)y, (uint16_t)(x1-x0), 1};
    for (int i = 0; i < r->count; i++)
        if ((uint32_t)list[i].y + list[i].h >= y && x0 <= (uint32_t)list[i].x + list[i].w && x1 >= list[i].x) {
            list[i] = join(list[i], s);
            return;
        }
    list[r->count++] = s;
    if (r->count <= limit) return;
    int a = 0, b = 1; int64_t best = INT64_MAX;
    for (int i = 0; i < r->count; i++)
        for (int j = i+1; j < r->count; j++) {
            int64_t waste = (int64_t)area(join(list[i], list[j])) - area(list[i]) - area(list[j]);
            if (waste < best) { best = waste; a = i; b = j; }
        }
    list[a] = join(list[a], list[b]);
    for (int i = b; i+1 < r->count; i++) list[i] = list[i+1];
    r->count--;
}

/* Compare the panel at two grid times, row by row. With a plan, collect the
 * changed rectangles; without one, stop at the first difference. */
static int differs(pp_core *p, uint64_t before, uint64_t after, pp_plan *plan) {
    pp_rect list[PP_MAX_RECTS+1];
    const pp_panel *q = &p->panel;
    int found = 0;
    choose(p, before, p->pose[0]);
    choose(p, after, p->pose[1]);
    if (same_pose(p)) return 0;
    uint32_t composed = UINT32_MAX; int changed = 0;
    for (uint32_t y = p->top; y < p->top + p->scale*p->h; y++) {
        uint32_t row = painting_row(p, y);
        if (row != composed) {
            compose(p, p->pose[0], row, p->ink[0]);
            compose(p, p->pose[1], row, p->ink[1]);
            composed = row; changed = 0;
            for (uint32_t x = 0; x < p->w; x++) if (p->ink[0][x] != p->ink[1][x]) { changed = 1; break; }
        }
        if (!changed) continue;
        paint_row(p, p->ink[0], y, 0, q->width, p->out[0]);
        paint_row(p, p->ink[1], y, 0, q->width, p->out[1]);
        int64_t open = -1;
        for (uint32_t x = 0; x < q->width; x += q->xalign) {
            int dirty = 0;
            for (uint32_t i = x; i < x + q->xalign && i < q->width; i++) if (p->out[0][i] != p->out[1][i]) { dirty = 1; break; }
            if (dirty) { found = 1; if (!plan) return 1; if (open < 0) open = x; }
            else if (open >= 0) { add(plan, list, q->max_rects, (uint32_t)open, x, y); open = -1; }
        }
        if (open >= 0) add(plan, list, q->max_rects, (uint32_t)open, q->width, y);
    }
    if (plan) for (int i = 0; i < plan->count; i++) {
        pp_rect r = list[i];
        uint32_t y0 = r.y/q->yalign*q->yalign, y1 = (r.y + r.h + q->yalign - 1)/q->yalign*q->yalign;
        if (y1 > q->height) y1 = q->height;
        r.y = (uint16_t)y0; r.h = (uint16_t)(y1 - y0);
        plan->rect[i] = r;
    }
    return found;
}

/* Samples until a clock leaves [lo,hi); mirrors edge_wait in the player. */
static uint64_t edge_wait(uint64_t n, uint64_t d, uint64_t step, uint64_t lo, uint64_t hi) {
    if (!step) return 0;
    int inside = lo < hi ? n >= lo && n < hi : n >= lo || n < hi;
    if (step <= d-step) {
        uint64_t edge = inside ? hi : lo, distance = edge > n ? edge-n : edge+d-n;
        return (distance+step-1)/step;
    }
    uint64_t edge = inside ? lo : hi, distance = n >= edge ? n-edge : n+d-edge;
    return distance/(d-step)+1;
}

/* The first grid time after g at which any layer may hold another pose. */
static uint64_t pose_change(const pp_core *p, uint64_t g) {
    uint64_t next = UINT64_MAX, interval = p->panel.interval;
    for (uint32_t i = 0; i < p->layers; i++) {
        const uint32_t *l = p->data + p->layer[i];
        uint32_t c = l[1], poses = l[2];
        if (poses == 1 || p->clock[c].mode == PP_HOLD) continue;
        uint64_t mod = p->data[8+3*c], s = sample_at(p, c, g), n = phase_of(p, c, s);
        uint64_t slot = n*poses/mod;
        uint64_t gap = edge_wait(n, mod, p->data[9+3*c], (slot*mod+poses-1)/poses, ((slot+1)*mod+poses-1)/poses);
        if (!gap) continue;
        uint64_t t = p->clock[c].mode == PP_LIVE ? (s+gap+p->hz-1)/p->hz
                   : ((s+gap)*p->clock[c].value + turn_of(p, c) - 1)/turn_of(p, c);
        t = (t+interval-1)/interval*interval;
        if (t <= g) t = g + interval;
        if (t < next) next = t;
    }
    return next;
}

static uint64_t daily(const pp_core *p, uint64_t g) {
    uint64_t interval = p->panel.interval;
    return ((g/DAY+1)*DAY + interval - 1)/interval*interval;
}

/* The next grid time with something to do: a visible change, or the daily refresh. */
static uint64_t next_refresh(pp_core *p, uint64_t g) {
    uint64_t limit = daily(p, g), at = g;
    for (;;) {
        at = pose_change(p, at);
        if (at >= limit) return limit;
        if (differs(p, g, at, 0)) return at;
    }
}

/* Full on the first refresh of each block of grid points, and once a day. Both
 * follow from the time alone, so no refresh counter has to survive sleep. */
static int full_at(pp_core *p, uint64_t g) {
    uint64_t interval = p->panel.interval, span = interval*p->panel.block;
    if (!p->panel.block || g/DAY != (g-interval)/DAY) return 1;
    for (uint64_t at = (g/span*span + interval - 1)/interval*interval; at < g; at += interval)
        if (at/DAY != (at-interval)/DAY || differs(p, at-interval, at, 0)) return 0;
    return 1;
}

void pp_update(pp_core *p, uint64_t now, uint64_t shown, uint64_t expect, pp_plan *plan) {
    uint64_t g = now/p->panel.interval*p->panel.interval;
    plan->grid = g;
    plan->count = 0;
    /* Late, early, reset or unknown: the panel gets a full refresh. */
    plan->full = !shown || shown >= g || expect != g || full_at(p, g);
    if (plan->full) {
        pp_rect whole = {0, 0, p->panel.width, p->panel.height};
        plan->rect[0] = whole;
        plan->count = 1;
    } else differs(p, shown, g, plan);
    plan->next = next_refresh(p, g);
}
