#ifndef PP_NIGHT_H
#define PP_NIGHT_H
#include <stdint.h>
#include <stddef.h>
#include <GLES3/gl3.h>

typedef enum { PP_MAIL=0, PP_FIELD=1 } pp_night_profile;

typedef struct {
    uint64_t tick, x, y, width, height;
    uint32_t output_width, output_height;
    pp_night_profile profile;
} pp_night_view;

typedef struct {
    GLuint program, palette;
    GLint origin, extent, resolution, time, drift;
} pp_night;

// CPU-only validation before creating a graphics context. Optional record.c needs zlib.
#define PP_NIGHT_MAX_WIRE 65536
int pp_night_restore(const uint8_t *wire, size_t size, const uint8_t *record, size_t length,
                     pp_night_view *out);

// A dedicated, caller-owned GLES3 context must be current. Bind an RGBA8
// framebuffer of the requested dimensions before drawing. No readback here.
int pp_night_valid(const pp_night_view *);
int pp_night_open(pp_night *);
int pp_night_draw(const pp_night *, const pp_night_view *);
void pp_night_close(pp_night *);
void pp_night_inks(uint64_t tick, uint8_t rgba[1024]);
#endif
