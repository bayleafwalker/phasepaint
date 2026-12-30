#include "night.h"
#include "../native/wire-internal.h"

// The reviewed SP01 extensions are identified by an eight-byte descriptor.
// The package may rename a work, but cannot supply shader code or uniforms.
int pp_night_restore(const uint8_t *wire, size_t size, const uint8_t *record, size_t length,
                     pp_night_view *out) {
    if (!wire || !out || size > PP_NIGHT_MAX_WIRE || length != 48)
        return 0;
    const uint8_t *data = wire, *meta;
    size_t n = size, len;
    if (!unwrap(&data, &n, &meta, &len))
        return 0;
    pp_edition edition = {.media = {.wire_bytes = size}, .crc = crc32(0, wire, size)};
    if (meta && !metadata(meta, len, &edition.media))
        return 0;
    uint8_t descriptor[9];
    if (n >= 2 && data[0] == 31 && data[1] == 139) {
        z_stream z = {.next_in = (Bytef *)data, .avail_in = n,
                      .next_out = descriptor, .avail_out = sizeof descriptor};
        if (inflateInit2(&z, 31) != Z_OK)
            return 0;
        int valid = inflate(&z, Z_FINISH) == Z_STREAM_END && !z.avail_in && z.total_out == 8;
        inflateEnd(&z);
        if (!valid)
            return 0;
        data = descriptor;
        n = 8;
    }
    if (n != 8 || memcmp(data, "SP01", 4))
        return 0;
    uint32_t id = word(data + 4);
    if (id != 1 && id != 2)
        return 0;
    pp_night_profile profile = id == 1 ? PP_MAIL : PP_FIELD;
    edition.width = profile == PP_MAIL ? 68800 : 3440000;
    edition.height = profile == PP_MAIL ? 28800 : 1440000;
    pp_phase holds[64];
    pp_request q;
    if (restore_record(&edition, record, length, holds, &q) != PP_OK)
        return 0;
    *out = (pp_night_view){q.sample, q.world.x, q.world.y, q.world.width, q.world.height,
                           q.output_width, q.output_height, profile};
    return 1;
}
