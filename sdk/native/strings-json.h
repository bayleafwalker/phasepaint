// Bounded JSON strings. Reserve 3 bytes per UTF-16 unit plus a terminator.
#include <string.h>
typedef struct reader {
    const uint8_t *s, *end;
    int bad;
    int (*refill)(struct reader *);
} reader;
static inline int json_available(reader *r) {
    return r->s != r->end || (r->refill && r->refill(r));
}
static int peek(reader *r) {
    do {
        while (r->s != r->end) {
            unsigned c=*r->s;
            if (c!=' ' && c!='\t' && c!='\n' && c!='\r') return c;
            r->s++;
        }
    } while (json_available(r));
    return -1;
}
static void take(reader *r, int token) {
    if ((r->s == r->end || *r->s != token) && peek(r) != token)
        r->bad = 1;
    else
        r->s++;
}
static int text(reader *r, char *out, int limit, int name) {
    take(r, '"');
    int units = 0, pair = 0;
    while (!r->bad && json_available(r)) {
        unsigned c = *r->s++;
        if (c == '"') {
            if (pair)
                return 0;
            *out = 0;
            return !name || units > 0;
        }
        if (c < 32)
            return 0;
        if (c == '\\') {
            if (!json_available(r))
                return 0;
            c = *r->s++;
            if (c == 'u') {
                c = 0;
                for (int k = 0; k < 4; k++) {
                    if (!json_available(r))
                        return 0;
                    int d = *r->s++;
                    if (d >= '0' && d <= '9')
                        d -= '0';
                    else if ((d | 32) >= 'a' && (d | 32) <= 'f')
                        d = (d | 32) - 'a' + 10;
                    else
                        return 0;
                    c = c * 16 + d;
                }
            } else if (!c || !strchr("\"\\/", c))
                return 0;
        } else if (c >= 128) {
            if (c < 194 || c > 244)
                return 0;
            int k = c < 224 ? 1 : c < 240 ? 2 : 3;
            unsigned min = k == 1 ? 128 : k == 2 ? 2048 : 65536;
            c &= 127u >> (k + 1);
            while (k--) {
                if (!json_available(r) || (*r->s & 192) != 128)
                    return 0;
                c = (c << 6) | (*r->s++ & 63);
            }
            if (c < min || c > 0x10ffff || (c >= 0xd800 && c <= 0xdfff))
                return 0;
        }
        if (pair) {
            if (c < 0xdc00 || c > 0xdfff)
                return 0;
            c = 65536 + ((pair - 0xd800) << 10) + c - 0xdc00;
            pair = 0;
        } else if (c >= 0xd800 && c <= 0xdbff) {
            pair = c;
            continue;
        } else if ((c >= 0xdc00 && c <= 0xdfff) || c < 32 || c == 127)
            return 0;
        if (name && !((c >= 'a' && c <= 'z') || (units && (c == '-' || (c >= '0' && c <= '9')))))
            return 0;
        units += 1 + (c > 65535);
        if (units > limit)
            return 0;
        if (c < 128)
            *out++ = c;
        else {
            int n = c < 2048 ? 1 : c < 65536 ? 2 : 3;
            *out++ = (n == 1 ? 192 : n == 2 ? 224 : 240) | (c >> (6 * n));
            while (n--)
                *out++ = 128 | ((c >> (6 * n)) & 63);
        }
    }
    return 0;
}
