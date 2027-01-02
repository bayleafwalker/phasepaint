// Differential test of two builds of libphasepaint: the same calls on the same
// bytes, including damaged input and failed allocations, must give the same
// result codes, outputs, pixels, deadlines, work estimates and allocations.
//   check-diff OLD.so NEW.so CORPUS_DIRECTORY [mutants_per_file]
#include "panorama.h"
#include "request.h"
#include <dirent.h>
#include <dlfcn.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <zlib.h>

#define API(X) \
    X(pp_abi_version) X(pp_backup_advance) X(pp_backup_open) X(pp_close) X(pp_control) \
    X(pp_coverage_contains) X(pp_create_indexed_grid) X(pp_create_indexed_strips) \
    X(pp_create_indexed_view) X(pp_create_layer_view) X(pp_create_renderer) X(pp_describe) \
    X(pp_describe_work) X(pp_destroy_renderer) X(pp_event_name) X(pp_expand_patch) \
    X(pp_fit_indexed_grid) X(pp_fit_indexed_strips) X(pp_fit_playback) X(pp_gallery_acquire) \
    X(pp_gallery_attach) X(pp_gallery_clear) X(pp_gallery_create) X(pp_gallery_destroy) \
    X(pp_gallery_detach) X(pp_gallery_draw) X(pp_gallery_mark_advance) X(pp_gallery_mark_find) \
    X(pp_gallery_measure) X(pp_gallery_open_edition) X(pp_gallery_preflight) \
    X(pp_gallery_release) X(pp_gallery_replace) X(pp_indexed_work) X(pp_ink) X(pp_next_change) \
    X(pp_next_filtered) X(pp_next_visual_change) X(pp_open) X(pp_open_bounded) \
    X(pp_open_edition) X(pp_open_media) X(pp_open_take) X(pp_panorama_clock) \
    X(pp_panorama_close) X(pp_panorama_contains) X(pp_panorama_coverage) \
    X(pp_panorama_describe) X(pp_panorama_estimate) X(pp_panorama_next) X(pp_panorama_open) \
    X(pp_panorama_open_limited) X(pp_panorama_playback) X(pp_panorama_render) \
    X(pp_panorama_title) X(pp_patch) X(pp_patch_filtered) X(pp_patch_sequence) \
    X(pp_patch_view) X(pp_read_covered_region) X(pp_read_region) X(pp_render) \
    X(pp_render_filtered) X(pp_restore_request) X(pp_restore_take_mark) X(pp_save_request) \
    X(pp_save_take_mark) X(pp_scene_panorama) X(pp_set_ground) X(pp_take_at) X(pp_take_next) \
    X(pp_update_ground) X(pp_update_indexed) X(pp_update_panorama)

typedef struct {
#define FIELD(n) __typeof__(n) *n;
    API(FIELD)
#undef FIELD
} Api;

static void die(const char *message) {
    fprintf(stderr, "check-diff: %s\n", message);
    exit(2);
}

// ---------------------------------------------------------------- allocations
extern void *__libc_malloc(size_t), *__libc_calloc(size_t, size_t),
    *__libc_realloc(void *, size_t);
extern void __libc_free(void *);
static int armed;
static uint64_t calls, fail_at, trace;
static int failed;
static int64_t live;

static int admit(size_t n) {
    calls++;
    trace = (trace ^ n) * 0x100000001b3ull;
    if (calls == fail_at) { failed = 1; return 0; }
    return 1;
}
void *malloc(size_t n) {
    if (armed && !admit(n)) return NULL;
    void *p = __libc_malloc(n);
    if (armed && p) live++;
    return p;
}
void *calloc(size_t n, size_t m) {
    if (armed && !admit(n * m)) return NULL;
    void *p = __libc_calloc(n, m);
    if (armed && p) live++;
    return p;
}
// The C library ordered region shapes with qsort, and glibc's takes a scratch
// buffer of its own. That allocation is not the library's, so sort without one.
void qsort(void *base, size_t n, size_t size, int (*order)(const void *, const void *)) {
    unsigned char *a = base, *held = __libc_malloc(size);
    if (!held) die("qsort");
    for (size_t gap = n / 2; gap; gap /= 2)
        for (size_t i = gap; i < n; i++) {
            memcpy(held, a + i * size, size);
            size_t j = i;
            for (; j >= gap && order(a + (j - gap) * size, held) > 0; j -= gap)
                memcpy(a + j * size, a + (j - gap) * size, size);
            memcpy(a + j * size, held, size);
        }
    __libc_free(held);
}
void *realloc(void *old, size_t n) {
    if (armed && !admit(n)) return NULL;
    void *p = __libc_realloc(old, n);
    if (armed && p && !old) live++;
    return p;
}
void free(void *p) {
    if (armed && p) live--;
    __libc_free(p);
}

// ---------------------------------------------------------------- transcript
typedef struct { uint64_t value; const char *what; } Record;
static Record *records;
static size_t record_count, record_room;
static uint64_t observations, calls_made;

static uint64_t hash(const void *data, size_t n) {
    const uint8_t *b = data;
    uint64_t h = 0xcbf29ce484222325ull ^ n;
    size_t i = 0;
    for (; i + 8 <= n; i += 8) {
        uint64_t w;
        memcpy(&w, b + i, 8);
        h = (h ^ w) * 0x100000001b3ull;
        h ^= h >> 29;
    }
    for (; i < n; i++) h = (h ^ b[i]) * 0x100000001b3ull;
    return h;
}
static void obs(const char *what, uint64_t value) {
    if (record_count == record_room) {
        record_room = record_room ? record_room * 2 : 1 << 16;
        records = __libc_realloc(records, record_room * sizeof *records);
        if (!records) die("out of memory");
    }
    records[record_count++] = (Record){value, what};
}
static void obsb(const char *what, const void *data, size_t n) { obs(what, hash(data, n)); }

// With PP_DIFF_STATS set, count each kind of observation and how many were 0.
static struct { const char *what; uint64_t all, zero; } tally[256];
static void count_records(void) {
    for (size_t i = 0; i < record_count; i++)
        for (int k = 0; k < 256; k++) {
            if (!tally[k].what) tally[k].what = records[i].what;
            if (strcmp(tally[k].what, records[i].what)) continue;
            tally[k].all++;
            tally[k].zero += !records[i].value;
            break;
        }
}

static void begin(void) { calls = 0; failed = 0; trace = 0; calls_made++; armed = 1; }
static void end(void) { armed = 0; obs("allocations", trace); }
// A library call with its allocations traced; C(x) yields the result.
#define C(x) ({ begin(); __typeof__(x) r_ = (x); end(); r_; })
#define V(x) do { begin(); x; end(); } while (0)
#define R(what, x) obs(what, (uint64_t)C(x))
// Run the body with each of its allocations failing in turn, then none.
#define EVERY(...) \
    do { \
        for (uint64_t k_ = 1; k_ <= 4096; k_++) { \
            fail_at = k_; \
            __VA_ARGS__ \
            int hit_ = failed; \
            fail_at = 0; \
            if (!hit_) break; \
        } \
    } while (0)

// ---------------------------------------------------------------- randomness
static uint64_t state;
static uint64_t rnd(void) {
    state ^= state << 13; state ^= state >> 7; state ^= state << 17;
    return state;
}
static uint32_t below(uint32_t n) { return n ? rnd() % n : 0; }
static int one_in(uint32_t n) { return below(n) == 0; }

// ---------------------------------------------------------------- files
typedef struct { char name[96]; uint8_t *data; size_t size; } File;
static File files[256];
static int file_count;

static const File *find(const char *name) {
    for (int i = 0; i < file_count; i++)
        if (!strcmp(files[i].name, name)) return &files[i];
    return NULL;
}
static int ends(const char *name, const char *suffix) {
    size_t a = strlen(name), b = strlen(suffix);
    return a >= b && !strcmp(name + a - b, suffix);
}
static int by_name(const void *a, const void *b) {
    return strcmp(((const File *)a)->name, ((const File *)b)->name);
}
static void load(const char *directory) {
    DIR *d = opendir(directory);
    if (!d) die("cannot read the corpus");
    for (struct dirent *e; (e = readdir(d));) {
        if (e->d_name[0] == '.') continue;
        char path[4096];
        snprintf(path, sizeof path, "%s/%s", directory, e->d_name);
        FILE *f = fopen(path, "rb");
        if (!f || file_count == 256 || fseek(f, 0, SEEK_END)) die("cannot read a corpus file");
        File *file = &files[file_count++];
        snprintf(file->name, sizeof file->name, "%s", e->d_name);
        file->size = ftell(f);
        rewind(f);
        file->data = malloc(file->size + 1);
        if (fread(file->data, 1, file->size, f) != file->size) die("short read");
        fclose(f);
    }
    closedir(d);
    qsort(files, file_count, sizeof *files, by_name);
}

