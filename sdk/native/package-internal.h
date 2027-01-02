// PP01 framing, shared with the desktop player, which builds this file and
// strings-json.h without the rest of the library.
#ifndef PP_PACKAGE_INTERNAL_H
#define PP_PACKAGE_INTERNAL_H
#include <stdint.h>
#include <stddef.h>
#include <zlib.h>
#include "strings-json.h"

static uint32_t word(const uint8_t *p) {
    return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24;
}
// META for a program with this many clocks. names arrive as their defaults.
static int metadata(const uint8_t *bytes, size_t len, unsigned count, char label[769], char names[][49]) {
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
                if (!text(&r, label, 256, 0))
                    return 0;
            } else if (!strcmp(key, "clocks") && !clocks) {
                clocks = 1;
                take(&r, '[');
                for (unsigned i = 0; i < count; i++) {
                    if (i)
                        take(&r, ',');
                    if (!text(&r, names[i], 48, 1))
                        return 0;
                    for (unsigned j = 0; j < i; j++)
                        if (!strcmp(names[i], names[j]))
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
#endif
