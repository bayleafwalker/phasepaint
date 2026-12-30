#ifndef PP_STREAM_INTERNAL_H
#define PP_STREAM_INTERNAL_H
#include "panorama.h"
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
#endif
