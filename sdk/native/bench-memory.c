#define _POSIX_C_SOURCE 200809L
#include "phasepaint.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <time.h>

static double now(void) {
    struct timespec ts;
    assert(!clock_gettime(CLOCK_MONOTONIC, &ts));
    return ts.tv_sec * 1000.0 + ts.tv_nsec / 1000000.0;
}
static int compare(const void *a, const void *b) {
    double x = *(const double *)a, y = *(const double *)b;
    return (x > y) - (x < y);
}
int main(int argc, char **argv) {
    assert(argc == 4);
    int count = atoi(argv[3]);
    assert(count == 1 || count == 16);
    int compact = !strcmp(argv[2], "compact");
    int separate = !strcmp(argv[2], "separate");
    int alternate = separate || !strcmp(argv[2], "switch");
    FILE *f = fopen(argv[1], "rb");
    assert(f && !fseek(f, 0, SEEK_END));
    long len = ftell(f);
    assert(len > 0 && len <= 35 * 1024 * 1024);
    rewind(f);
    uint8_t *input = malloc(len);
    assert(input && fread(input, 1, len, f) == (size_t)len);
    fclose(f);
    pp_scene *scene;
    assert(pp_open(input, len, NULL, &scene) == PP_OK);
    free(input);
    enum { W = 137, H = 55 };
    pp_renderer *views[16], *large = NULL;
    for (int i = 0; i < count; i++) {
        if (compact || separate)
            assert(!pp_create_indexed_view(scene, W * H, &views[i]));
        else
            assert(!pp_create_renderer(scene, &views[i]));
    }
    if (separate) assert(!pp_create_renderer(scene, &large));
    size_t bytes = 4 * (alternate ? 1720 * 720 : W * H);
    pp_target dst = {malloc(bytes), bytes, 0};
    double elapsed[100];
    unsigned witness = 0;
    for (int i = 0; i < 120; i++) {
        pp_request q = {i, {0, 0, 1720, 720}, W, H, NULL, 0};
        pp_renderer *view = views[i % count];
        if (alternate && i % 2) {
            q.output_width = 1720;
            q.output_height = 720;
            if (separate) view = large;
        }
        dst.stride = q.output_width * 4;
        double start = now();
        assert(!pp_render(view, &q, &dst, NULL));
        if (i >= 20) elapsed[i - 20] = now() - start;
        witness += dst.rgba[4 * ((i * 1703) % (q.output_width * q.output_height))];
    }
    struct rusage usage;
    assert(!getrusage(RUSAGE_SELF, &usage));
    qsort(elapsed, 100, sizeof(double), compare);
    double sum = 0;
    for (int i = 0; i < 100; i++) sum += elapsed[i];
    printf("%-9s %2d %8ld KiB mean %.3f ms p95 %.3f ms witness %u\n", argv[2],
           count + separate, usage.ru_maxrss, sum / 100, elapsed[94], witness);
    free(dst.rgba);
    if (large) pp_destroy_renderer(large);
    for (int i = 0; i < count; i++) pp_destroy_renderer(views[i]);
    pp_close(scene);
}
