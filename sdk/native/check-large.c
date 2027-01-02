/* Drive libphasepaint over one large painting. check-large.py supplies the
   files and holds the answers.
     check-large views FILE   render each request line from stdin
     check-large open FILE    exit with the pp_result of opening
     check-large gallery FILE as open, through pp_gallery_open_edition
     check-large api FILE     hold every other call to the view path
     check-large time FILE    median draw times */
#define _POSIX_C_SOURCE 200809L
#include "phasepaint.h"
#include "panorama.h"
#include "request.h"
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define CHECK(x) do { if (!(x)) { \
    fprintf(stderr, "check-large.c:%d: %s\n", __LINE__, #x); exit(70); } } while (0)

static uint8_t *load(const char *path, size_t *n) {
    FILE *f = fopen(path, "rb");
    CHECK(f && !fseek(f, 0, SEEK_END));
    long size = ftell(f);
    CHECK(size > 0);
    rewind(f);
    uint8_t *b = malloc(size);
    CHECK(b && fread(b, 1, size, f) == (size_t)size);
    fclose(f);
    *n = size;
    return b;
}

/* Bare programs go through pp_open, everything else through pp_open_media. */
static pp_result open_file(const uint8_t *b, size_t n, const pp_limits *limits,
                           const pp_work *budget, pp_scene **s) {
    if (n >= 4 && (!memcmp(b, "LFB", 3) || !memcmp(b, "LFD", 3)))
        return pp_open_bounded(b, n, limits, budget, s);
    return pp_open_media(b, n, n, limits, budget, NULL, s);
}

static void views(const pp_scene *s) {
    pp_scene_info info;
    CHECK(!pp_describe(s, &info));
    pp_renderer *r;
    CHECK(!pp_create_renderer(s, &r));
    uint64_t sample, hidden;
    pp_request q = {0};
    unsigned ow, oh, count;
    while (scanf("%" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %" SCNu64 " %u %u %u",
                 &sample, &hidden, &q.world.x, &q.world.y, &q.world.width, &q.world.height,
                 &ow, &oh, &count) == 9) {
        pp_phase phases[64];
        CHECK(count <= 64);
        for (unsigned i = 0; i < count; i++)
            CHECK(scanf("%u %u", &phases[i].numerator, &phases[i].denominator) == 2);
        q.sample = sample;
        q.output_width = ow;
        q.output_height = oh;
        q.phases = count ? phases : NULL;
        q.phase_count = count;
        /* Padded, unaligned rows with a guard byte after the last one. */
        size_t stride = 4 * ow + 3, used = stride * (oh - 1) + 4 * ow;
        uint8_t *block = malloc(used + 2);
        CHECK(block);
        memset(block, 0xa5, used + 2);
        pp_target target = {block + 1, used, stride};
        uint64_t events = 0;
        CHECK(!pp_render_filtered(r, &q, &target, &events, hidden));
        CHECK(block[0] == 0xa5 && block[used + 1] == 0xa5);
        printf("events");
        for (uint32_t i = 0; i < info.events; i++) {
            char name[49];
            CHECK(!pp_event_name(s, i, name));
            if (events >> i & 1) printf(" %s", name);
        }
        putchar('\n');
        for (unsigned y = 0; y < oh; y++)
            CHECK(fwrite(target.rgba + y * stride, 4, ow, stdout) == ow);
        free(block);
    }
    CHECK(feof(stdin));
    pp_destroy_renderer(r);
}

static uint32_t *draw(pp_renderer *r, const pp_request *q, uint64_t *events, uint64_t hidden) {
    uint32_t *out = malloc(4 * q->output_width * q->output_height);
    CHECK(out);
    pp_target t = {(uint8_t *)out, 4 * q->output_width * q->output_height, 4 * q->output_width};
    CHECK(!pp_render_filtered(r, q, &t, events, hidden));
    return out;
}

/* Patched outputs equal fresh ones and report every changed block. */
static void patched(pp_renderer *r, const pp_request *q, uint32_t *prior, uint32_t *before,
                    pp_patch_layout *layout, int reset, uint64_t hidden, const uint32_t *want) {
    uint32_t w = q->output_width, h = q->output_height;
    size_t n = w * h, cols = (w + 7) / 8, count = cols * ((h + 7) / 8);
    uint32_t *cells = malloc(4 * count);
    CHECK(cells);
    memcpy(before, prior, 4 * n);
    uint64_t events;
    if (layout)
        CHECK(!pp_patch_sequence(r, q, prior, n, cells, count, layout, &events, hidden));
    else
        CHECK(!pp_patch_view(r, q, prior, n, cells, count, reset, &events, hidden));
    CHECK(!memcmp(prior, want, 4 * n));
    for (size_t i = 0; i < n; i++)
        if (prior[i] != before[i]) CHECK(cells[i / w / 8 * cols + i % w / 8]);
    free(cells);
}

/* A deadline may be early, never late. */
static unsigned deadlines(const pp_scene *s, pp_renderer *r, pp_request q, uint64_t hidden) {
    unsigned slept = 0;
    for (uint64_t t = q.sample, end = t + 80; t < end; t++) {
        q.sample = t;
        uint64_t events, wake[3];
        uint32_t *now = draw(r, &q, &events, hidden);
        CHECK(!pp_next_filtered(r, &q, &wake[0], hidden, 0));
        CHECK(!pp_next_filtered(r, &q, &wake[1], hidden, 1));
        if (!hidden) {
            CHECK(!pp_next_change(s, &q, &wake[2]) && wake[2] == wake[1]);
            CHECK(!pp_next_visual_change(s, &q, &wake[2]) && wake[2] == wake[0]);
        }
        size_t bytes = 4 * q.output_width * q.output_height;
        for (int with = 0; with < 2; with++) {
            /* Zero holds for good: the joint cycle is 36 samples. */
            uint64_t quiet = wake[with] ? wake[with] : 73;
            for (uint64_t d = 1; d < quiet; d++) {
                pp_request later = q;
                later.sample = t + d;
                uint64_t then;
                uint32_t *image = draw(r, &later, &then, hidden);
                CHECK(!memcmp(image, now, bytes));
                if (with) CHECK(then == events);
                free(image);
            }
            if (wake[with] != 1) slept++;
        }
        free(now);
    }
    return slept;
}

static void api(const pp_scene *s, const uint8_t *bytes, size_t n) {
    pp_scene_info info;
    CHECK(!pp_describe(s, &info));
    uint64_t w = info.width, h = info.height, area = w * h;
    pp_work work;
    CHECK(!pp_describe_work(s, &work));
    printf("work %" PRIu64 " %" PRIu64 " %" PRIu64 " %" PRIu64 "\n", work.max_spans,
           work.max_source_writes, work.max_wake_edges, work.max_wake_spans);

    /* Budgets and caller limits refuse one below and admit the exact figure. */
    pp_scene *again;
    pp_work budget = work;
    CHECK(!open_file(bytes, n, NULL, &budget, &again));
    pp_close(again);
    budget.max_source_writes--;
    CHECK(open_file(bytes, n, NULL, &budget, &again) == PP_LIMIT && !again);
    pp_limits limits = {64u << 20, area > UINT32_MAX ? UINT32_MAX : (uint32_t)area};
    CHECK(!open_file(bytes, n, &limits, NULL, &again));
    pp_close(again);
    limits.max_pixels--;
    CHECK(open_file(bytes, n, &limits, NULL, &again) == PP_LIMIT && !again);

    pp_renderer *general, *compact, *other;
    CHECK(!pp_create_renderer(s, &general));
    CHECK(!pp_create_layer_view(s, 320 * 180, &compact));

    /* Calls that need a canvas-sized buffer say so. */
    uint8_t pixel[4] = {0, 0, 0, 255};
    pp_target one = {pixel, 4, 4};
    uint32_t cell;
    const uint32_t *surface;
    pp_request q = {0, {0, 0, 1, 1}, 1, 1, NULL, 0};
    CHECK(pp_set_ground(general, &one) == PP_UNSUPPORTED);
    CHECK(pp_update_ground(general, q.world, &one) == PP_UNSUPPORTED);
    CHECK(pp_patch(general, &q, &cell, 1, &surface, NULL) == PP_UNSUPPORTED);
    CHECK(pp_patch_filtered(compact, &q, &cell, 1, &surface, NULL, 0) == PP_UNSUPPORTED);
    CHECK(pp_create_indexed_view(s, 1, &other) == PP_UNSUPPORTED && !other);

    uint64_t cw = w < 64 ? w : 64, ch = h < 36 ? h : 36;
    pp_request cases[] = {
        {0, {0, 0, w, h}, 320, 180, NULL, 0},
        {3, {w - cw, h - ch, cw, ch}, 64, 36, NULL, 0},
        {5, {w - cw, h - ch, cw, ch}, 192, 108, NULL, 0},
        {1, {0, 0, cw, ch}, 97, 20, NULL, 0},
        {7, {w / 2 - 31, h / 2 - 17, 101, 53}, 50, 77, NULL, 0},
        {UINT64_MAX - 90, {w - 200, h - 100, 200, 100}, 100, 50, NULL, 0},
        {2, {w / 3 - 20, h - 40, 100, 40}, 100, 40, NULL, 0},
        {9, {1, 1, 40, 20}, 40, 20, NULL, 0},
    };
    pp_gallery *gallery;
    CHECK(!pp_gallery_create(128u << 20, &gallery) && !pp_gallery_attach(gallery, s));
    unsigned slept = 0;
    uint32_t *prior = calloc(320 * 180, 4), *kept = calloc(320 * 180, 4), *before = malloc(4 * 320 * 180);
    CHECK(prior && kept && before);
    for (size_t i = 0; i < sizeof cases / sizeof *cases; i++) {
        pp_request c = cases[i];
        size_t bytes_out = 4 * c.output_width * c.output_height;
        pp_patch_layout layout = {0};
        /* Samples and hidden clocks in turn over one retained output. */
        for (int step = 0; step < 6; step++) {
            pp_request at = c;
            at.sample += step * 5;
            uint64_t hidden = step == 3 ? 1 : step == 4 ? 2 : 0;
            uint64_t events, same_events;
            uint32_t *want = draw(general, &at, &events, hidden);
            uint32_t *got = draw(compact, &at, &same_events, hidden);
            CHECK(!memcmp(got, want, bytes_out) && events == same_events);
            patched(general, &at, prior, before, NULL, !step, hidden, want);
            patched(compact, &at, kept, before, &layout, 0, hidden, want);
            free(got);
            free(want);
        }
        pp_gallery_plan plan;
        pp_gallery_view *view;
        const uint8_t *rgba;
        uint64_t events, direct;
        CHECK(!pp_gallery_acquire(gallery, s, &c, 1, 0, &plan, &view));
        CHECK(plan.width == c.output_width && plan.height == c.output_height);
        CHECK(plan.work.max_spans == work.max_spans && plan.additional_bytes < (1u << 20));
        CHECK(!pp_gallery_draw(view, &c, &rgba, &events));
        uint32_t *want = draw(general, &c, &direct, 0);
        CHECK(!memcmp(rgba, want, bytes_out) && events == direct);
        free(want);
        pp_gallery_release(view);
        for (uint64_t hidden = 0; hidden < 3; hidden++)
            slept += deadlines(s, general, c, hidden);
        /* Held clocks neither wake nor move. */
        pp_phase held[2] = {{2, 6}, {1, 2}};
        pp_request fixed = c;
        fixed.phases = held;
        fixed.phase_count = 2;
        uint64_t wake;
        CHECK(!pp_next_change(s, &fixed, &wake) && !wake);
        pp_request fitted;
        CHECK(!pp_fit_playback(s, &c, 4000, NULL, &fitted));
        CHECK(4 * fitted.output_width * fitted.output_height <= 4000);
        uint32_t *small = draw(compact, &fitted, NULL, 0);
        free(small);
    }
    CHECK(slept > 100);

    /* Controls agree with the events and poses the renderer used. */
    for (uint64_t t = 0; t < 80; t++) {
        pp_request c = cases[1];
        c.sample = t;
        pp_control_state state;
        uint64_t events;
        CHECK(!pp_control(s, &c, &state));
        uint32_t *image = draw(general, &c, &events, 0);
        free(image);
        CHECK(state.events == events && state.next > t);
        CHECK(state.poses[2].denominator == 6 && state.poses[2].numerator == (t % 12) / 2);
        CHECK(state.poses[4].denominator == 2 && state.poses[4].numerator == (t * 2 + 9) % 36 / 18);
    }

    /* The outside edges and the output and view limits. */
    q = (pp_request){0, {w - 1, h - 1, 2, 1}, 1, 1, NULL, 0};
    uint64_t wake;
    CHECK(pp_render(general, &q, &one, NULL) == PP_INVALID);
    CHECK(pp_next_change(s, &q, &wake) == PP_INVALID);
    q.world = (pp_rect64){0, 0, w, h};
    q.output_width = 321;
    q.output_height = 180;
    uint8_t *row = malloc(4 * 321 * 180);
    CHECK(row);
    pp_target big = {row, 4 * 321 * 180, 4 * 321};
    CHECK(pp_render(compact, &q, &big, NULL) == PP_LIMIT);
    CHECK(pp_next_filtered(compact, &q, &wake, 0, 1) == PP_LIMIT);
    q.output_width = 3441;
    CHECK(pp_render(general, &q, &big, NULL) == PP_INVALID);
    free(row);

    pp_gallery_usage usage;
    CHECK(!pp_gallery_measure(gallery, &usage));
    CHECK(usage.peak < (64u << 20));
    pp_gallery_destroy(gallery);

    /* Saved views keep large coordinates, and a slot redraws in place. */
    pp_edition edition;
    CHECK(!pp_open_edition(bytes, n, n, NULL, NULL, &edition, &again));
    for (size_t i = 0; i < sizeof cases / sizeof *cases; i++) {
        uint8_t record[PP_REQUEST_BYTES];
        size_t written;
        pp_phase storage[64];
        pp_request back;
        CHECK(!pp_save_request(&edition, &cases[i], record, sizeof record, &written));
        CHECK(!pp_restore_request(&edition, record, written, storage, &back));
        CHECK(back.sample == cases[i].sample && !memcmp(&back.world, &cases[i].world, sizeof back.world));
    }
    pp_close(again);
    CHECK(!pp_gallery_create(128u << 20, &gallery));
    pp_gallery_slot slot = {0};
    for (int i = 1; i < 3; i++) {
        pp_request c = cases[i];
        CHECK(!pp_gallery_replace(gallery, &slot, bytes, n, n, NULL, NULL, &c, 1, 0));
        uint64_t events;
        uint32_t *want = draw(general, &c, &events, 0);
        CHECK(!memcmp(slot.rgba, want, 4 * c.output_width * c.output_height) && slot.events == events);
        free(want);
    }
    CHECK(!pp_gallery_clear(gallery, &slot));
    pp_gallery_destroy(gallery);
    free(prior);
    free(kept);
    free(before);
    pp_destroy_renderer(general);
    pp_destroy_renderer(compact);
    printf("ok slept %u\n", slept);
}

static int compare(const void *a, const void *b) {
    double x = *(const double *)a, y = *(const double *)b;
    return x < y ? -1 : x > y;
}

static double now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
}

static double median(pp_renderer *r, pp_request q) {
    static double times[201];
    static uint8_t rgba[4 * 3440 * 1440];
    pp_target t = {rgba, sizeof rgba, 4 * q.output_width};
    for (int i = 0; i < 201; i++) {
        q.sample = i;
        double start = now();
        CHECK(!pp_render(r, &q, &t, NULL));
        times[i] = now() - start;
    }
    qsort(times, 201, sizeof *times, compare);
    return times[100];
}

static void timing(const uint8_t *bytes, size_t n) {
    double start = now();
    pp_scene *s;
    CHECK(!open_file(bytes, n, NULL, NULL, &s));
    double opened = now() - start;
    pp_scene_info info;
    CHECK(!pp_describe(s, &info));
    pp_renderer *r;
    CHECK(!pp_create_renderer(s, &r));
    uint64_t w = info.width, h = info.height;
    pp_request full = {0, {0, 0, w, h}, 1720, 720, NULL, 0};
    pp_request detail = {0, {w - 320, h - 180, 320, 180}, 1280, 720, NULL, 0};
    printf("%ux%u open %.3f ms, full %.3f ms, detail %.3f ms\n", info.width, info.height,
           opened, median(r, full), median(r, detail));
    pp_destroy_renderer(r);
    pp_close(s);
}

int main(int argc, char **argv) {
    CHECK(argc == 3);
    size_t n;
    uint8_t *bytes = load(argv[2], &n);
    if (!strcmp(argv[1], "time")) {
        timing(bytes, n);
        free(bytes);
        return 0;
    }
    pp_scene *s = NULL;
    if (!strcmp(argv[1], "gallery")) {
        pp_gallery *g;
        pp_edition edition;
        CHECK(!pp_gallery_create(256u << 20, &g));
        pp_result rc = pp_gallery_open_edition(g, bytes, n, n, NULL, NULL, &edition, &s);
        if (!rc) {
            CHECK(!pp_gallery_detach(g, s));
            pp_close(s);
        }
        pp_gallery_destroy(g);
        free(bytes);
        return rc;
    }
    pp_result rc = open_file(bytes, n, NULL, NULL, &s);
    if (!strcmp(argv[1], "open") || rc) {
        free(bytes);
        pp_close(s);
        return rc;
    }
    if (!strcmp(argv[1], "views")) views(s);
    else if (!strcmp(argv[1], "api")) api(s, bytes, n);
    else CHECK(0);
    pp_close(s);
    free(bytes);
    return 0;
}
