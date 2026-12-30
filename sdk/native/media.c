#include "media.h"
#include "panorama.h"
#include "strings-json.h"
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
    return 1;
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
    uint8_t *buf = NULL;
    if (m.compressed) {
        buf = malloc(size + 1);
        if (!buf)
            return PP_NOMEM;
        z_stream z = {.next_in = (Bytef *)b, .avail_in = n, .next_out = buf, .avail_out = size + 1};
        int rc = inflateInit2(&z, 16 + MAX_WBITS);
        if (rc == Z_OK) {
            rc = inflate(&z, Z_FINISH);
            inflateEnd(&z);
        }
        if (rc != Z_STREAM_END || z.total_out != size || z.avail_in) {
            free(buf);
            return rc == Z_MEM_ERROR ? PP_NOMEM : PP_INVALID;
        }
        b = buf;
    }
    memcpy(m.format, b, 4);
    m.decoded_bytes = size;
    pp_result rc = pp_open_bounded(b, size, limits, work, out);
    free(buf);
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