// ---------------------------------------------------------------- damage
enum { ROOM = 12 << 20 };
typedef struct { uint8_t *data; size_t size; } Bytes;

static uint32_t get(const uint8_t *p) {
    return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24;
}
static void put(uint8_t *p, uint32_t v) {
    for (int i = 0; i < 4; i++) p[i] = v >> (8 * i);
}
static Bytes copy(const uint8_t *data, size_t size) {
    Bytes b = {malloc(ROOM), size};
    if (!b.data || size > ROOM) die("input too large");
    memcpy(b.data, data, size);
    return b;
}
static size_t place(size_t n) {
    if (!n) return 0;
    switch (below(4)) {
    case 0: return below(n < 64 ? n : 64);
    case 1: return below(n < 1024 ? n : 1024);
    case 2: return n - 1 - below(n < 64 ? n : 64);
    default: return below(n);
    }
}
static void scramble(Bytes *b) {
    for (int edit = 1 + below(one_in(3) ? 4 : 1); edit; edit--) {
        size_t n = b->size, at = place(n);
        switch (below(8)) {
        case 0: if (n) b->data[at] ^= 1 << below(8); break;
        case 1: if (n) b->data[at] = rnd(); break;
        case 2:
            if (n >= 4) {
                at &= ~(size_t)3;
                if (at + 4 > n) at = n - 4;
                uint32_t old = get(b->data + at);
                uint32_t values[] = {0, 1, 2, 0xffffffff, 0x7fffffff, 0x80000000, n, n - 1,
                                     old + 1, old - 1, old * 2, 1 << 20, (1 << 20) + 1, 65537};
                put(b->data + at, values[below(sizeof values / sizeof *values)]);
            }
            break;
        case 3: b->size = one_in(2) ? at : n - (n ? 1 : 0); break;
        case 4:
            for (int i = 1 + below(16); i && b->size < ROOM; i--) b->data[b->size++] = rnd();
            break;
        case 5: { // change a digit or punctuation, for the JSON forms
            for (size_t i = at; i < n && i < at + 200; i++)
                if (b->data[i] >= '0' && b->data[i] <= '9') {
                    b->data[i] = "0123456789-9"[below(12)];
                    break;
                }
            break;
        }
        case 6: {
            size_t len = 1 + below(12);
            if (at + len < n) { memmove(b->data + at, b->data + at + len, n - at - len); b->size -= len; }
            break;
        }
        default: {
            size_t len = 1 + below(12);
            if (at + len <= n && n + len < ROOM) {
                memmove(b->data + at + len, b->data + at, n - at);
                b->size += len;
            }
        }
        }
    }
}
static int gunzip(const uint8_t *data, size_t size, Bytes *out) {
    z_stream z = {.next_in = (uint8_t *)data, .avail_in = size, .next_out = out->data,
                  .avail_out = ROOM};
    if (inflateInit2(&z, 31) != Z_OK) return 0;
    int rc = inflate(&z, Z_FINISH);
    out->size = z.total_out;
    inflateEnd(&z);
    return rc == Z_STREAM_END;
}
static void gzip(Bytes *b) {
    Bytes out = {malloc(ROOM), 0};
    z_stream z = {.next_in = b->data, .avail_in = b->size, .next_out = out.data, .avail_out = ROOM};
    if (deflateInit2(&z, 1, Z_DEFLATED, 31, 8, Z_DEFAULT_STRATEGY) != Z_OK) die("deflate");
    deflate(&z, Z_FINISH);
    out.size = z.total_out;
    deflateEnd(&z);
    free(b->data);
    *b = out;
}
static void seal(uint8_t *data, size_t size) {
    if (size >= 4) put(data + size - 4, crc32(0, data, size - 4));
}
// Damage a painting at some depth, keeping the outer framing consistent.
static void damage_media(Bytes *b, int depth) {
    if (b->size >= 48 && !memcmp(b->data, "PP01", 4) && depth < 3 && below(5)) {
        size_t meta = get(b->data + 24), data = get(b->data + 40);
        if (meta <= b->size - 48 && data <= b->size - 48 - meta) {
            Bytes m = copy(b->data + 48, meta), d = copy(b->data + 48 + meta, data);
            if (one_in(3)) scramble(&m); else damage_media(&d, depth + 1);
            b->size = 48 + m.size + d.size;
            memcpy(b->data + 48, m.data, m.size);
            memcpy(b->data + 48 + m.size, d.data, d.size);
            put(b->data + 4, b->size);
            put(b->data + 24, m.size);
            put(b->data + 28, crc32(0, m.data, m.size));
            put(b->data + 36, 48 + m.size);
            put(b->data + 40, d.size);
            put(b->data + 44, crc32(0, d.data, d.size));
            free(m.data);
            free(d.data);
            if (one_in(10)) scramble(b);
            return;
        }
    }
    if (b->size > 18 && b->data[0] == 31 && b->data[1] == 139 && below(5)) {
        Bytes inner = {malloc(ROOM), 0};
        if (gunzip(b->data, b->size, &inner)) {
            damage_media(&inner, depth + 1);
            gzip(&inner);
            if (one_in(8)) scramble(&inner);
            free(b->data);
            *b = inner;
            return;
        }
        free(inner.data);
    }
    scramble(b);
}
static void damage_region(Bytes *b) {
    if (b->size >= 16 && !memcmp(b->data, "PI01", 4) && below(4)) {
        size_t n = get(b->data + 4);
        if (n <= b->size - 16) {
            Bytes dir = {malloc(ROOM), 0};
            int packed = gunzip(b->data + 16, n, &dir);
            if (!packed) { memcpy(dir.data, b->data + 16, n); dir.size = n; }
            scramble(&dir);
            uint32_t decoded = dir.size;
            if (packed) gzip(&dir);
            Bytes out = copy(b->data, 16);
            if (16 + dir.size + (b->size - 16 - n) <= ROOM) {
                memcpy(out.data + 16, dir.data, dir.size);
                memcpy(out.data + 16 + dir.size, b->data + 16 + n, b->size - 16 - n);
                out.size = b->size - n + dir.size;
                put(out.data + 4, dir.size);
                put(out.data + 8, decoded);
                put(out.data + 12, crc32(0, dir.data, dir.size));
            }
            free(dir.data);
            free(b->data);
            *b = out;
            return;
        }
    }
    scramble(b);
    if (one_in(2) && b->size >= 16) {
        size_t n = get(b->data + 4);
        if (n <= b->size - 16) put(b->data + 12, crc32(0, b->data + 16, n));
    }
}
// Recompute the checksums of a stored ZIP.
static void seal_zip(Bytes *b) {
    uint8_t *d = b->data;
    for (size_t at = 0; at + 30 <= b->size; at++) {
        if (memcmp(d + at, "PK\3\4", 4)) continue;
        size_t size = get(d + at + 18), name = d[at + 26] | d[at + 27] << 8;
        if (30 + name > b->size - at || size > b->size - at - 30 - name) continue;
        uint32_t sum = crc32(0, d + at + 30 + name, size);
        put(d + at + 14, sum);
        for (size_t c = at + 30 + name + size; c + 46 + name <= b->size; c++)
            if (!memcmp(d + c, "PK\1\2", 4) && !memcmp(d + c + 46, d + at + 30, name)) {
                put(d + c + 16, sum);
                break;
            }
    }
}

// ---------------------------------------------------------------- requests
static pp_phase holds[70];

