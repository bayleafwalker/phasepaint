// Shared package framing and request validation for CPU and trusted GPU hosts.
#ifndef PP_WIRE_INTERNAL_H
#define PP_WIRE_INTERNAL_H
#include "request.h"
#include "package-internal.h"
#include "surface.h"
#include <stdio.h>
#include <stdlib.h>
#include <zlib.h>

static pp_result restore_record(const pp_edition *e, const uint8_t *b, size_t n, pp_phase storage[64],
                             pp_request *out) {
    if (!e || !b || !storage || !out || n < 48 || n > PP_REQUEST_BYTES || (n - 48) % 56 ||
        e->media.clocks > 64 || memcmp(b, "PR01", 4) || word(b + 4) != e->crc ||
        word(b + 8) != e->media.wire_bytes || word(b + n - 4) != crc32(0, b, n - 4))
        return PP_INVALID;
    pp_request q = {word(b + 12) | ((uint64_t)word(b + 16) << 32),
                    {word(b + 20), word(b + 24), word(b + 28), word(b + 32)},
                    word(b + 36),
                    word(b + 40),
                    storage,
                    0};
    if (!pp_view_fits(&q, e->width, e->height))
        return PP_INVALID;
    pp_phase pairs[64] = {0};
    for (size_t at = 44; at < n - 4; at += 56) {
        unsigned i = q.phase_count;
        while (i < e->media.clocks && memcmp(b + at, e->media.names[i], 48))
            i++;
        pp_phase p = {word(b + at + 48), word(b + at + 52)};
        if (i == e->media.clocks || p.numerator >= p.denominator)
            return PP_INVALID;
        pairs[i] = p;
        q.phase_count = i + 1;
    }
    memcpy(storage, pairs, sizeof pairs);
    *out = q;
    return PP_OK;
}
#endif
