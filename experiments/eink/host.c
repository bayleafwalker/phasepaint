/* Native stand-in for the board: one wake per process, so nothing survives in RAM.
 * host PROGRAM "W H COLOURS GRAY XALIGN YALIGN INTERVAL BLOCK RECTS" RGBHEX,... CLOCKS NOW SHOWN EXPECT [measure]
 * CLOCKS is like s5760,h0,l. Output: "grid full next count", then each "x y w h" and its bytes. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <ucontext.h>
#include "core.h"

static pp_core core;
static pp_plan plan;
static uint64_t now, shown, expect;
static uint8_t row[PP_MAX_PANEL];
static ucontext_t home, away;
static unsigned char stack[65536];
static void wake(void) { pp_update(&core, now, shown, expect, &plan); }

int main(int argc, char **argv) {
    if (argc < 8) return 2;
    static uint32_t words[1<<20];
    FILE *f = fopen(argv[1], "rb");
    if (!f) return 2;
    size_t count = fread(words, 4, 1<<20, f);
    fclose(f);
    unsigned v[9];
    if (sscanf(argv[2], "%u %u %u %u %u %u %u %u %u", v, v+1, v+2, v+3, v+4, v+5, v+6, v+7, v+8) != 9) return 2;
    pp_panel panel = {.width = v[0], .height = v[1], .colours = v[2], .gray = v[3], .xalign = v[4],
                      .yalign = v[5], .interval = v[6], .block = v[7], .max_rects = v[8]};
    char *s = argv[3];
    for (int i = 0; i < panel.colours && *s; i++) {
        unsigned long c = strtoul(s, &s, 16);
        panel.rgb[i][0] = c>>16; panel.rgb[i][1] = c>>8; panel.rgb[i][2] = c;
        if (*s) s++;
    }
    pp_clock clocks[64] = {{0,0}};
    s = argv[4];
    for (int i = 0; i < 64 && *s; i++) {
        clocks[i].mode = *s == 's' ? PP_STRETCH : *s == 'h' ? PP_HOLD : PP_LIVE;
        clocks[i].value = strtoul(s+1, &s, 10);
        if (*s) s++;
    }
    now = strtoull(argv[5], 0, 10); shown = strtoull(argv[6], 0, 10); expect = strtoull(argv[7], 0, 10);
    if (pp_open(&core, words, count, &panel, clocks)) return 3;

    memset(stack, 0xa5, sizeof stack);
    getcontext(&away);
    away.uc_stack.ss_sp = stack; away.uc_stack.ss_size = sizeof stack; away.uc_link = &home;
    makecontext(&away, wake, 0);
    swapcontext(&home, &away);
    if (argc > 8) {
        size_t unused = 0;
        while (unused < sizeof stack && stack[unused] == 0xa5) unused++;
        fprintf(stderr, "context %zu stack %zu row %u\n", sizeof core, sizeof stack - unused, (unsigned)panel.width);
    }
    printf("%llu %d %llu %d\n", (unsigned long long)plan.grid, plan.full, (unsigned long long)plan.next, plan.count);
    for (int i = 0; i < plan.count; i++) {
        pp_rect r = plan.rect[i];
        printf("%u %u %u %u\n", r.x, r.y, r.w, r.h);
        for (uint32_t y = r.y; y < (uint32_t)r.y + r.h; y++) {
            pp_row(&core, plan.grid, y, r.x, r.x + r.w, row);
            fwrite(row, 1, r.w, stdout);
        }
    }
    return 0;
}