static uint64_t sample(uint32_t hz) {
    uint64_t picks[] = {0, 1, hz ? hz - 1 : 0, hz, 97, 287, 288, 719, 1000000000,
                        UINT64_MAX - 1, UINT64_MAX, rnd(), rnd() % 100000};
    return picks[below(sizeof picks / sizeof *picks)];
}
static pp_phase phase(void) {
    uint32_t d = one_in(3) ? 1 + below(5) : one_in(8) ? UINT32_MAX : 1 + below(1000);
    pp_phase p = {below(d), d};
    if (one_in(12)) p = (pp_phase){0, 0};
    if (one_in(40)) p = (pp_phase){d, d};
    if (one_in(40)) p = (pp_phase){1, 0};
    return p;
}
static pp_request any_request(const pp_scene_info *info) {
    uint32_t w = info->width ? info->width : 64, h = info->height ? info->height : 64;
    pp_request q = {.sample = sample(info->hz), .world = {0, 0, w, h}};
    if (one_in(2)) {
        q.world.x = below(w);
        q.world.y = below(h);
        q.world.width = 1 + below(w - q.world.x);
        q.world.height = 1 + below(h - q.world.y);
    }
    if (one_in(25)) q.world.width = one_in(2) ? 0 : w + 1 + below(9);
    if (one_in(30)) q.world.x = one_in(2) ? UINT64_MAX : w;
    if (w <= 200 && h <= 200 && one_in(3)) {
        q.output_width = q.world.width;
        q.output_height = q.world.height;
    } else {
        q.output_width = 1 + below(one_in(6) ? 400 : 128);
        q.output_height = 1 + below(one_in(6) ? 240 : 80);
    }
    if (one_in(30)) q.output_width = one_in(2) ? 0 : 100000;
    if (one_in(40)) q.output_height = UINT32_MAX;
    if (one_in(2)) {
        uint32_t most = info->clocks < 64 ? info->clocks : 64;
        q.phase_count = most ? 1 + below(most) : 0;
        if (one_in(20)) q.phase_count = most + 1 + below(3);
        for (int i = 0; i < 70; i++) holds[i] = phase();
        if (one_in(20))
            for (int i = 0; i < 70; i++) holds[i] = (pp_phase){below(3), 3};
        q.phases = holds;
        if (one_in(40)) q.phases = NULL;
    }
    return q;
}
static pp_work any_work(const pp_work *bound) {
    pp_work w = {UINT64_MAX, UINT64_MAX, UINT64_MAX, UINT64_MAX};
    uint64_t *field[] = {&w.max_spans, &w.max_source_writes, &w.max_wake_edges, &w.max_wake_spans};
    const uint64_t exact[] = {bound->max_spans, bound->max_source_writes, bound->max_wake_edges,
                              bound->max_wake_spans};
    if (!one_in(3)) {
        int i = below(4);
        *field[i] = one_in(3) ? 0 : exact[i] - (one_in(2) && exact[i]);
    }
    return w;
}
static void obs_request(const pp_request *q) {
    uint64_t v[] = {q->sample, q->world.x, q->world.y, q->world.width, q->world.height,
                    q->output_width, q->output_height, q->phase_count};
    obsb("request", v, sizeof v);
}
static void obs_work(const pp_work *w) { obsb("work", w, sizeof *w); }
static void obs_plan(const pp_gallery_plan *p) {
    uint64_t v[] = {p->width, p->height, p->passes, p->scratch_bytes, p->output_bytes,
                    p->additional_bytes, p->resident_after, p->work.max_spans,
                    p->work.max_source_writes, p->work.max_wake_edges, p->work.max_wake_spans};
    obsb("plan", v, sizeof v);
}
static void obs_media(const pp_media_info *m) {
    uint64_t v[] = {m->wire_bytes, m->decoded_bytes, m->packaged, m->compressed, m->clocks};
    obsb("media", v, sizeof v);
    obsb("format", m->format, sizeof m->format);
    obsb("title", m->title, sizeof m->title);
    obsb("names", m->names, sizeof m->names);
}
static void obs_edition(const pp_edition *e) {
    obs_media(&e->media);
    uint64_t v[] = {e->width, e->height, e->crc};
    obsb("edition", v, sizeof v);
}

// ---------------------------------------------------------------- panorama
static uint8_t pixels[2][4 << 20];
static uint32_t retained[1 << 18], cells[1 << 14], surface_copy[1 << 18];
static int side;

static pp_target target(const pp_request *q) {
    size_t w = q->output_width < 4096 ? q->output_width : 4096;
    size_t h = q->output_height < 4096 ? q->output_height : 4096;
    size_t stride = w * 4 + (one_in(4) ? 4 * below(5) : 0) + (one_in(8) ? 1 + below(3) : 0);
    size_t skew = one_in(6) ? 1 + below(3) : 0;
    size_t need = h ? stride * (h - 1) + w * 4 : 0;
    if (need > sizeof pixels[0] - 64) need = sizeof pixels[0] - 64;
    pp_target t = {pixels[side] + skew, need, stride};
    if (one_in(25)) t.capacity = need ? need - 1 : 0;
    if (one_in(30)) t.stride = w ? w * 4 - 1 : 0;
    if (one_in(50)) t.rgba = NULL;
    memset(pixels[side], 0x5a, need + 64);
    return t;
}
static void obs_pixels(const pp_request *q, const pp_target *t) {
    (void)q;
    size_t n = t->capacity + 64 <= sizeof pixels[0] ? t->capacity + 64 : sizeof pixels[0];
    obsb("pixels", pixels[side], n);
}

static void spatial(const Api *L, const pp_panorama *p) {
    if (!p) return;
    const char *title = C(L->pp_panorama_title(p));
    obs("title", title ? hash(title, strlen(title)) : 0);
    pp_rect64 cover = {7, 7, 7, 7};
    R("coverage", L->pp_panorama_coverage(p, &cover));
    obsb("covered", &cover, sizeof cover);
    R("coverage null", L->pp_panorama_coverage(p, NULL));
    pp_scene_info info;
    memset(&info, 0xa5, sizeof info);
    R("pn describe", L->pp_panorama_describe(p, &info));
    obsb("pn info", &info, sizeof info);
    for (uint32_t i = 0; i <= info.clocks && i <= 64; i++) {
        char name[49];
        uint32_t period = 7;
        memset(name, 0x5a, sizeof name);
        R("clock", L->pp_panorama_clock(p, i, name, &period));
        obsb("clock name", name, sizeof name);
        obs("period", period);
    }
    for (int i = 0; i < 6; i++) {
        pp_request q = any_request(&info);
        pp_rect64 v = q.world;
        R("contains", L->pp_panorama_contains(p, v));
        pp_panorama_work work = {7, 7};
        R("estimate", L->pp_panorama_estimate(p, &q, &work));
        obsb("estimated", &work, sizeof work);
        pp_panorama_work bound = {7, 7};
        R("playback", L->pp_panorama_playback(p, &q, &bound));
        obsb("bound", &bound, sizeof bound);
        uint64_t delta = 7;
        R("pn next", L->pp_panorama_next(p, &q, &delta));
        obs("pn delta", delta);
        pp_panorama_work budget = bound;
        if (one_in(3)) budget.writes = budget.writes ? budget.writes - 1 : 0;
        if (one_in(4)) budget.edges = budget.edges ? budget.edges - 1 : 0;
        pp_target t = target(&q);
        EVERY({
            R("pn render", L->pp_panorama_render(p, &q, one_in(3) ? NULL : &budget, &t));
        });
        obs_pixels(&q, &t);
    }
}

