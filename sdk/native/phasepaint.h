#ifndef PHASEPAINT_H
#define PHASEPAINT_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

#define PP_ABI_VERSION 1u
typedef struct pp_scene pp_scene;
typedef struct pp_renderer pp_renderer;
typedef enum { PP_OK, PP_INVALID, PP_UNSUPPORTED, PP_LIMIT, PP_NOMEM, PP_INTERNAL } pp_result;
typedef struct { size_t max_bytes; uint32_t max_pixels; } pp_limits;
typedef struct { uint32_t width, height, hz, clocks, layers, events; } pp_scene_info;
typedef struct { uint64_t x, y, width, height; } pp_rect64;
typedef struct { uint32_t numerator, denominator; } pp_phase;
typedef struct {
    uint64_t sample;
    pp_rect64 world;
    uint32_t output_width, output_height;
    const pp_phase *phases;
    uint32_t phase_count;
} pp_request;
typedef struct { uint8_t *rgba; size_t capacity, stride; } pp_target;

/* Draw one opaque layer over a packed frame. Nonzero clear replaces the
   background first. Supply disjoint frame and span arrays, even when empty. */
pp_result pp_ink(uint32_t *frame,size_t area,uint32_t width,uint32_t clear,
                 uint32_t ink,const uint32_t *runs,size_t words);
uint32_t pp_abi_version(void);
/* LFB2 and LFD2 carry canvases up to 1,048,576 on an edge and UINT32_MAX
   pixels. Nothing is allocated in proportion to their area. Calls that need
   a canvas-sized buffer return PP_UNSUPPORTED for them: pp_set_ground,
   pp_update_ground, pp_patch and pp_patch_filtered. Their hidden-clock
   masks need no ground.
   Input is uncompressed LFB1, LFB2, LFD1, LFD2, QFP1, QFP2 or PN01/PV01. For PN01 max_pixels limits
   destination area. Layer-only operations do not apply to spatial scenes. NULL limits select the profile maxima.
   The immutable scene owns a copy. Close after destroying all renderers. */
pp_result pp_open(const uint8_t *, size_t, const pp_limits *, pp_scene **);
/* Conservative per draw and per destination deadline bounds. All four
   fields are counts. Zero is a literal ceiling, NULL means no ceiling. */
typedef struct {
    uint64_t max_spans, max_source_writes, max_wake_edges, max_wake_spans;
} pp_work;
/* Serialized native gallery. Includes registered decoded scenes once, all
   SDK object allocations, compact scratch and tightly packed RGBA output.
   Opening is counted through pp_gallery_open_edition and pp_gallery_replace.
   Excludes host copies, allocator overhead and stack. */
typedef struct pp_gallery pp_gallery;
typedef struct pp_gallery_view pp_gallery_view;
typedef struct {
    uint64_t limit, resident, peak;
} pp_gallery_usage;
typedef struct {
    uint32_t width, height, passes;
    uint64_t scratch_bytes, output_bytes, additional_bytes, resident_after;
    pp_work work;
} pp_gallery_plan;
pp_result pp_gallery_create(uint64_t bytes, pp_gallery **out);
pp_result pp_gallery_measure(const pp_gallery *, pp_gallery_usage *out);
/* Borrow a decoded indexed, layered or panoramic scene until detach or gallery destruction.
   Duplicate attachments are invalid. Detach after releasing all its views. */
pp_result pp_gallery_attach(pp_gallery *, const pp_scene *);
pp_result pp_gallery_detach(pp_gallery *, const pp_scene *);
/* For both functions max_passes is 1..64 (layered and panoramic use one).
   fit=0 requires exact dimensions, fit=1 allows the PR01 scaling sequence.
   Acquire repeats preflight against current usage. No input pointers retained
   except the registered scene. Set the request output size to the plan's
   width and height before drawing. For panoramas, checks all-sample work
   for this camera and holds. The span work field stays zero. Query
   pp_panorama_playback for spatial write and edge counts. */
pp_result pp_gallery_preflight(const pp_gallery *, const pp_scene *, const pp_request *,
    uint32_t max_passes, int fit, pp_gallery_plan *);
pp_result pp_gallery_acquire(pp_gallery *, const pp_scene *, const pp_request *,
    uint32_t max_passes, int fit, pp_gallery_plan *, pp_gallery_view **out);
