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
/* TK01 camera edits, TD01 dense or TC01 sparse signal holds.
   Keep the edition, validated take and bytes alive and immutable.
   Pass hz from pp_describe on the corresponding scene. Returned requests
   borrow caller phase storage. Neither operation allocates a surface. */
#define PP_TAKE_BYTES (8u << 20)
typedef struct {
    const pp_edition *edition;
    const uint8_t *bytes;
    size_t size;
    uint32_t count, hz;
} pp_take;
pp_result pp_open_take(const pp_edition *, uint32_t hz, const uint8_t *, size_t, pp_take *);
pp_result pp_take_at(const pp_take *, uint64_t us, pp_phase storage[64], pp_request *);
/* TM01 binds the exact take bytes to an absolute position. Supply a live
   validated take. Restoring leaves the destination unchanged on failure. */
#define PP_TAKE_MARK_BYTES 48u
pp_result pp_save_take_mark(const pp_take *, uint64_t us, uint8_t *, size_t capacity);
pp_result pp_restore_take_mark(const pp_take *, const uint8_t *, size_t length, uint64_t *us);
/* TG01. Extract a TM01 for the named member and exact painting bytes.
   Use pp_restore_take_mark with the validated recording before seeking. */
#define PP_GALLERY_MARK_MAX (12u + 128u * 144u)
pp_result pp_gallery_mark_find(const uint8_t *, size_t, const char *key,
    const uint8_t *painting, size_t painting_size, uint8_t mark[PP_TAKE_MARK_BYTES]);
/* Advance all rows in place, saturating each independently at UINT64_MAX.
   No painting data required. Invalid input remains unchanged. */
pp_result pp_gallery_mark_advance(uint8_t *, size_t, uint64_t elapsed_us);
/* Canonical stored gallery ZIP. Caller owns the archive and output array.
   On success, *count entries borrow immutable archive bytes in display order.
   Limits apply per decoded scene. Only one is opened at a time. Failure
   leaves the outputs unchanged. Supply separate, non-overlapping buffers. */
#define PP_BACKUP_BYTES ((64u << 20) + (80u << 10))
typedef struct {
    char key[65];
    const uint8_t *painting, *recording;
    size_t painting_size, recording_size;
    uint64_t us;
} pp_backup_member;
pp_result pp_backup_open(const uint8_t *, size_t, const pp_limits *,
    pp_backup_member *, size_t capacity, size_t *count);
/* Validate all members before advancing in place. Discard old views first.
   Failure leaves the archive unchanged. */
pp_result pp_backup_advance(uint8_t *, size_t, const pp_limits *, uint64_t elapsed_us);
/* Absolute microseconds. Zero means no later key or reachable deadline. */
pp_result pp_take_next(const pp_take *, const pp_scene *, uint64_t us, int include_events, uint64_t *next);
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