// ---------------------------------------------------------------- renderers
static void drive(const Api *L, const pp_scene *scene, pp_renderer *r, const pp_scene_info *info,
                  int steps) {
    pp_patch_layout layout = {0};
    pp_indexed_state indexed = {0};
    pp_panorama_state panorama = {0};
    memset(retained, 0, sizeof retained);
    pp_request q = any_request(info);
    for (int step = 0; step < steps; step++) {
        if (!one_in(3)) {
            uint64_t s = q.sample;
            pp_request next = any_request(info);
            if (one_in(2)) { q.sample = next.sample; q.phases = next.phases; q.phase_count = next.phase_count; }
            else q = next;
            if (one_in(2)) q.sample = s + below(50);
        }
        uint64_t events = 0x1234, hidden = one_in(3) ? rnd() & ((1ull << (info->clocks < 63 ? info->clocks : 63)) - 1) : 0;
        if (one_in(30)) hidden = rnd();
        size_t w = q.output_width, h = q.output_height;
        size_t length = w * h, count = ((w + 7) / 8) * ((h + 7) / 8);
        if (w > 512 || h > 512) length = count = 0;
        if (one_in(30) && length) length--;
        if (one_in(30) && count) count++;
        switch (below(12)) {
        case 0: {
            uint32_t gw = info->width, gh = info->height;
            if (gw > 1024 || gh > 1024) gw = gh = 1;
            pp_request ground = {.output_width = gw, .output_height = gh};
            pp_target t = target(&ground);
            if (t.rgba) for (size_t i = 0; i < t.capacity; i++) t.rgba[i] = i % 4 == 3 ? 255 : (i * 31 + step);
            if (t.rgba && t.capacity > 3 && one_in(10)) t.rgba[3] = 7;
            EVERY({ R("set ground", L->pp_set_ground(r, one_in(12) ? NULL : &t)); });
            break;
        }
        case 1: {
            pp_rect64 rect = {below(info->width + 1), below(info->height + 1), 1 + below(40), 1 + below(30)};
            if (one_in(3)) { rect.width = 1 + below(info->width < 60 ? info->width : 60); rect.x = 0; }
            if (rect.width > 512) rect.width = 512;
            pp_request src = {.output_width = rect.width, .output_height = rect.height};
            pp_target t = target(&src);
            if (t.rgba) for (size_t i = 0; i < t.capacity; i++) t.rgba[i] = i % 4 == 3 ? 255 : (i * 17 + step);
            if (t.rgba && t.capacity > 3 && one_in(10)) t.rgba[3] = 0;
            R("update ground", L->pp_update_ground(r, rect, &t));
            break;
        }
        case 2: case 3: {
            pp_target t = target(&q);
            uint64_t *e = one_in(5) ? NULL : &events;
            if (hidden) { EVERY({ R("filtered", L->pp_render_filtered(r, &q, &t, e, hidden)); }); }
            else { EVERY({ R("render", L->pp_render(r, &q, &t, e)); }); }
            obs_pixels(&q, &t);
            obs("events", events);
            break;
        }
        case 4: {
            const uint32_t *surface = NULL;
            uint32_t sw = info->width, sh = info->height;
            size_t cc = ((size_t)(sw + 7) / 8) * ((sh + 7) / 8);
            if (cc > sizeof cells / 4 || (uint64_t)sw * sh > 1 << 18) cc = 1;
            pp_request full = q;
            full.world = (pp_rect64){0, 0, sw, sh};
            full.output_width = sw;
            full.output_height = sh;
            if (one_in(2)) full.phase_count = 0;
            if (one_in(8)) full = q;
            if (!one_in(4)) hidden = 0;
            memset(cells, 0x33, sizeof cells);
            int rc;
            EVERY({
                rc = hidden ? C(L->pp_patch_filtered(r, &full, cells, cc, &surface, &events, hidden))
                            : C(L->pp_patch(r, &full, cells, cc, &surface, &events));
                obs("patch", rc);
            });
            obsb("patch cells", cells, cc * 4);
            obs("events", events);
            if (!rc && surface) {
                obsb("surface", surface, (size_t)sw * sh * 4);
                uint32_t ow = sw + below(20), oh = sh + below(20);
                size_t on = (size_t)ow * oh, oc = ((size_t)(ow + 7) / 8) * ((oh + 7) / 8);
                if (on <= sizeof surface_copy / 4 && oc <= sizeof cells / 4) {
                    static uint32_t damage[1 << 14];
                    memcpy(damage, cells, cc * 4);
                    memset(surface_copy, 0, on * 4);
                    memset(cells, 0x44, oc * 4);
                    R("expand", L->pp_expand_patch(surface, sw, sh, damage, cc, surface_copy, on, ow,
                                                    oh, cells, oc, !one_in(3)));
                    obsb("expanded", surface_copy, on * 4);
                    obsb("expanded cells", cells, oc * 4);
                }
            }
            break;
        }
        case 5: case 6: {
            if (length > sizeof retained / 4 || count > sizeof cells / 4) break;
            memset(cells, 0x22, count * 4);
            if (step % 2) {
                EVERY({ R("sequence", L->pp_patch_sequence(r, &q, retained, length, cells, count,
                                                          &layout, &events, hidden)); });
                obsb("layout", &layout, sizeof layout);
            } else {
                int reset = one_in(3);
                EVERY({ R("view", L->pp_patch_view(r, &q, retained, length, cells, count, reset,
                                                  &events, hidden)); });
            }
            obsb("retained", retained, length * 4);
            obsb("damage", cells, count * 4);
            obs("events", events);
            break;
        }
        case 7: {
            if (length > sizeof retained / 4 || count > sizeof cells / 4) break;
            memset(cells, 0x11, count * 4);
            EVERY({ R("update indexed", L->pp_update_indexed(r, &q, retained, length, cells, count, &indexed)); });
            obsb("indexed retained", retained, length * 4);
            obsb("indexed cells", cells, count * 4);
            obsb("indexed probes", indexed.probes, sizeof indexed.probes);
            obsb("indexed camera", &indexed.camera, sizeof indexed.camera);
            obs("indexed full", indexed.full);
            obsb("layout", &indexed.layout, sizeof indexed.layout);
            break;
        }
        case 8: {
            if (length > sizeof retained / 4 || count > sizeof cells / 4) break;
            memset(cells, 0x66, count * 4);
            EVERY({ R("update panorama", L->pp_update_panorama(r, &q, retained, length, cells, count, &panorama)); });
            obsb("panorama retained", retained, length * 4);
            obsb("panorama cells", cells, count * 4);
            uint64_t v[] = {panorama.camera.x, panorama.camera.y, panorama.camera.width,
                            panorama.camera.height, panorama.width, panorama.height, panorama.rows_drawn};
            obsb("panorama state", v, sizeof v);
            obsb("steps", panorama.steps, sizeof panorama.steps);
            break;
        }
        case 9: {
            uint64_t delta = 7;
            R("next filtered", L->pp_next_filtered(r, &q, &delta, hidden, one_in(20) ? 2 : one_in(2)));
            obs("filtered delta", delta);
            break;
        }
        case 10:
            memset(retained, 0, sizeof retained);
            memset(&layout, 0, sizeof layout);
            memset(&indexed, 0, sizeof indexed);
            memset(&panorama, 0, sizeof panorama);
            break;
        default: { // repeat the previous request so retained paths run
            if (length <= sizeof retained / 4 && count <= sizeof cells / 4) {
                q.sample += 1 + below(3);
                memset(cells, 0, count * 4);
                EVERY({ R("again", L->pp_patch_sequence(r, &q, retained, length, cells, count, &layout,
                                                       &events, hidden)); });
                obsb("retained", retained, length * 4);
                obsb("damage", cells, count * 4);
            }
        }
        }
    }
    (void)scene;
}

