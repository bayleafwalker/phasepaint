// Test host for the real Blood play loop. Keep the loader and journal intact.
#define pp_now real_now
#define pp_wait real_wait
#define pp_open real_open
#define pp_close real_close
#define pp_present real_present
#define pp_visible real_visible
#include "platform.c"
#undef pp_now
#undef pp_wait
#undef pp_open
#undef pp_close
#undef pp_present
#undef pp_visible

static uint64_t stamp;
static uint32_t visible = 1;
uint64_t pp_now(void) { return stamp; }
uint32_t pp_visible(void) { return visible; }
uint32_t pp_open(void) { return 1; }
void pp_close(void) {}
uint32_t pp_wait(int32_t timeout) {
    uint32_t event;
    printf("wait %d\n", timeout);
    if (scanf("%" SCNu64 " %u %u", &stamp, &event, &visible) != 3) return 1;
    return event;
}
uint32_t pp_present(const uint32_t *pixels, size_t n, const uint64_t *damage,
                    size_t bands, uint64_t start, uint64_t tick, uint64_t hz, uint64_t prior) {
    static uint32_t held[WIDTH*HEIGHT];
    static uint64_t last = UINT64_MAX;
    for (size_t i=0; i<n; i++) {
        if (last != prior || (damage[i/WIDTH/24] & (UINT64_C(1) << (i%WIDTH/32))))
            held[i] = pixels[i];
        if (held[i] != pixels[i]) {
            fprintf(stderr, "Missing damage at %zu on tick %" PRIu64 "\n", i, tick);
            return 0;
        }
    }
    last = tick;
    printf("draw %" PRIu64 " %" PRIu64 " %lu\n", tick, hz,
           crc32(0, (const Bytef *)pixels, n*sizeof(*pixels)));
    return 1;
}
