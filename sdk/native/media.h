#ifndef PP_MEDIA_H
#define PP_MEDIA_H
#include "phasepaint.h"
#ifdef __cplusplus
extern "C" {
#endif
typedef struct {
    size_t wire_bytes, decoded_bytes;
    uint32_t packaged, compressed, clocks;
    char format[5], title[769], names[64][49];
} pp_media_info;
/* PI01 or PS01. The callback fills exactly n bytes at offset, returning PP_OK.
   max_read caps total input including the header. On success dst holds a
   PN01 program valid within the requested rectangle at any sample.
   Provide up to 3 MiB. On failure discard dst and *written is zero. */
typedef pp_result (*pp_read_at)(void *ctx, size_t offset, uint8_t *dst, size_t n);
pp_result pp_read_region(pp_read_at, void *ctx, size_t length, size_t max_read,
                         pp_rect64 rect, uint8_t *dst, size_t capacity, size_t *written);
/* As above with a 20-byte PV01 prefix enforcing the selected world bounds. */
pp_result pp_read_covered_region(pp_read_at, void *ctx, size_t length, size_t max_read,
                                 pp_rect64 rect, uint8_t *dst, size_t capacity, size_t *written);
/* Raw or gzip, optionally inside PP01. limits applies to decoded input.
   The caller owns the optional metadata copy. Failure clears *out and
   leaves metadata untouched. A NULL work budget uses profile limits. */
pp_result pp_open_media(const uint8_t *, size_t, size_t max_wire, const pp_limits *,
                        const pp_work *, pp_media_info *, pp_scene **out);
#ifdef __cplusplus
}
#endif
#endif