// ---------------------------------------------------------------- gallery
static void usage_of(const Api *L, const pp_gallery *g, pp_gallery_usage *u) {
    memset(u, 0, sizeof *u);
    R("measure", L->pp_gallery_measure(g, u));
    obsb("usage", u, sizeof *u);
}
static void gallery(const Api *L, const pp_scene *scene, const pp_scene_info *info, int rounds) {
    uint64_t budgets[] = {0, 100, 1 << 12, 1 << 16, 1 << 20, 4 << 20, 64 << 20, UINT64_MAX};
    uint64_t budget = budgets[below(8)], need = 0;
    for (int round = 0; round < rounds; round++) {
        pp_gallery *g = (void *)1;
        EVERY({
            g = (void *)1;
            R("gallery create", L->pp_gallery_create(round ? budget : 64 << 20, &g));
            obs("gallery", g != NULL);
        });
        if (!g || g == (void *)1) { budget = 64 << 20; continue; }
        pp_gallery_usage u;
        usage_of(L, g, &u);
        EVERY({ R("attach", L->pp_gallery_attach(g, scene)); });
        R("attach twice", L->pp_gallery_attach(g, scene));
        usage_of(L, g, &u);
        pp_gallery_view *views[3] = {0};
        for (int i = 0; i < 6; i++) {
            pp_request q = any_request(info);
            uint32_t passes = one_in(10) ? (one_in(2) ? 0 : 65) : one_in(2) ? 1 : 1 + below(64);
            int fit = one_in(20) ? 2 : one_in(2);
            pp_gallery_plan plan;
            memset(&plan, 0, sizeof plan);
            int rc = C(L->pp_gallery_preflight(g, scene, &q, passes, fit, &plan));
            obs("preflight", rc);
            obs_plan(&plan);
            if (!rc) {
                need = plan.resident_after;
                q.output_width = plan.width;
                q.output_height = plan.height;
            }
            pp_gallery_view *view = (void *)1;
            EVERY({
                memset(&plan, 0, sizeof plan);
                view = (void *)1;
                R("acquire", L->pp_gallery_acquire(g, scene, &q, passes, fit, &plan, &view));
                obs_plan(&plan);
                obs("view", view == NULL ? 0 : view == (void *)1 ? 1 : 2);
            });
            usage_of(L, g, &u);
            if (view && view != (void *)1) {
                for (int d = 0; d < 3; d++) {
                    pp_request again = q;
                    if (d) { pp_request other = any_request(info); again.sample = other.sample; again.phases = other.phases; again.phase_count = other.phase_count; if (one_in(2)) again.world = other.world; }
                    if (one_in(8)) again.output_width++;
                    const uint8_t *rgba = NULL;
                    uint64_t events = 7;
                    EVERY({ R("draw", L->pp_gallery_draw(view, &again, &rgba, &events)); });
                    obs("events", events);
                    if (rgba && (uint64_t)q.output_width * q.output_height < 1 << 22)
                        obsb("gallery pixels", rgba, (size_t)q.output_width * q.output_height * 4);
                }
                if (views[i % 3]) V(L->pp_gallery_release(views[i % 3]));
                views[i % 3] = view;
                usage_of(L, g, &u);
            }
        }
        R("detach busy", L->pp_gallery_detach(g, scene));
        for (int i = 0; i < 3; i++) if (views[i] && (one_in(2) || round % 2)) { V(L->pp_gallery_release(views[i])); views[i] = NULL; }
        R("detach", L->pp_gallery_detach(g, scene));
        usage_of(L, g, &u);
        V(L->pp_gallery_destroy(g));
        // Then budgets right around what this painting needs.
        uint64_t near[] = {u.peak, u.peak - 1, need, need - 1, need + 1, u.peak / 2};
        budget = near[below(6)];
    }
}

// ---------------------------------------------------------------- scenes
static void scene_calls(const Api *L, const pp_scene *scene, int depth) {
    pp_scene_info info;
    memset(&info, 0xa5, sizeof info);
    R("describe", L->pp_describe(scene, &info));
    obsb("info", &info, sizeof info);
    R("describe null", L->pp_describe(scene, NULL));
    pp_work work;
    memset(&work, 0xa5, sizeof work);
    R("work", L->pp_describe_work(scene, &work));
    obs_work(&work);
    uint32_t names[] = {0, 1, 2, info.events - 1, info.events, UINT32_MAX};
    for (int i = 0; i < 6; i++) {
        char name[49];
        memset(name, 0x5a, sizeof name);
        R("event name", L->pp_event_name(scene, names[i], name));
        obsb("name", name, sizeof name);
    }
    const pp_panorama *pano = C(L->pp_scene_panorama(scene));
    obs("has panorama", pano != NULL);
    if (depth) spatial(L, pano);
    for (int i = 0; i < (depth ? 10 : 3); i++) {
        pp_request q = any_request(&info);
        uint64_t delta = 7;
        R("next", L->pp_next_change(scene, &q, &delta));
        obs("delta", delta);
        R("next visual", L->pp_next_visual_change(scene, &q, &delta));
        obs("visual delta", delta);
        pp_control_state control;
        memset(&control, 0xa5, sizeof control);
        R("control", L->pp_control(scene, &q, &control));
        obsb("control state", &control, sizeof control);
        uint64_t bytes = one_in(4) ? below(200) : one_in(4) ? UINT64_MAX : 4 * below(1 << 17);
        uint32_t grid = one_in(5) ? (one_in(2) ? 0 : 131073) : one_in(2) ? 131072 : 1 + below(20000);
        uint32_t strips = one_in(10) ? (one_in(2) ? 0 : 65) : 1 + below(64);
        pp_request out = {.sample = 99};
        int rc = C(L->pp_fit_indexed_grid(scene, &q, bytes, grid, &out));
        obs("fit grid", rc);
        obs_request(&out);
        pp_request same = q;
        obs("fit in place", C(L->pp_fit_indexed_grid(scene, &same, bytes, grid, &same)));
        obs_request(&same);
        out = (pp_request){.sample = 99};
        R("fit strips", L->pp_fit_indexed_strips(scene, &q, bytes, grid, strips, &out));
        obs_request(&out);
        pp_work charged = {1, 2, 3, 4};
        uint32_t passes = 7;
        R("indexed work", L->pp_indexed_work(scene, &q, grid, strips, &charged, &passes));
        obs_work(&charged);
        obs("passes", passes);
        pp_panorama_work budget = {one_in(2) ? UINT64_MAX : below(1 << 22), one_in(2) ? UINT64_MAX : below(1 << 16)};
        out = (pp_request){.sample = 99};
        R("fit playback", L->pp_fit_playback(scene, &q, bytes, one_in(2) ? NULL : &budget, &out));
        obs_request(&out);
    }
    uint64_t area = (uint64_t)info.width * info.height;
    for (int kind = 0; kind < 5; kind++) {
        uint32_t cap = one_in(6) ? 0 : one_in(3) ? 1 + below(200) : one_in(4) ? 131072 : one_in(8) ? 131073 : 1 + below(70000);
        uint32_t grid = one_in(3) ? 131072 : 1 + below(20000);
        uint32_t strips = one_in(8) ? 65 : 1 + below(16);
        if (kind == 1 && one_in(2)) cap = area < 1 << 22 ? area : 1 << 16;
        pp_renderer *r = (void *)1;
        int rc = 0;
        EVERY({
            r = (void *)1;
            switch (kind) {
            case 0: rc = C(L->pp_create_renderer(scene, &r)); break;
            case 1: rc = C(L->pp_create_layer_view(scene, cap, &r)); break;
            case 2: rc = C(L->pp_create_indexed_view(scene, cap, &r)); break;
            case 3: rc = C(L->pp_create_indexed_grid(scene, cap, grid, &r)); break;
            default: rc = C(L->pp_create_indexed_strips(scene, cap, grid, strips, &r));
            }
            obs("create", rc);
            obs("renderer", r == NULL ? 0 : r == (void *)1 ? 1 : 2);
        });
        if (!rc) {
            drive(L, scene, r, &info, depth ? 40 : 8);
            V(L->pp_destroy_renderer(r));
        }
    }
    gallery(L, scene, &info, depth ? 4 : 1);
}

static void close_scene(const Api *L, pp_scene *scene) {
    if (scene && scene != (void *)1) V(L->pp_close(scene));
}

