#define _POSIX_C_SOURCE 200809L
#include "request.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static double now(void) {
    struct timespec ts;
    assert(!clock_gettime(CLOCK_MONOTONIC, &ts));
    return ts.tv_sec * 1000.0 + ts.tv_nsec / 1000000.0;
}

// Like the Node worker, avoid ru_maxrss inherited from the launcher.
static long high(void) {
    FILE *f = fopen("/proc/self/status", "r");
    assert(f);
    long kib = 0;
    char line[256];
    while (fgets(line, sizeof line, f))
        if (sscanf(line, "VmHWM: %ld kB", &kib) == 1) break;
    fclose(f);
    assert(kib > 0);
    return kib;
}

int main(int argc, char **argv) {
    assert(argc == 3);
    FILE *f = fopen(argv[1], "rb");
    assert(f && !fseek(f, 0, SEEK_END));
    long len = ftell(f);
    assert(len > 0);
    rewind(f);
    uint8_t *input = malloc(len);
    assert(input && fread(input, 1, len, f) == (size_t)len);
    fclose(f);

    pp_scene *scene;
    pp_edition edition;
    long baseline = high();
    double start = now();
    assert(!pp_open_edition(input, len, len, NULL, NULL, &edition, &scene));
    double ms = now() - start;
    long peak = high();

    // Replay the exact record saved by Wasm against the same edition.
    uint8_t record[PP_REQUEST_BYTES + 1];
    f = fopen(argv[2], "rb");
    assert(f);
    size_t n = fread(record, 1, sizeof record, f);
    fclose(f);
    pp_phase phases[64];
    pp_request q;
    assert(!pp_restore_request(&edition, record, n, phases, &q));
    enum { W = 137, H = 55 };
    assert(q.output_width == W && q.output_height == H && q.sample == 617);
    pp_renderer *r;
    if (!memcmp(edition.media.format, "QFP", 3))
        assert(!pp_create_indexed_view(scene, W * H, &r));
    else
        assert(!pp_create_renderer(scene, &r));
    pp_target dst = {malloc(W * H * 4), W * H * 4, W * 4};
    assert(dst.rgba && !pp_render(r, &q, &dst, NULL));
    long draw = high();
    fprintf(stderr, "{\"baselineKiB\":%ld,\"peakKiB\":%ld,\"growthKiB\":%ld,"
            "\"drawKiB\":%ld,\"ms\":%.6f}\n", baseline, peak, peak - baseline, draw, ms);
    assert(fwrite(dst.rgba, 1, dst.capacity, stdout) == dst.capacity);
    free(dst.rgba);
    pp_destroy_renderer(r);
    pp_close(scene);
    free(input);
}
