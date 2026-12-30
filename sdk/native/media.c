#include "panorama.h"
#include "request.h"
#include "stream-internal.h"
#include "strings-json.h"
#include "surface.h"
#include <stdio.h>
#include <stdlib.h>
#include <zlib.h>

static uint32_t word(const uint8_t *p) {
    return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24;
}
static int metadata(const uint8_t *bytes, size_t len, pp_media_info *m) {
    reader r = {bytes, bytes + len, 0};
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
static int bindings(pp_scene *scene, pp_media_info *m, const uint8_t *meta, size_t len) {
    pp_scene_info info;
    if (pp_describe(scene, &info) || info.clocks > 64)
        return 0;
    m->clocks = info.clocks;
    for (unsigned i = 0; i < m->clocks; i++)
        snprintf(m->names[i], 49, "clock-%u", i);
    if (meta && !metadata(meta, len, m))
        return 0;
    const pp_panorama *p = pp_scene_panorama(scene);
    if (p) {
        const char *title = pp_panorama_title(p);
        if (meta && strcmp(title, m->title))
            return 0;
        strcpy(m->title, title);
        for (unsigned i = 0; i < m->clocks; i++) {
            char name[49];
            uint32_t period;
            if (pp_panorama_clock(p, i, name, &period) || (meta && strcmp(name, m->names[i])))
                return 0;
            strcpy(m->names[i], name);
        }
    }
    // PR01 stores the first 48 bytes of each slot including zero padding.
    for (unsigned i = 0; i < m->clocks; i++) {
        size_t used = strlen(m->names[i]);
        memset(m->names[i] + used, 0, 49 - used);
    }
    return 1;
}
typedef struct {
    z_stream z;
    size_t size;
    int ended;
} inflater;

static pp_result read_exact(void *ctx, void *dest, size_t len) {
    inflater *in = ctx;
    z_stream *z = &in->z;
    if (len > in->size - z->total_out || (len && in->ended))
        return PP_INVALID;
    uint8_t spare;
    z->next_out = len ? dest : &spare;
    z->avail_out = len ? len : 1;
    if (!in->ended) {
        int rc = inflate(z, len ? Z_NO_FLUSH : Z_FINISH);
        if (rc == Z_MEM_ERROR)
            return PP_NOMEM;
        if (rc != Z_OK && rc != Z_STREAM_END)
            return PP_INVALID;
        in->ended = rc == Z_STREAM_END;
    }
    if (len)
        return z->avail_out ? PP_INVALID : PP_OK;
    return in->ended && !z->avail_in && z->total_out == in->size ? PP_OK : PP_INVALID;
}

static pp_result compressed(const uint8_t *b, size_t n, pp_media_info *m, const pp_limits *limits,
                            const pp_work *work, pp_scene **out) {
    inflater in = {.z = {.next_in = (Bytef *)b, .avail_in = n}, .size = m->decoded_bytes};
    int init = inflateInit2(&in.z, 16 + MAX_WBITS);
    if (init != Z_OK)
        return init == Z_MEM_ERROR ? PP_NOMEM : PP_INVALID;
    pp_result rc = read_exact(&in, m->format, 4);
    if (!rc && (!memcmp(m->format, "QFP1", 4) || !memcmp(m->format, "QFP2", 4))) {
        size_t hint = 0;
        const uint8_t tag[] = {12, 0, 'Q', 'P', 8, 0, 'Q', 'F', 'P', '2'};
        if (n >= 32 && b[3] == 4 && !memcmp(b + 10, tag, sizeof tag))
            hint = word(b + 20);
        rc = pp_internal_indexed(read_exact, &in, m->format[3] == '2', in.size, hint, limits, work,
                                 out);
    } else if (!rc) {
        uint8_t *buf = malloc(in.size);
        if (!buf)
            rc = PP_NOMEM;
        else {
            memcpy(buf, m->format, 4);
            if (in.size > 4)
                rc = read_exact(&in, buf + 4, in.size - 4);
            if (!rc)
                rc = read_exact(&in, NULL, 0);
            if (!rc)
                rc = pp_open_bounded(buf, in.size, limits, work, out);
            free(buf);
        }
    }
    inflateEnd(&in.z);
    return rc;
}

pp_result pp_open_media(const uint8_t *b, size_t n, size_t max_wire, const pp_limits *limits,
                        const pp_work *work, pp_media_info *info, pp_scene **out) {
    if (!out)
        return PP_INVALID;
    *out = NULL;
    if (!b || n < 4)
        return PP_INVALID;
    if (n > max_wire || n > 36 * 1024 * 1024)
        return PP_LIMIT;
    pp_media_info m = {.wire_bytes = n};
    const uint8_t *meta = NULL;
    size_t len = 0;
    if (!memcmp(b, "PP01", 4)) {
        if (n < 48 || word(b + 4) != n || word(b + 8) != 2 || word(b + 12) ||
            memcmp(b + 16, "META", 4) || word(b + 20) != 48 || memcmp(b + 32, "DATA", 4))
            return PP_INVALID;
        len = word(b + 24);
        if (!len || len > 8192 || 48 + len >= n || word(b + 36) != 48 + len ||
            word(b + 40) != n - 48 - len)
            return PP_INVALID;
        meta = b + 48;
        if (crc32(0, meta, len) != word(b + 28) ||
            crc32(0, meta + len, n - 48 - len) != word(b + 44))
            return PP_INVALID;
        b = meta + len;
        n -= 48 + len;
        m.packaged = 1;
    }
    if (n < 4)
        return PP_INVALID;
    m.compressed = b[0] == 31 && b[1] == 139;
    if (m.compressed && n < 18)
        return PP_INVALID;
    size_t size = m.compressed ? word(b + n - 4) : n;
    if (size < 4)
        return PP_INVALID;
    if (size > 35 * 1024 * 1024 || (limits && size > limits->max_bytes))
        return PP_LIMIT;
    m.decoded_bytes = size;
    pp_result rc;
    if (m.compressed)
        rc = compressed(b, n, &m, limits, work, out);
    else {
        memcpy(m.format, b, 4);
        rc = pp_open_bounded(b, size, limits, work, out);
    }
    if (rc)
        return rc;
    if (!bindings(*out, &m, meta, len)) {
        pp_close(*out);
        *out = NULL;
        return PP_INVALID;
    }
    if (info)
        *info = m;
    return PP_OK;
}

pp_result pp_open_edition(const uint8_t *b, size_t n, size_t max_wire, const pp_limits *limits,
                          const pp_work *work, pp_edition *edition, pp_scene **out) {
    if (!out)
        return PP_INVALID;
    *out = NULL;
    if (!edition)
        return PP_INVALID;
    pp_result rc = pp_open_media(b, n, max_wire, limits, work, &edition->media, out);
    if (rc)
        return rc;
    pp_scene_info info;
    pp_describe(*out, &info);
    edition->width = info.width;
    edition->height = info.height;
    edition->crc = crc32(0, b, n);
    return PP_OK;
}

static void put(uint8_t *p, uint32_t x) {
    for (int i = 0; i < 4; i++)
        p[i] = x >> (8 * i);
}
pp_result pp_save_request(const pp_edition *e, const pp_request *q, uint8_t *out, size_t cap,
                          size_t *written) {
    if (!e || !q || !out || !written || e->media.clocks > 64 || q->phase_count > e->media.clocks ||
        (q->phase_count && !q->phases) || !pp_view_fits(q, e->width, e->height))
        return PP_INVALID;
    uint8_t buf[PP_REQUEST_BYTES] = {0};
    memcpy(buf, "PR01", 4);
    put(buf + 4, e->crc);
    put(buf + 8, e->media.wire_bytes);
    put(buf + 12, q->sample);
    put(buf + 16, q->sample >> 32);
    put(buf + 20, q->world.x);
    put(buf + 24, q->world.y);
    put(buf + 28, q->world.width);
    put(buf + 32, q->world.height);
    put(buf + 36, q->output_width);
    put(buf + 40, q->output_height);
    size_t at = 44;
    for (unsigned i = 0; i < q->phase_count; i++) {
        pp_phase p = q->phases[i];
        if (!p.denominator && !p.numerator)
            continue;
        if (p.numerator >= p.denominator)
            return PP_INVALID;
        memcpy(buf + at, e->media.names[i], 48);
        put(buf + at + 48, p.numerator);
        put(buf + at + 52, p.denominator);
        at += 56;
    }
    if (cap < at + 4)
        return PP_LIMIT;
    put(buf + at, crc32(0, buf, at));
    memcpy(out, buf, at + 4);
    *written = at + 4;
    return PP_OK;
}
pp_result pp_restore_request(const pp_edition *e, const uint8_t *b, size_t n, pp_phase storage[64],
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