static void open_all(const Api *L, const uint8_t *b, size_t n, int depth, uint64_t seed) {
    pp_limits limits = {one_in(3) ? n : 16 << 20, one_in(3) ? 1 + below(1 << 22) : UINT32_MAX};
    if (one_in(6)) limits.max_bytes = n ? below(2 * n + 1) : 0;
    if (one_in(8)) limits.max_pixels = below(2000000);
    size_t max_wire = one_in(8) ? below(n + 2) : 36 << 20;
    pp_work zero = {0};
    const pp_limits *lp = one_in(2) ? NULL : &limits;
    pp_work budget = any_work(&zero);
    pp_media_info info;
    pp_scene *scene = NULL;
    memset(&info, 0xa5, sizeof info);
    int rc = C(L->pp_open_media(b, n, 36 << 20, NULL, NULL, &info, &scene));
    obs("open media", rc);
    obs_media(&info);
    pp_work exact = {0};
    if (!rc) {
        R("work", L->pp_describe_work(scene, &exact));
        obs_work(&exact);
        close_scene(L, scene);
    }
    budget = any_work(&exact);
    const pp_work *wp = one_in(2) ? NULL : &budget;
    // Every allocation made while opening fails in turn.
    EVERY({
        scene = (void *)1;
        memset(&info, 0xa5, sizeof info);
        rc = C(L->pp_open_media(b, n, max_wire, lp, wp, one_in(8) ? NULL : &info, &scene));
        obs("open media limited", rc);
        obs("scene", scene == NULL ? 0 : scene == (void *)1 ? 1 : 2);
        obs_media(&info);
        if (!rc) close_scene(L, scene);
    });
    static pp_edition edition;
    EVERY({
        scene = (void *)1;
        memset(&edition, 0xa5, sizeof edition);
        rc = C(L->pp_open_edition(b, n, max_wire, lp, wp, &edition, &scene));
        obs("open edition", rc);
        obs("scene", scene == NULL ? 0 : scene == (void *)1 ? 1 : 2);
        obs_edition(&edition);
        if (!rc) close_scene(L, scene);
    });
    EVERY({
        pp_gallery *g = NULL;
        uint64_t size = one_in(5) ? below(1 << 20) : 64 << 20;
        fail_at = 0;
        R("create", L->pp_gallery_create(size, &g));
        fail_at = k_;
        if (g) {
            scene = (void *)1;
            memset(&edition, 0xa5, sizeof edition);
            rc = C(L->pp_gallery_open_edition(g, b, n, max_wire, lp, wp, &edition, &scene));
            obs("gallery open", rc);
            obs("scene", scene == NULL ? 0 : scene == (void *)1 ? 1 : 2);
            obs_edition(&edition);
            pp_gallery_usage u;
            int hit = failed;
            usage_of(L, g, &u);
            if (!rc) {
                R("detach", L->pp_gallery_detach(g, scene));
                close_scene(L, scene);
            }
            V(L->pp_gallery_destroy(g));
            failed = hit;
        }
    });
    // The raw program entries, on the bytes as given.
    for (int which = 0; which < 4; which++) {
        pp_panorama *p = (void *)1;
        EVERY({
            scene = (void *)1;
            p = (void *)1;
            switch (which) {
            case 0: rc = C(L->pp_open(b, n, lp, &scene)); break;
            case 1: rc = C(L->pp_open_bounded(b, n, lp, wp, &scene)); break;
            case 2: rc = C(L->pp_panorama_open(b, n, &p)); break;
            default: rc = C(L->pp_panorama_open_limited(b, n, lp, &p));
            }
            obs("open raw", rc);
            obs("scene", scene == NULL ? 0 : scene == (void *)1 ? 1 : 2);
            obs("pano", p == NULL ? 0 : p == (void *)1 ? 1 : 2);
            if (!rc) {
                if (which < 2) close_scene(L, scene);
                else V(L->pp_panorama_close(p));
            }
        });
    }
    // Then use the scene, with a fresh stream of requests.
    state = seed | 1;
    scene = NULL;
    memset(&info, 0, sizeof info);
    rc = C(L->pp_open_media(b, n, 36 << 20, NULL, NULL, &info, &scene));
    obs("open again", rc);
    if (rc) {
        if (!C(L->pp_open(b, n, NULL, &scene))) {
            scene_calls(L, scene, depth);
            close_scene(L, scene);
        }
        return;
    }
    scene_calls(L, scene, depth);
    close_scene(L, scene);
}

// ---------------------------------------------------------------- requests, takes
static void records_of(const Api *L, const pp_edition *edition, const uint8_t *b, size_t n) {
    static pp_phase storage[64];
    pp_request q = {.sample = 99};
    memset(storage, 0x5a, sizeof storage);
    R("restore", L->pp_restore_request(edition, b, n, storage, &q));
    obs_request(&q);
    obsb("restored phases", storage, sizeof storage);
}
static void requests(const Api *L, const File *media, int mutants) {
    static pp_edition edition;
    pp_scene *scene = NULL;
    if (C(L->pp_open_edition(media->data, media->size, 36 << 20, NULL, NULL, &edition, &scene))) return;
    pp_scene_info info;
    R("describe", L->pp_describe(scene, &info));
    char prefix[96];
    snprintf(prefix, sizeof prefix, "%.*s.", (int)strlen(media->name) - 6, media->name);
    for (int i = 0; i < 40; i++) {
        pp_request q = any_request(&info);
        static uint8_t record[PP_REQUEST_BYTES + 8];
        size_t written = 7, capacity = one_in(5) ? below(PP_REQUEST_BYTES) : PP_REQUEST_BYTES;
        memset(record, 0x5a, sizeof record);
        int rc = C(L->pp_save_request(&edition, &q, record, capacity, &written));
        obs("save", rc);
        obs("written", written);
        obsb("record", record, sizeof record);
        if (rc) continue;
        records_of(L, &edition, record, written);
        for (int m = 0; m < 4; m++) {
            Bytes b = copy(record, written);
            scramble(&b);
            if (m) seal(b.data, b.size);
            records_of(L, &edition, b.data, b.size);
            free(b.data);
        }
    }
    for (int f = 0; f < file_count; f++) {
        if (strncmp(files[f].name, prefix, strlen(prefix))) continue;
        if (ends(files[f].name, ".request")) {
            records_of(L, &edition, files[f].data, files[f].size);
            for (int m = 0; m < mutants; m++) {
                Bytes b = copy(files[f].data, files[f].size);
                scramble(&b);
                if (below(4)) seal(b.data, b.size);
                records_of(L, &edition, b.data, b.size);
                free(b.data);
            }
        }
        if (!ends(files[f].name, ".take")) continue;
        for (int m = 0; m <= mutants * 2; m++) {
            Bytes b = copy(files[f].data, files[f].size);
            if (m) { scramble(&b); if (below(5)) seal(b.data, b.size); }
            pp_take take;
            memset(&take, 0, sizeof take);
            uint32_t hz = one_in(12) ? info.hz + 1 : info.hz;
            int rc = C(L->pp_open_take(&edition, hz, b.data, b.size, &take));
            obs("open take", rc);
            if (rc) { free(b.data); continue; }
            obs("take count", take.count);
            uint64_t times[] = {0, 1, 2999, 3000, 3001, 99999, 100000, 100001, 1000000, UINT64_MAX, rnd(), below(400000)};
            for (int t = 0; t < 12; t++) {
                static pp_phase storage[64];
                pp_request q = {.sample = 99};
                memset(storage, 0x5a, sizeof storage);
                R("take at", L->pp_take_at(&take, times[t], storage, &q));
                obs_request(&q);
                obsb("take phases", storage, sizeof storage);
                uint64_t next = 7;
                R("take next", L->pp_take_next(&take, scene, times[t], one_in(20) ? 2 : one_in(2), &next));
                obs("next at", next);
                uint8_t mark[64];
                memset(mark, 0x5a, sizeof mark);
                R("save mark", L->pp_save_take_mark(&take, times[t], mark, one_in(10) ? 47 : 48));
                obsb("mark", mark, sizeof mark);
                for (int k = 0; k < 3; k++) {
                    Bytes mk = copy(mark, 48);
                    if (k) { scramble(&mk); if (k == 2) seal(mk.data, mk.size); }
                    uint64_t us = 7;
                    R("restore mark", L->pp_restore_take_mark(&take, mk.data, mk.size, &us));
                    obs("us", us);
                    free(mk.data);
                }
            }
            free(b.data);
        }
    }
    close_scene(L, scene);
}

