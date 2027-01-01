#ifndef PP_REQUEST_H
#define PP_REQUEST_H
#include "media.h"
#ifdef __cplusplus
extern "C" {
#endif
#define PP_REQUEST_BYTES (48 + 64 * 56)
typedef struct {
    pp_media_info media;
    uint32_t width, height, crc;
} pp_edition;
/* Keep edition unchanged after a successful open. CRC detects mistakes only. */
pp_result pp_open_edition(const uint8_t *, size_t, size_t max_wire, const pp_limits *,
                          const pp_work *, pp_edition *, pp_scene **);
/* Decode and register an indexed, layered or panoramic edition. Panoramas
   require a NULL span work budget and use spatial work limits instead.
   The caller owns the returned scene. Detach it before pp_close. Failure
   leaves edition and existing registrations intact and clears *out. */
pp_result pp_gallery_open_edition(pp_gallery *,const uint8_t *,size_t,size_t max_wire,
    const pp_limits *,const pp_work *,pp_edition *,pp_scene **out);
/* Zero initialize. A live slot owns its registration, scene and exclusive
   view. Never copy or mutate these handles. Clear before destroying g.
   plan and events describe admission and the first frame. rgba is borrowed
   until the next draw, successful replacement or clear. Serialize reads
   with replacement. A single-pass draw may reuse the destination and
   exclude its existing allocation from plan.additional_bytes. */
typedef struct {
    pp_edition edition;
    pp_scene *scene;
    pp_gallery_view *view;
    pp_gallery_plan plan;
    const uint8_t *rgba;
    uint64_t events;
} pp_gallery_slot;
pp_result pp_gallery_replace(pp_gallery *,pp_gallery_slot *,const uint8_t *,size_t,
    size_t max_wire,const pp_limits *,const pp_work *,const pp_request *,uint32_t max_passes,int fit);
pp_result pp_gallery_clear(pp_gallery *,pp_gallery_slot *);
pp_result pp_save_request(const pp_edition *, const pp_request *, uint8_t *, size_t capacity,
                          size_t *written);
/* On success the request borrows the caller's phase storage. */
pp_result pp_restore_request(const pp_edition *, const uint8_t *, size_t, pp_phase storage[64],
                             pp_request *);
#ifdef __cplusplus
}
#endif
#endif
