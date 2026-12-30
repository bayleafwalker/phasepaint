#include "media.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
    assert(argc == 2 || argc == 3);
    FILE *f = fopen(argv[1], "rb");
    assert(f && !fseek(f, 0, SEEK_END));
    size_t n = ftell(f);
    rewind(f);
    uint8_t *b = malloc(n);
    assert(b && fread(b, 1, n, f) == n);
    fclose(f);
    pp_scene *scene = NULL;
    pp_media_info info = {.clocks = 99};
    pp_result rc = pp_open_media(b, n, n, NULL, NULL, &info, &scene);
    if (rc) {
        assert(!scene && info.clocks == 99);
        free(b);
        return rc;
    }
    assert(info.wire_bytes == n);
    pp_close(scene);
    assert(pp_open_media(b, n, n - 1, NULL, NULL, NULL, &scene) == PP_LIMIT && !scene);
    pp_limits limits = {info.decoded_bytes - 1, 3440 * 1440};
    assert(pp_open_media(b, n, n, &limits, NULL, NULL, &scene) == PP_LIMIT && !scene);
    limits.max_bytes++;
    if (argc == 3) {
        size_t expanded = strtoul(argv[2], NULL, 10);
        assert(expanded > info.decoded_bytes);
        limits.max_bytes = expanded - 1;
        pp_media_info sentinel = {.clocks = 99};
        assert(pp_open_media(b, n, n, &limits, NULL, &sentinel, &scene) == PP_LIMIT);
        assert(!scene && sentinel.clocks == 99);
        limits.max_bytes++;
        limits.max_pixels = 1720 * 720 - 1;
        assert(pp_open_media(b, n, n, &limits, NULL, NULL, &scene) == PP_LIMIT && !scene);
        limits.max_pixels++;
    }
    pp_work zero = {0};
    assert(pp_open_media(b, n, n, &limits, &zero, NULL, &scene) != PP_OK && !scene);
    assert(!pp_open_media(b, n, n, &limits, NULL, NULL, &scene));
    memset(b, 0, n);
    free(b);
    pp_scene_info desc;
    assert(!pp_describe(scene, &desc) && desc.clocks == info.clocks);
    pp_close(scene);
    printf("%s %zu %u %u\n%s\n", info.format, info.decoded_bytes, info.packaged, info.compressed,
           info.title);
    for (unsigned i = 0; i < info.clocks; i++)
        puts(info.names[i]);
}
