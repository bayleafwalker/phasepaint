#ifndef PP_SURFACE_H
#define PP_SURFACE_H
#include "phasepaint.h"
#include <string.h>

static inline int pp_view_fits(const pp_request *q,size_t width,size_t height) {
    pp_rect64 v = q->world;
    if (!v.width || !v.height || v.width>width || v.height>height ||
        v.x>width-v.width || v.y>height-v.height ||
        !q->output_width || !q->output_height || q->output_width>3440 || q->output_height>1440) return 0;
    return 1;
}

static inline int pp_target_fits(const pp_target *target,size_t w,size_t h) {
    if (target->stride < 4*w || target->capacity < 4*w ||
        h-1 > (target->capacity-4*w)/target->stride) return 0;
    return 1;
}

static inline void pp_transfer(const uint32_t *frame,size_t width,const pp_request *q,const pp_target *target) {
    size_t w=q->output_width,h=q->output_height;
    pp_rect64 v = q->world;
    for (size_t y=0; y<h; ++y) {
        uint8_t *row = target->rgba+y*target->stride;
        const uint32_t *src = frame+(v.y+(2*y+1)*v.height/(2*h))*width+v.x;
        if (w==v.width) memcpy(row,src,w*4);
        else for (size_t x=0; x<w; ++x) memcpy(row+4*x,src+(2*x+1)*v.width/(2*w),4);
    }
}
#endif
