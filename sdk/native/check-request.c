#include "request.h"
#include "panorama.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
    assert(argc == 3 || argc == 5);
    FILE *f = fopen(argv[1], "rb");
    assert(f && !fseek(f, 0, SEEK_END));
    size_t n = ftell(f);
    rewind(f);
    uint8_t *b = malloc(n);
    assert(b && fread(b, 1, n, f) == n);
    fclose(f);
    pp_scene *s;
    pp_edition e;
    assert(!pp_open_edition(b, n, n, NULL, NULL, &e, &s));
    free(b);
    uint8_t buf[PP_REQUEST_BYTES + 1];
    f = fopen(argv[2], "rb");
    assert(f);
    n = fread(buf, 1, sizeof buf, f);
    fclose(f);
    pp_phase phases[64];
    pp_request q = {0};
    if (pp_restore_request(&e, buf, n, phases, &q)) {
        assert(!q.phases);
        pp_close(s);
        return 2;
    }
    pp_request fit = {0};
    assert(pp_fit_playback(s, &q, 3, NULL, &fit) == PP_LIMIT && !fit.output_width);
    pp_request invalid = q;
    invalid.world.x = UINT64_MAX;
    assert(pp_fit_playback(s, &invalid, 4, NULL, &fit) == PP_INVALID && !fit.output_width);
    assert(pp_fit_playback(s, &q, 4, NULL, &fit) == PP_OK);
    assert(fit.output_width == 1 && fit.output_height == 1 && fit.sample == q.sample);
    assert(fit.phases == q.phases && fit.phase_count == q.phase_count);
    assert(!memcmp(&fit.world, &q.world, sizeof q.world));
    assert(pp_fit_playback(s, &fit, 0, NULL, &fit) == PP_LIMIT && fit.output_width == 1);
    size_t len = 0;
    uint8_t saved[PP_REQUEST_BYTES];
    assert(pp_save_request(&e, &q, saved, n - 1, &len) == PP_LIMIT && !len);
    assert(!pp_save_request(&e, &q, saved, n, &len) && len == n && !memcmp(saved, buf, n));
    pp_renderer *r;
    assert(!pp_create_renderer(s, &r));
    size_t w = q.output_width, h = q.output_height;
    pp_target dst = {malloc(w * h * 4), w * h * 4, w * 4};
    uint64_t bits, delta, visual, hidden = 0;
    if (argc == 5) {
        // A host can apply a visibility filter after restoring a request.
        assert(!memcmp(e.media.format, "LF", 2));
        hidden = strtoull(argv[3], NULL, 10);
        uint32_t ink = strtoul(argv[4], NULL, 10);
        size_t area = e.width * e.height;
        uint32_t *plate = malloc(area * 4);
        assert(plate);
        for (size_t i = 0; i < area; i++)
            plate[i] = ink;
        pp_target ground = {(uint8_t *)plate, area * 4, e.width * 4};
        assert(!pp_set_ground(r, &ground));
        free(plate);
        assert(!pp_render_filtered(r, &q, &dst, &bits, hidden));
        assert(!pp_next_filtered(r, &q, &delta, hidden, 1));
        assert(!pp_next_filtered(r, &q, &visual, hidden, 0));
    } else {
        assert(!pp_render(r, &q, &dst, &bits) && !pp_next_change(s, &q, &delta) &&
               !pp_next_visual_change(s, &q, &visual));
    }
    if (!memcmp(e.media.format, "LF", 2) || !memcmp(e.media.format, "QFP", 3)) {
        const size_t count = ((w + 7) / 8) * ((h + 7) / 8);
        uint32_t *prior = malloc(dst.capacity), *cells = malloc(count * sizeof *cells);
        assert(prior && cells);
        for (int reset = 1; reset >= 0; reset--) {
            uint64_t events;
            assert(!pp_patch_view(r, &q, prior, w * h, cells, count, reset, &events, hidden));
            assert(events == bits && !memcmp(prior, dst.rgba, dst.capacity));
            for (size_t j = 0; j < count; j++) assert(cells[j] == (uint32_t)reset);
        }
        pp_patch_layout layout = {0};
        for (int first = 1; first >= 0; first--) {
            uint64_t events;
            assert(!pp_patch_sequence(r, &q, prior, w * h, cells, count, &layout, &events, hidden));
            assert(events == bits && !memcmp(prior, dst.rgba, dst.capacity));
            for (size_t j = 0; j < count; j++) assert(cells[j] == (uint32_t)first);
        }
        free(cells);
        free(prior);
    }
    if (!memcmp(e.media.format, "QFP", 3) && w * h <= 131072) {
        pp_renderer *small;
        assert(!pp_create_indexed_view(s, w * h, &small));
        pp_target reference = {malloc(dst.capacity), dst.capacity, dst.stride};
        uint64_t wake;
        assert(!pp_render(small, &q, &reference, NULL));
        assert(!memcmp(reference.rgba, dst.rgba, dst.capacity));
        assert(!pp_next_filtered(small, &q, &wake, 0, 1) && wake == delta);
        free(reference.rgba);
        pp_destroy_renderer(small);
    }
    fprintf(stderr, "%llu %llu\n", (unsigned long long)delta, (unsigned long long)visual);
    for (unsigned i = 0; i < 64; i++)
        if (bits >> i & 1) {
            char name[49];
            assert(!pp_event_name(s, i, name));
            fprintf(stderr, "%s\n", name);
        }
    if (argc == 3 && !memcmp(e.media.format, "LF", 2) && w == e.width && h == e.height &&
        q.world.width == w && q.world.height == h) {
        size_t count = ((w + 7) / 8) * ((h + 7) / 8);
        uint32_t *cells = calloc(count, sizeof *cells);
        const uint32_t *surface;
        uint64_t events;
        assert(!pp_patch(r, &q, cells, count, &surface, &events) && events == bits &&
               !memcmp(surface, dst.rgba, dst.capacity));
        pp_renderer *fresh;
        assert(!pp_create_renderer(s, &fresh));
        pp_target reference = {malloc(dst.capacity), dst.capacity, dst.stride};
        // Repeat the same arbitrary seeks through a second, enlarged view.
        const size_t ow=w*2-1, oh=h*2-1, n=ow*oh, cn=((ow+7)/8)*((oh+7)/8);
        uint32_t *scaled=malloc(n*4), *oracle=malloc(n*4), *mask=malloc(cn*4), *wanted=malloc(cn*4);
        assert(scaled && oracle && mask && wanted);
        assert(pp_expand_patch(surface,w,h,cells,count-1,scaled,n,ow,oh,mask,cn,1)==PP_INVALID);
        assert(pp_expand_patch(surface,w,h,cells,count,scaled,n,ow,oh,mask,cn-1,1)==PP_INVALID);
        assert(pp_expand_patch(surface,w,h,cells,count,scaled,n-1,ow,oh,mask,cn,1)==PP_INVALID);
        assert(pp_expand_patch(surface,w,h,cells,count,scaled,n,ow,oh,mask,cn,2)==PP_INVALID);
        for (unsigned j = 0; j < 20; j++) {
            q.sample += 37;
            uint64_t expected;
            assert(!pp_render(fresh, &q, &reference, &expected));
            assert(!pp_patch(r, &q, cells, count, &surface, &events) && events == expected &&
                   !memcmp(surface, reference.rgba, reference.capacity));
            pp_request zoom=q;
            zoom.output_width=ow;
            zoom.output_height=oh;
            assert(!pp_patch_view(fresh,&zoom,oracle,n,wanted,cn,!j,NULL,0));
            assert(!pp_expand_patch(surface,w,h,cells,count,scaled,n,ow,oh,mask,cn,!j));
            assert(!memcmp(scaled,oracle,4*n) && !memcmp(mask,wanted,4*cn));
        }
        free(scaled);free(oracle);free(mask);free(wanted);
        free(reference.rgba);
        pp_destroy_renderer(fresh);
        free(cells);
    }
    assert(fwrite(saved, 1, len, stdout) == len &&
           fwrite(dst.rgba, 1, dst.capacity, stdout) == dst.capacity);
    free(dst.rgba);
    pp_destroy_renderer(r);
    pp_close(s);
}