/* Returned pixels belong to the view until its next draw or release.
   The output size stays fixed. Camera, sample and holds can change. */
pp_result pp_gallery_draw(pp_gallery_view *, const pp_request *, const uint8_t **rgba, uint64_t *events);
void pp_gallery_release(pp_gallery_view *);
void pp_gallery_destroy(pp_gallery *);

pp_result pp_describe_work(const pp_scene *, pp_work *);
pp_result pp_open_bounded(const uint8_t *, size_t, const pp_limits *, const pp_work *, pp_scene **);
pp_result pp_describe(const pp_scene *, pp_scene_info *);
pp_result pp_event_name(const pp_scene *, uint32_t index, char name[49]);
pp_result pp_create_renderer(const pp_scene *, pp_renderer **);
/* Layered paintings only. Reserve four bytes per output pixel up to source
   area. The output cap is inclusive. Optional grounds require one full
   source copy. Source patches require a general renderer. */
pp_result pp_create_layer_view(const pp_scene *, uint32_t max_pixels, pp_renderer **);
/* QFP only. Reserve 12 bytes per maximum output pixel, plus a fixed
   renderer header. Requests exceeding the cap (1..131072) return PP_LIMIT.
   The renderer borrows the scene index. Destroy it before closing the scene. */
pp_result pp_create_indexed_view(const pp_scene *, uint32_t max_pixels, pp_renderer **);
/* QFP only. Bound output and compact scratch separately. The sampled grid
   uses min(world,output) on each axis. Reserve 12 bytes per grid cell,
   up to 131072 cells. The caller still supplies the complete output. */
pp_result pp_create_indexed_grid(const pp_scene *, uint32_t max_output_pixels,
                                 uint32_t max_grid_pixels, pp_renderer **);
/* QFP only. Fit the original camera into both a packed RGBA byte budget
   and 1..131072 compact grid cells. No allocation. On failure out is
   unchanged. The request and out may alias. */
pp_result pp_fit_indexed_grid(const pp_scene *, const pp_request *, uint64_t max_output_bytes,
                              uint32_t max_grid_pixels, pp_request *out);
/* Opt into 1..64 passes. Each pass must fit at least one sampled row.
   The same per-pass grid and pass limit apply at fit and render. */
pp_result pp_create_indexed_strips(const pp_scene *, uint32_t max_output_pixels,
    uint32_t max_grid_pixels, uint32_t max_strips, pp_renderer **);
pp_result pp_fit_indexed_strips(const pp_scene *, const pp_request *, uint64_t max_output_bytes,
    uint32_t max_grid_pixels, uint32_t max_strips, pp_request *out);
/* Preflight the exact indexed camera without allocation. Charge the span
   bound at max_strips, report actual passes. Both outputs unchanged on error. */
pp_result pp_indexed_work(const pp_scene *, const pp_request *, uint32_t max_grid_pixels,
    uint32_t max_strips, pp_work *work, uint32_t *passes);
/* Copies opaque source-sized RGBA rows. NULL restores the flat background.
   Invalid input leaves the previous ground intact. */
pp_result pp_set_ground(pp_renderer *, const pp_target *);
/* Copy an opaque, rect-sized RGBA source into the existing ground at rect.
   Row zero starts at src->rgba. Updates accumulate until the next patch.
   Invalid input changes neither the ground nor pending damage. */
pp_result pp_update_ground(pp_renderer *, pp_rect64 rect, const pp_target *src);
/* Per-renderer calls must be serialized. A phase prefix holds selected
   clocks. Omitted entries and {0,0} follow the sample. Surface and event bits are caller-owned. */
/* A set bit suppresses all strokes of that clock for this draw only.
   Requires an opaque ground for nonzero masks. Events are unchanged. */
pp_result pp_render_filtered(pp_renderer *, const pp_request *, const pp_target *, uint64_t *event_bits, uint64_t hidden);
pp_result pp_render(pp_renderer *, const pp_request *, const pp_target *, uint64_t *event_bits);
/* Layered, PN01 and QFP projected patches, including compact views.
   PN01 retains up to 1 MiB strip scratch after a non-reset patch.
   PN01 and QFP accept no hidden clocks and return zero event bits. Supply disjoint
   caller-owned packed RGBA words (w*h) and ceil(w/8)*ceil(h/8) cells.
   Set reset=1 on first use, resize or lost contents, otherwise 0.
   On success prior holds the complete image. Cells are 1 for reset or
   any changed pixel in the clipped block and 0 otherwise. */
