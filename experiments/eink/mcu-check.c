/* Runs the microcontroller objects built from Blood on an emulated Cortex-M and
 * prints each wake, for comparison with the native build. Blood has no bare
 * metal target, so the startup and file access come from C (semihosting).
 * mcu-check PAINTING.bin START WAKES STORY_SECONDS */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

extern uint32_t pp_open(const uint32_t *, size_t, const uint32_t *, size_t, const uint32_t *, size_t,
                        uint64_t *, size_t, uint8_t *, size_t);
extern uint32_t pp_update(const uint32_t *, size_t, const uint32_t *, size_t, const uint32_t *, size_t,
                          uint64_t *, size_t, uint8_t *, size_t, uint64_t, uint64_t, uint64_t, uint64_t *, size_t);
extern uint32_t pp_row(const uint32_t *, size_t, const uint32_t *, size_t, const uint32_t *, size_t,
                       uint64_t *, size_t, uint8_t *, size_t, uint64_t, uint32_t, uint32_t, uint32_t, uint8_t *, size_t);

static uint32_t words[1<<16];
static uint64_t table[257], plan[72];
static uint8_t bytes[8192], row[800];

/* Peak stack: paint the space below main, run, and see how far the paint was
 * overwritten. Both helpers reserve the same frame, so they overlap. */
#define DEEP 12288
static __attribute__((noinline)) void paint(void) { volatile uint8_t a[DEEP]; for (int i = 0; i < DEEP; i++) a[i] = 0xa5; }
static __attribute__((noinline)) int used(void) {
    volatile uint8_t a[DEEP]; int i = 0;
    while (i < DEEP && a[i] == 0xa5) i++;
    return DEEP - i;
}

int main(int argc, char **argv) {
    if (argc != 5) return 2;
    FILE *f = fopen(argv[1], "rb");
    if (!f) return 2;
    size_t n = fread(words, 4, 1<<16, f);
    fclose(f);
    static const uint32_t panel[17] = {800,480,2,1,8,1,180,6,8, 0,0xffffff};
    uint32_t clocks[128] = {0};
    for (unsigned c = 0; c < words[4]; c++) clocks[2*c] = 2;  /* hold */
    clocks[0] = 1; clocks[1] = (uint32_t)strtoul(argv[4], 0, 10);  /* clock 0 carries the story */
    int deepest = 0;
    paint();
    if (pp_open(words, n, panel, 17, clocks, 2*words[4], table, 257, bytes, sizeof bytes)) return 3;
    uint64_t now = strtoull(argv[2], 0, 10), shown = 0, expect = 0;
    for (int w = atoi(argv[3]); w; w--) {
        if (pp_update(words, n, panel, 17, clocks, 2*words[4], table, 257, bytes, sizeof bytes, now, shown, expect, plan, 72)) return 4;
        uint32_t hash = 2166136261u;
        printf("%lu %lu %lu %lu", (unsigned long)plan[0], (unsigned long)plan[1], (unsigned long)plan[2], (unsigned long)plan[3]);
        for (unsigned i = 0; i < plan[3]; i++) {
            uint64_t *r = plan + 4 + 4*i;
            printf(" %lu %lu %lu %lu", (unsigned long)r[0], (unsigned long)r[1], (unsigned long)r[2], (unsigned long)r[3]);
            for (uint32_t y = r[1]; y < r[1] + r[3]; y++) {
                if (pp_row(words, n, panel, 17, clocks, 2*words[4], table, 257, bytes, sizeof bytes, plan[0], y, r[0], r[0] + r[2], row, sizeof row)) return 5;
                for (unsigned x = 0; x < r[2]; x++) hash = (hash ^ row[x])*16777619u;
            }
        }
        printf(" %lu\n", (unsigned long)hash);
        int now_deep = used();
        if (now_deep > deepest) deepest = now_deep;
        shown = plan[0];
        expect = now = plan[2];
    }
    fprintf(stderr, "stack %d bytes %u\n", deepest, (unsigned)(2*words[1] + 2*800 + 1040));
    return 0;
}
