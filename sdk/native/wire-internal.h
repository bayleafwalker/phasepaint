// Shared package framing and request validation for CPU and trusted GPU hosts.
#ifndef PP_WIRE_INTERNAL_H
#define PP_WIRE_INTERNAL_H
#include "request.h"
#include "strings-json.h"
#include "surface.h"
#include <stdio.h>
#include <stdlib.h>
#include <zlib.h>

static uint32_t word(const uint8_t *p) {
    return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24;
}
static int metadata(const uint8_t *bytes, size_t len, pp_media_info *m) {
    reader r = {bytes, bytes + len, 0,NULL};
    int title = 0, clocks = 0;
    take(&r, '{');
    if (peek(&r) != '}')
        for (;;) {
            char key[19];
            if (!text(&r, key, 6, 0))
                return 0;
            take(&r, ':');
            if (!strcmp(key, "title") && !title) {
                title = 1;
                if (!text(&r, m->title, 256, 0))
                    return 0;
            } else if (!strcmp(key, "clocks") && !clocks) {
                clocks = 1;
                take(&r, '[');
                for (unsigned i = 0; i < m->clocks; i++) {
                    if (i)
                        take(&r, ',');
                    if (!text(&r, m->names[i], 48, 1))
                        return 0;
                    for (unsigned j = 0; j < i; j++)
                        if (!strcmp(m->names[i], m->names[j]))
                            return 0;
                }
                take(&r, ']');
            } else
                return 0;
            if (peek(&r) == '}')
                break;
            take(&r, ',');
        }
    take(&r, '}');
    return !r.bad && peek(&r) == -1;
}

static int unwrap(const uint8_t **data, size_t *size, const uint8_t **header, size_t *length) {
    const uint8_t *b = *data, *meta = NULL;
    size_t n = *size, len = 0;
    if (n < 4)
        return 0;
    if (!memcmp(b, "PP01", 4)) {
        if (n < 48 || word(b + 4) != n || word(b + 8) != 2 || word(b + 12) ||
            memcmp(b + 16, "META", 4) || word(b + 20) != 48 || memcmp(b + 32, "DATA", 4))
            return 0;
        len = word(b + 24);
        if (!len || len > 8192 || 48 + len >= n || word(b + 36) != 48 + len ||
            word(b + 40) != n - 48 - len)
            return 0;
        meta = b + 48;
        if (crc32(0, meta, len) != word(b + 28) ||
            crc32(0, meta + len, n - 48 - len) != word(b + 44))
            return 0;
        b = meta + len;
        n -= 48 + len;
    }
    *data = b;
    *size = n;
    *header = meta;
    *length = len;
    return 1;
}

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