pp_result pp_patch_view(pp_renderer *, const pp_request *, uint32_t *prior, size_t length,
                        uint32_t *cells, size_t count, int reset, uint64_t *event_bits, uint64_t hidden);
/* Keep one zero-initialized layout with each retained output. Zero it
   again whenever its pixels are lost or modified. The renderer tracks
   size changes and reuses equal pixel footprints between camera moves.
   Same lengths, ownership, masks and event contract as pp_patch_view. */
typedef struct { uint32_t width, height, cols, rows; } pp_patch_layout;
pp_result pp_patch_sequence(pp_renderer *, const pp_request *, uint32_t *prior, size_t length,
                            uint32_t *cells, size_t count, pp_patch_layout *layout,
                            uint64_t *event_bits, uint64_t hidden);
/* QFP only. Zero-initialize one state per destination and clear it after
   any external write. On success full=1 means the entire image was drawn
   and cells is untouched. Otherwise cells holds exact 8x8 damage.
   Supply the same disjoint prior and cells buffers as pp_patch_sequence. */
typedef struct {
    pp_patch_layout layout;
    pp_rect64 camera;
    uint32_t probes[256], full;
} pp_indexed_state;
pp_result pp_update_indexed(pp_renderer *, const pp_request *, uint32_t *prior, size_t length,
                            uint32_t *cells, size_t count, pp_indexed_state *state);
/* Full-size incremental render. Supply ceil(width/8)*ceil(height/8)
   u32 cells in row order. A set cell covers the clipped 8x8 block.
   Surface is borrowed and read-only until the next render or destruction.
   A full render or pp_set_ground invalidates history. pp_update_ground
   keeps history and includes the changed region in the next patch. */
pp_result pp_patch(pp_renderer *, const pp_request *, uint32_t *cells, size_t count,
                   const uint32_t **surface, uint64_t *event_bits);
/* Same visibility mask as pp_render_filtered. A following pp_patch
   restores every hidden clock, reporting the newly visible cells. */
pp_result pp_patch_filtered(pp_renderer *, const pp_request *, uint32_t *cells, size_t count,
                            const uint32_t **surface, uint64_t *event_bits, uint64_t hidden);
/* Expand a complete pp_patch surface (cols * rows words) and its source
   cell mask into an equal or larger packed output. Use disjoint buffers.
   Pass reset=1 on first use, changed geometry or lost output. For reset=0
   the source mask must cover every difference since the preceding output.
   Destination cells describe exact visible changes except on reset. */
pp_result pp_expand_patch(const uint32_t *source,uint32_t cols,uint32_t rows,
                          const uint32_t *damage,size_t damage_count,
                          uint32_t *prior,size_t length,uint32_t width,uint32_t height,
                          uint32_t *cells,size_t count,int reset);
/* Earliest possible pose or event edge, in samples from now. Zero means
   held through UINT64_MAX, or awaiting the next external phase update. */
pp_result pp_next_change(const pp_scene *, const pp_request *, uint64_t *delta);
/* Skip event boundaries when the host only needs the selected picture. */
pp_result pp_next_visual_change(const pp_scene *, const pp_request *, uint64_t *delta);
/* Use the visibility rules of pp_render_filtered. include_events must be
   zero or one. Hidden ink does not hide events on the same clock. */
pp_result pp_next_filtered(const pp_renderer *, const pp_request *, uint64_t *delta,
                           uint64_t hidden, int include_events);
/* Evaluate ordered layer poses and event membership without drawing.
   Only sample and the optional phase prefix are read from the request.
   Omitted clocks and {0,0} follow the sample clock. Other fractions are
   held. Poses are {selected index, count}. next is an absolute conservative
   wake sample (zero if none). layers and edges mark simultaneous deadlines. */
typedef struct {
    pp_phase poses[64];
    uint64_t events, next, layers, edges;
} pp_control_state;
pp_result pp_control(const pp_scene *, const pp_request *, pp_control_state *);
void pp_destroy_renderer(pp_renderer *);
void pp_close(pp_scene *);
#ifdef __cplusplus
}
#endif
#endif
