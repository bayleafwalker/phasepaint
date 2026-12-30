#include "phasepaint.h"
#ifndef PP_DECODED_ONLY
#include "request.h"
#include <string.h>
#endif
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <inttypes.h>

#ifndef PP_DECODED_ONLY
static int positive(const char *arg, uint64_t *value) {
    char *end;
    errno = 0;
    *value = strtoull(arg, &end, 10);
    return !errno && *arg >= '0' && *arg <= '9' && !*end && *value;
}
#endif

int main(int argc, char **argv) {
    int replay = 0, play = 0;
    uint64_t count = 1, step = 1;
#ifndef PP_DECODED_ONLY
    play = argc == 6 && !strcmp(argv[2], "--play");
    if (play && (!positive(argv[4], &count) || !positive(argv[5], &step))) return 2;
    replay = play || (argc == 4 && !strcmp(argv[2], "--request"));
#endif
    if (!replay && argc != 3 && argc != 9) return 2;
    if (pp_abi_version() != PP_ABI_VERSION) return 1;
    char *end;
    errno = 0;
    uint64_t sample = 0;
    if (!replay) {
        sample = strtoull(argv[2], &end, 10);
        if (errno || *end || *argv[2]<'0' || *argv[2]>'9') return 2;
    }
    FILE *f = fopen(argv[1],"rb");
    if (!f || fseek(f,0,SEEK_END)) return replay ? 1 : 2;
    long n = ftell(f);
    if (n < 0) return 1;
    if (n<32 || n>36*1024*1024) return replay ? 3 : 2;
    rewind(f);
    uint8_t *bytes = malloc(n);
    if (!bytes || fread(bytes,1,n,f)!=(size_t)n) return 1;
    fclose(f);
    pp_scene *s;
    pp_renderer *r;
    pp_scene_info info;
#ifdef PP_DECODED_ONLY
    if (pp_open(bytes,n,NULL,&s)) return 1;
#else
    pp_edition edition;
    if (replay) {
        pp_result rc = pp_open_edition(bytes,n,n,NULL,NULL,&edition,&s);
        if (rc != PP_OK) {
            free(bytes);
            if (rc == PP_INVALID || rc == PP_UNSUPPORTED || rc == PP_LIMIT) {
                fputs("Invalid or unsupported painting.\n", stderr);
                return 3;
            }
            return 1;
        }
    } else if (pp_open_media(bytes,n,n,NULL,NULL,NULL,&s)) return 1;
#endif
    free(bytes);
    if (pp_describe(s,&info)) return 1;
    uint32_t w=info.width, h=info.height;
    pp_request req = {sample,{0,0,w,h},w,h,NULL,0};
#ifndef PP_DECODED_ONLY
    pp_phase storage[64];
    if (replay) {
        uint8_t record[PP_REQUEST_BYTES + 1];
        FILE *input = fopen(argv[3], "rb");
        if (!input) return 1;
        size_t length = fread(record, 1, sizeof record, input);
        int failed = ferror(input);
        fclose(input);
        if (failed) { pp_close(s); return 1; }
        if (pp_restore_request(&edition, record, length, storage, &req)) {
            fputs("Invalid request or mismatched edition.\n", stderr);
            pp_close(s);
            return 2;
        }
        if (count - 1 > (UINT64_MAX - req.sample) / step) {
            fputs("Playback would exceed the last sample.\n", stderr);
            pp_close(s);
            return 2;
        }
        w = req.output_width;
        h = req.output_height;
    }
#endif
    if (argc == 9) {
        uint32_t values[6];
        for(int i=0;i<6;i++){
            const char *arg=argv[3+i];
            errno = 0;
            unsigned long long value=strtoull(arg,&end,10);
            if(errno || *arg<'0' || *arg>'9' || *end || value>UINT32_MAX)return 2;
            values[i]=(uint32_t)value;
        }
        req.world=(pp_rect64){values[0],values[1],values[2],values[3]};
        req.output_width=w=values[4];
        req.output_height=h=values[5];
    }
    if(!w||!h||w>3440||h>1440){
        fputs("Supply x y width height output_width output_height with output up to 3440 x 1440.\n",stderr);
        return 2;
    }
    // A one-shot host knows its output size before allocating scratch.
    pp_result result = PP_UNSUPPORTED;
    if (w*h <= 131072) result = pp_create_indexed_view(s, w*h, &r);
    if (result == PP_UNSUPPORTED) result = pp_create_layer_view(s, w*h, &r);
    if (result == PP_UNSUPPORTED) result = pp_create_renderer(s, &r);
    if (result != PP_OK) {
        pp_close(s);
        return 1;
    }
    pp_target dst = {malloc(4*w*h),4*w*h,4*w};
    uint64_t events = 0, remaining = 0;
    int ok = dst.rgba != NULL;
    for (uint64_t frame = 0; ok && frame < count; ++frame) {
        // A zero deadline holds through the last representable sample.
        if (!frame || (remaining && remaining <= step)) {
            if (pp_render(r, &req, &dst, &events) ||
                (frame + 1 < count && pp_next_change(s, &req, &remaining))) {
                ok = 0;
                break;
            }
        } else if (remaining) {
            remaining -= step;
        }
        for (uint32_t i = 0; i < info.events; ++i) {
            char name[49];
            if ((events >> i & 1) && !pp_event_name(s, i, name)) {
                if (play) fprintf(stderr, "%" PRIu64 "\t", req.sample);
                fprintf(stderr, "%s\n", name);
            }
        }
        ok = fwrite(dst.rgba, 1, dst.capacity, stdout) == dst.capacity && !fflush(stdout);
        if (frame + 1 < count) req.sample += step;
    }
    free(dst.rgba);
    pp_destroy_renderer(r);
    pp_close(s);
    return !ok;
}
