#ifndef PP_PANORAMA_H
#define PP_PANORAMA_H
#include "phasepaint.h"
#ifdef __cplusplus
extern "C" {
#endif

typedef struct pp_panorama pp_panorama;
typedef struct {
    uint64_t writes, edges;
} pp_panorama_work;
/* Decoded PN01 or PV01. Immutable after open. All dimensions in info are world
   dimensions. A phase prefix can include {0,0} to keep a clock running. */
pp_result pp_panorama_open(const uint8_t *, size_t, pp_panorama **);
pp_result pp_panorama_open_limited(const uint8_t *, size_t, const pp_limits *, pp_panorama **);
/* Borrow until pp_close. NULL for non-spatial scenes. */
const pp_panorama *pp_scene_panorama(const pp_scene *);
const char *pp_panorama_title(const pp_panorama *);
void pp_panorama_close(pp_panorama *);
/* World-space coverage, including all clock positions. PN01 covers its world. */
pp_result pp_panorama_coverage(const pp_panorama *, pp_rect64 *);
/* Nonempty PN01 world rectangles, up to 128, in arbitrary order. */
int pp_coverage_contains(const pp_rect64 *, size_t count, pp_rect64 view);
int pp_panorama_contains(const pp_panorama *, pp_rect64);
pp_result pp_panorama_describe(const pp_panorama *, pp_scene_info *);
pp_result pp_panorama_clock(const pp_panorama *, uint32_t, char name[49], uint32_t *period);
/* Estimate includes the clear. Zero wake delta means held to the end of
   sample time. Supply NULL budget for profile ceilings. */
pp_result pp_panorama_estimate(const pp_panorama *, const pp_request *, pp_panorama_work *);
/* Conservative for every sample with the same viewport, output and phase
   holds. PP_LIMIT can mean the bound is too loose to certify playback. */
pp_result pp_panorama_playback(const pp_panorama *, const pp_request *, pp_panorama_work *);
/* All CPU profiles. Find the first playback grid within max_output_bytes
   (packed RGBA) and scene limits. PN01 may also supply tighter work limits.
   Output borrows the same phase array. In-place use is allowed. No draw.
   On failure the output request is unchanged. */
pp_result pp_fit_playback(const pp_scene *, const pp_request *, uint64_t max_output_bytes,
                          const pp_panorama_work *, pp_request *out);
/* One zeroed state per exclusive, retained PN01 output. Reset after any
   external write or scene change. The same packed pixels and clipped
   8x8 damage cells as pp_patch_view. rows_drawn counts recomposed rows. */
typedef struct {
    pp_rect64 camera;
    uint32_t width, height, rows_drawn, steps[32];
} pp_panorama_state;
pp_result pp_update_panorama(pp_renderer *, const pp_request *, uint32_t *prior, size_t length,
                             uint32_t *cells, size_t count, pp_panorama_state *state);
pp_result pp_panorama_next(const pp_panorama *, const pp_request *, uint64_t *delta);
pp_result pp_panorama_render(const pp_panorama *, const pp_request *, const pp_panorama_work *,
                             const pp_target *);
#ifdef __cplusplus
}
#endif
#endif
