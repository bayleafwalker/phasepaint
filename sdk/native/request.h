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
pp_result pp_save_request(const pp_edition *, const pp_request *, uint8_t *, size_t capacity,
                          size_t *written);
/* On success the request borrows the caller's phase storage. */
pp_result pp_restore_request(const pp_edition *, const uint8_t *, size_t, pp_phase storage[64],
                             pp_request *);
#ifdef __cplusplus
}
#endif
#endif