// ---------------------------------------------------------------- slots
static void slots(const Api *L, int rounds) {
    static pp_gallery_slot slot[2];
    const File *media[64];
    int count = 0;
    for (int i = 0; i < file_count && count < 64; i++)
        if (ends(files[i].name, ".media")) media[count++] = &files[i];
    uint64_t budgets[] = {64 << 20, 8 << 20, 2 << 20, 600000, 100000};
    for (int b = 0; b < 5; b++) {
        pp_gallery *g = NULL;
        R("create", L->pp_gallery_create(budgets[b], &g));
        if (!g) continue;
        memset(slot, 0, sizeof slot);
        for (int i = 0; i < rounds; i++) {
            const File *f = media[below(count)];
            Bytes bytes = copy(f->data, f->size);
            if (one_in(6)) damage_media(&bytes, 0);
            pp_scene_info info = {2048, 1024, 48, 2, 1, 0};
            pp_request q = any_request(&info);
            q.world = (pp_rect64){0, 0, 64, 64};
            if (f->data[0] == 31 || !memcmp(f->data, "PN01", 4) || one_in(4))
                q.world = (pp_rect64){23920, 18360, 10240, 5600};
            if (one_in(3)) q.phase_count = 0;
            uint32_t passes = one_in(2) ? 1 : 1 + below(64);
            pp_gallery_slot *s = &slot[below(2)];
            int fit = !one_in(4);
            if (one_in(8)) {
                R("clear", L->pp_gallery_clear(g, s));
            } else {
                EVERY({
                    R("replace", L->pp_gallery_replace(g, s, bytes.data, bytes.size, 36 << 20, NULL,
                                                      NULL, &q, passes, fit));
                    obs("slot", (s->scene != NULL) * 2 + (s->view != NULL) + (s->rgba != NULL) * 4);
                    obs_plan(&s->plan);
                    obs_edition(&s->edition);
                    obs("events", s->events);
                    if (s->rgba)
                        obsb("slot pixels", s->rgba, (size_t)s->plan.width * s->plan.height * 4);
                });
            }
            pp_gallery_usage u;
            usage_of(L, g, &u);
            free(bytes.data);
        }
        R("clear", L->pp_gallery_clear(g, &slot[0]));
        R("clear", L->pp_gallery_clear(g, &slot[1]));
        pp_gallery_usage u;
        usage_of(L, g, &u);
        V(L->pp_gallery_destroy(g));
    }
}

// ---------------------------------------------------------------- regions
typedef struct { const uint8_t *data; size_t size, calls, fail; uint64_t reads; } Source;
static pp_result fetch(void *context, size_t offset, uint8_t *dst, size_t n) {
    Source *s = context;
    s->reads = (s->reads ^ offset) * 0x100000001b3ull ^ n;
    if (++s->calls == s->fail) return (pp_result)(1 + s->calls % 5);
    if (offset > s->size || n > s->size - offset) return PP_INTERNAL;
    memcpy(dst, s->data + offset, n);
    return PP_OK;
}
static void region(const Api *L, const uint8_t *data, size_t size, int rects) {
    static uint8_t out[(3 << 20) + 16];
    for (int i = 0; i < rects; i++) {
        pp_rect64 v = {23920, 18360, 10240, 5600};
        if (one_in(2)) v = (pp_rect64){below(68800), below(28800), 1 + below(20000), 1 + below(9000)};
        if (i == 1) v = (pp_rect64){0, 0, 68800, 28800};
        if (one_in(20)) v.width = one_in(2) ? 0 : UINT64_MAX;
        size_t max_read = one_in(5) ? below(size + 1) : SIZE_MAX;
        size_t capacity = one_in(6) ? below(40000) : 3 << 20;
        size_t length = one_in(15) ? below(size + 100) : size;
        int covered = one_in(2);
        size_t fail = one_in(5) ? 1 + below(20) : 0;
        int rc;
        EVERY({
            Source s = {data, size, 0, fail, 0};
            size_t written = 7;
            memset(out, 0x5a, capacity + 16);
            rc = covered
                ? C(L->pp_read_covered_region(fetch, &s, length, max_read, v, out, capacity, &written))
                : C(L->pp_read_region(fetch, &s, length, max_read, v, out, capacity, &written));
            obs("region", rc);
            obs("written", written);
            obs("reads", s.reads ^ s.calls);
            if (!rc) obsb("program", out, capacity + 16);
            else obsb("guard", out + capacity, 16);
        });
        if (!rc && i < 3) {
            size_t written = 0;
            Source s = {data, size, 0, 0, 0};
            if (!C(covered ? L->pp_read_covered_region(fetch, &s, length, max_read, v, out, capacity, &written)
                           : L->pp_read_region(fetch, &s, length, max_read, v, out, capacity, &written))) {
                pp_scene *scene = NULL;
                int opened = C(L->pp_open(out, written, NULL, &scene));
                obs("open region", opened);
                if (!opened) {
                    scene_calls(L, scene, 0);
                    close_scene(L, scene);
                }
            }
        }
    }
}

// ---------------------------------------------------------------- archives
static void archive(const Api *L, const uint8_t *data, size_t size, int deep) {
    static pp_backup_member members[130];
    pp_limits limits = {one_in(4) ? below(2000000) : 16 << 20, one_in(4) ? below(2000000) : UINT32_MAX};
    const pp_limits *lp = one_in(3) ? &limits : NULL;
    size_t capacity = one_in(5) ? below(5) : 128, count = 7;
    memset(members, 0x5a, sizeof members);
#define MEMBERS() \
    do { \
        obs("count", count); \
        if (count != 7) \
            for (size_t i = 0; i < count && i < 128; i++) { \
                obsb("key", members[i].key, sizeof members[i].key); \
                uint64_t v[] = {members[i].painting - data, members[i].recording - data, \
                                members[i].painting_size, members[i].recording_size, members[i].us}; \
                obsb("member", v, sizeof v); \
            } \
    } while (0)
    if (deep) {
        EVERY({
            count = 7;
            R("backup open", L->pp_backup_open(data, size, lp, members, capacity, &count));
            MEMBERS();
        });
    } else {
        R("backup open", L->pp_backup_open(data, size, lp, members, capacity, &count));
        MEMBERS();
    }
    Bytes b = copy(data, size);
    uint64_t elapsed = one_in(3) ? UINT64_MAX : below(100000);
    if (deep) {
        EVERY({
            memcpy(b.data, data, size);
            R("advance", L->pp_backup_advance(b.data, size, lp, elapsed));
            obsb("advanced", b.data, size);
        });
    } else {
        R("advance", L->pp_backup_advance(b.data, size, lp, elapsed));
        obsb("advanced", b.data, size);
    }
    free(b.data);
}
static void marks(const Api *L, const uint8_t *data, size_t size) {
    const char *keys[] = {"qfp1", "qfp2", "pn", "lfd", "lfb", "b", "", "absent"};
    const char *painting[] = {"qfp1.media", "qfp2.media", "pn.media", "lfd.media", "lfb.media",
                              "lfb.media", "lfb.media", "lfb.media"};
    for (int i = 0; i < 8; i++) {
        const File *p = find(painting[i]);
        uint8_t mark[64];
        memset(mark, 0x5a, sizeof mark);
        R("find mark", L->pp_gallery_mark_find(data, size, keys[i], p->data,
                                              one_in(20) ? p->size - 1 : p->size, mark));
        obsb("found", mark, sizeof mark);
    }
    Bytes b = copy(data, size);
    R("mark advance", L->pp_gallery_mark_advance(b.data, b.size, one_in(3) ? UINT64_MAX : below(100000)));
    obsb("advanced marks", b.data, b.size);
    free(b.data);
}

