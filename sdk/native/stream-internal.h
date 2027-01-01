#ifndef PP_STREAM_INTERNAL_H
#define PP_STREAM_INTERNAL_H
#include "panorama.h"
__attribute__((visibility("hidden"))) uint32_t pp_internal_archive(const uint8_t *, size_t, uint32_t offsets[257]);
__attribute__((visibility("hidden"))) uint32_t pp_internal_gallery_row(const uint8_t *, size_t, const uint8_t *, size_t);
__attribute__((visibility("hidden"))) uint32_t pp_internal_gallery_find(const uint8_t *, size_t, const uint8_t *, size_t);
__attribute__((visibility("hidden"))) uint32_t pp_internal_template_valid(const uint8_t *, size_t);
__attribute__((visibility("hidden"))) uint64_t pp_internal_column_hold(const uint8_t *, size_t, uint32_t, uint32_t);
__attribute__((visibility("hidden"))) uint32_t pp_internal_take_find(const uint8_t *, size_t, uint32_t, uint64_t);
__attribute__((visibility("hidden"))) uint64_t pp_internal_take_sample(uint64_t, uint64_t, uint32_t);
__attribute__((visibility("hidden"))) uint64_t pp_internal_take_deadline(uint64_t, uint64_t, uint64_t, uint32_t);
__attribute__((visibility("hidden"))) pp_result pp_internal_pan_patch(
    const pp_panorama *, const pp_request *, uint32_t **, size_t *,
    uint32_t *, size_t, uint32_t *, size_t, int, pp_panorama_state *);

// Exact read after the four-byte magic. A zero length verifies the trailer
// and rejects unused bytes before the scene is admitted.
typedef pp_result (*pp_read_exact)(void *, void *, size_t);
__attribute__((visibility("hidden"))) pp_result pp_internal_indexed(pp_read_exact, void *,
                                                                    int packed, size_t decoded,
                                                                    size_t hint, const pp_limits *,
                                                                    const pp_work *, pp_scene **);

// Transaction-local copy of the gallery account. Discard its resident
// count on return. Only successfully attached scenes become permanent.
typedef struct {
    pp_gallery_usage usage;
    int limited;
} pp_open_heap;
__attribute__((visibility("hidden"))) void *pp_internal_alloc(pp_open_heap *, size_t);
__attribute__((visibility("hidden"))) void pp_internal_observe(pp_gallery *, const pp_open_heap *);
__attribute__((visibility("hidden"))) pp_result pp_internal_load(
    pp_open_heap *, const uint8_t *, size_t, pp_read_exact, void *,
    const pp_limits *, const pp_work *, pp_scene **);
__attribute__((visibility("hidden"))) int pp_internal_exclusive(
    const pp_gallery *,const pp_scene *,const pp_gallery_view *);
__attribute__((visibility("hidden"))) pp_result pp_internal_pan_open(
    pp_open_heap *,const uint8_t *,size_t,pp_read_exact,void *,const pp_limits *,pp_panorama **);
__attribute__((visibility("hidden"))) size_t pp_internal_pan_bytes(const pp_panorama *);
__attribute__((visibility("hidden"))) pp_result pp_internal_reuse(
    pp_gallery_view *,const pp_scene *,const pp_request *,uint32_t,int,pp_gallery_plan *,uint64_t *);
#endif
