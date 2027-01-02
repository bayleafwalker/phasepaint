/* Phasepaint for slow panels: the device side. C99, no allocation, no OS calls.
 * All state lives in one caller-owned struct; the painting is read in place. */
#ifndef PP_EINK_CORE_H
#define PP_EINK_CORE_H
#include <stddef.h>
#include <stdint.h>

#define PP_MAX_W 1720     /* painting width */
#define PP_MAX_PANEL 1600 /* panel width */
#define PP_MAX_RECTS 16

enum { PP_LIVE, PP_STRETCH, PP_HOLD };

typedef struct { uint8_t mode; uint32_t value; } pp_clock;  /* stretch seconds or held sample */

typedef struct {
    uint16_t width, height;
    uint8_t colours, gray;        /* gray: match by luma only, and stretch the inks' range */
    uint8_t rgb[8][3];
    uint16_t xalign, yalign;
    uint32_t interval;            /* seconds between grid points */
    uint32_t block;               /* grid points per full-refresh block; 0: every refresh is full */
    uint8_t max_rects;
} pp_panel;

typedef struct { uint16_t x, y, w, h; } pp_rect;

typedef struct {
    uint64_t grid, next;          /* grid time to show; next time to wake */
    int full, count;
    pp_rect rect[PP_MAX_RECTS];
} pp_plan;

typedef struct {
    const uint32_t *data;         /* uncompressed LFB1/LFB2, little-endian words */
    pp_panel panel;
    pp_clock clock[64];
    uint32_t layer[64];           /* word offset of each layer */
    uint8_t lut[65][16];          /* ink, Bayer cell -> panel colour */
    uint32_t w, h, stride, hz, clocks, layers, scale, left, top;
    /* scratch: poses and one row of the painting and panel, old and new */
    uint16_t pose[2][64];
    uint8_t ink[2][PP_MAX_W];
    uint8_t out[2][PP_MAX_PANEL];
} pp_core;

/* clocks: one entry per program clock. Returns 0 on success. */
int pp_open(pp_core *p, const uint32_t *words, size_t count, const pp_panel *panel, const pp_clock *clocks);

/* now: UTC seconds. shown/expect: the grid time on the panel and the wake that was
 * planned, both kept across sleep; pass 0 for either if unknown. */
void pp_update(pp_core *p, uint64_t now, uint64_t shown, uint64_t expect, pp_plan *plan);

/* Panel colour indices for row y, columns [x0,x1), as the painting looks at grid time g. */
void pp_row(pp_core *p, uint64_t g, uint32_t y, uint32_t x0, uint32_t x1, uint8_t *out);
#endif