// ---------------------------------------------------------------- small calls
static void small(const Api *L, int rounds) {
    static uint32_t frame[4096 + 8], source[4096], damage[512], prior[8192], out[1024], runs[2048];
    R("abi", L->pp_abi_version());
    for (int i = 0; i < rounds; i++) {
        uint32_t width = one_in(10) ? 0 : 1 + below(70);
        size_t area = width * (1 + below(50));
        if (one_in(10)) area += 1;
        if (area > 4096) area = 4096;
        size_t words = 0;
        uint32_t rows = width ? area / width : 0, row = 0;
        // Runs as (row, left, right) triples or pairs, mostly ordered.
        for (int k = below(40); k && words + 3 < 2048; k--) {
            uint32_t left = below(width + 1), right = left + below(width + 2 - left);
            uint32_t y = one_in(4) ? below(rows + 2) : row;
            row += below(2);
            if (one_in(2)) runs[words++] = y;
            runs[words++] = left;
            runs[words++] = right;
        }
        if (one_in(2)) { // offsets followed by pairs
            words = 0;
            for (uint32_t y = 0; y <= rows; y++) runs[words++] = rows + 1 + y / 2 * 2;
            for (int k = below(60); k; k--) runs[words++] = below(width + 2);
        }
        for (size_t k = 0; k < area + 8; k++) frame[k] = k * 2654435761u;
        R("ink", L->pp_ink(one_in(30) ? NULL : frame, area, width, one_in(2) ? 0xff000000 | rnd() : below(2) * (uint32_t)rnd(),
                           0xff000000 | rnd(), one_in(30) ? NULL : runs, one_in(6) ? below(words + 1) : words));
        obsb("inked", frame, (area + 8) * 4);

        uint32_t cols = one_in(20) ? 0 : 1 + below(40), lines = 1 + below(30);
        uint32_t w = cols + below(30), h = lines + below(30);
        if (one_in(15)) w = below(cols + 1);
        size_t dn = ((cols + 7) / 8) * ((lines + 7) / 8), pn = (size_t)w * h,
               cn = ((w + 7) / 8) * ((h + 7) / 8);
        for (size_t k = 0; k < cols * (size_t)lines; k++) source[k] = rnd() % 4;
        for (size_t k = 0; k < dn; k++) damage[k] = one_in(9) ? 2 : below(2);
        for (size_t k = 0; k < pn; k++) prior[k] = rnd() % 4;
        for (size_t k = 0; k < cn && k < 1024; k++) out[k] = 9;
        R("expand", L->pp_expand_patch(source, cols, lines, damage, one_in(20) ? dn + 1 : dn, prior,
                                      one_in(20) ? pn + 1 : pn, w, h, out, cn, one_in(20) ? 2 : below(2)));
        obsb("expanded", prior, pn * 4);
        obsb("expanded cells", out, cn * 4);

        pp_rect64 boxes[130];
        size_t count = one_in(10) ? below(131) : below(8);
        for (size_t k = 0; k < count && k < 130; k++)
            boxes[k] = (pp_rect64){below(6), below(6), 1 + below(6), 1 + below(6)};
        if (count && one_in(12)) boxes[below(count)].width = one_in(2) ? 0 : UINT64_MAX;
        pp_rect64 view = {below(6), below(6), 1 + below(6), 1 + below(6)};
        if (one_in(12)) view.height = one_in(2) ? 0 : UINT64_MAX;
        R("covers", L->pp_coverage_contains(one_in(30) ? NULL : boxes, count, view));
    }
}

// ---------------------------------------------------------------- groups
enum { SMALL, SCENE, REQUESTS, SLOTS, REGION, ARCHIVE, MARKS };
static void group(const Api *L, int kind, const File *f, int mutant, uint64_t seed, int mutants) {
    state = seed;
    if (kind == SMALL) { small(L, 20000); return; }
    if (kind == SLOTS) { slots(L, 40); return; }
    if (kind == REQUESTS) { requests(L, f, mutants); return; }
    Bytes b = copy(f->data, f->size);
    if (mutant) {
        if (kind == SCENE) damage_media(&b, 0);
        else if (kind == REGION) damage_region(&b);
        else if (kind == ARCHIVE) {
            scramble(&b);
            if (below(3)) seal_zip(&b);
        } else {
            scramble(&b);
            if (below(4)) seal(b.data, b.size);
        }
    }
    if (kind == SCENE) open_all(L, b.data, b.size, !mutant, seed);
    if (kind == REGION) region(L, b.data, b.size, mutant ? 3 : 40);
    if (kind == ARCHIVE) archive(L, b.data, b.size, !mutant);
    if (kind == MARKS) marks(L, b.data, b.size);
    free(b.data);
}

static char context[256];
static void crashed(int signal) {
    if (write(2, "check-diff: crashed in ", 23) < 0 || write(2, context, strlen(context)) < 0) _exit(3);
    (void)!write(2, side ? " (new)\n" : " (old)\n", 7);
    _exit(128 + signal);
}

static Api load_api(const char *path) {
    void *lib = dlopen(path, RTLD_NOW | RTLD_LOCAL);
    if (!lib) die(dlerror());
    Api a;
#define BIND(n) if (!(a.n = (__typeof__(n) *)dlsym(lib, #n))) die("missing " #n);
    API(BIND)
#undef BIND
    return a;
}

int main(int argc, char **argv) {
    if (argc < 4) die("usage: check-diff OLD.so NEW.so CORPUS [mutants] [filter]");
    int mutants = argc > 4 ? atoi(argv[4]) : 60;
    const char *filter = argc > 5 ? argv[5] : "";
    Api api[2] = {load_api(argv[1]), load_api(argv[2])};
    load(argv[3]);
    signal(SIGSEGV, crashed);
    signal(SIGBUS, crashed);
    signal(SIGABRT, crashed);
    static char stack[1 << 16];
    stack_t alt = {.ss_sp = stack, .ss_size = sizeof stack};
    sigaltstack(&alt, NULL);
    // Enter each library's Blood code once so the runtime's own setup is not
    // counted against either of them.
    for (int i = 0; i < 2; i++) {
        uint32_t frame[1] = {0}, runs[2] = {2, 2};
        api[i].pp_ink(frame, 1, 1, 0, 0xffffffff, runs, 2);
        pp_scene *s = NULL;
        api[i].pp_open((const uint8_t *)"", 0, NULL, &s);
    }

    uint64_t bad = 0, inputs = 0;
    Record *old = NULL;
    size_t old_count = 0, old_room = 0;
    struct { int kind; const File *file; int mutants; } plan[600];
    int planned = 0;
    plan[planned++] = (__typeof__(*plan)){SMALL, NULL, 0};
    plan[planned++] = (__typeof__(*plan)){SLOTS, NULL, 0};
    for (int i = 0; i < file_count; i++) {
        const File *f = &files[i];
        if (ends(f->name, ".media")) {
            plan[planned++] = (__typeof__(*plan)){SCENE, f, mutants};
            plan[planned++] = (__typeof__(*plan)){REQUESTS, f, 0};
        }
        if (ends(f->name, ".region")) plan[planned++] = (__typeof__(*plan)){REGION, f, mutants * 6};
        if (ends(f->name, ".backup")) plan[planned++] = (__typeof__(*plan)){ARCHIVE, f, mutants * 4};
        if (ends(f->name, ".gmark")) plan[planned++] = (__typeof__(*plan)){MARKS, f, mutants * 10};
    }
    for (int p = 0; p < planned; p++) {
        const char *name = plan[p].file ? plan[p].file->name : plan[p].kind == SMALL ? "small calls" : "slots";
        if (!strstr(name, filter)) continue;
        for (int m = 0; m <= plan[p].mutants && bad < 12; m++) {
            uint64_t seed = (hash(name, strlen(name)) + plan[p].kind * 7919 + m * 0x9e3779b97f4a7c15ull) | 1;
            snprintf(context, sizeof context, "%s kind %d mutant %d", name, plan[p].kind, m);
            int64_t kept[2];
            for (side = 0; side < 2; side++) {
                record_count = 0;
                int64_t before = live;
                group(&api[side], plan[p].kind, plan[p].file, m, seed, plan[p].kind == REQUESTS ? mutants : plan[p].mutants);
                kept[side] = live - before;
                if (!side) {
                    if (record_count > old_room) {
                        old_room = record_count * 2;
                        old = realloc(old, old_room * sizeof *old);
                    }
                    memcpy(old, records, record_count * sizeof *old);
                    old_count = record_count;
                }
            }
            side = 0;

            inputs += plan[p].file != NULL;
            observations += record_count;
            count_records();
            size_t i = 0;
            while (i < old_count && i < record_count && old[i].value == records[i].value &&
                   old[i].what == records[i].what) i++;
            if (i < old_count || i < record_count) {
                bad++;
                fprintf(stderr, "%s: record %zu of %zu/%zu differs:", context, i, old_count, record_count);
                for (size_t k = i > 8 ? i - 8 : 0; k <= i; k++)
                    fprintf(stderr, " %s=%llx", k < old_count ? old[k].what : "-", k < old_count ? (unsigned long long)old[k].value : 0);
                fprintf(stderr, " | new %s=%llx\n", i < record_count ? records[i].what : "-",
                        i < record_count ? (unsigned long long)records[i].value : 0);
            }
        }
        fprintf(stderr, "checked %s (kind %d)\n", name, plan[p].kind);
    }
    if (getenv("PP_DIFF_STATS"))
        for (int k = 0; k < 256 && tally[k].what; k++)
            printf("%-20s %10llu, zero %llu\n", tally[k].what, (unsigned long long)tally[k].all,
                   (unsigned long long)tally[k].zero);
    printf("%llu inputs, %llu library calls in each library pair, %llu compared observations, %llu differences\n",
           (unsigned long long)inputs, (unsigned long long)(calls_made / 2),
           (unsigned long long)observations, (unsigned long long)bad);
    return bad != 0;
}
