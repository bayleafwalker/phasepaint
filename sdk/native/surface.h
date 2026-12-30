#ifndef PP_SURFACE_H
#define PP_SURFACE_H
#include "phasepaint.h"
#include <string.h>
#include <stdlib.h>

static inline int pp_opaque_rows(const pp_target *src,size_t width,size_t h) {
    const size_t row=4*width;
    if (!src->rgba || src->stride<row || src->capacity<row ||
        h-1>(src->capacity-row)/src->stride) return 0;
    for(size_t y=0;y<h;y++)
        for(size_t i=3;i<row;i+=4) if(src->rgba[y*src->stride+i]!=255) return 0;
    return 1;
}

static inline pp_result pp_copy_ground(uint32_t **ground,size_t width,size_t h,const pp_target *src) {
    if (!src) {
        free(*ground);
        *ground=NULL;
        return PP_OK;
    }
    const size_t row=4*width;
    if(!pp_opaque_rows(src,width,h))return PP_INVALID;
    if(!*ground) *ground=malloc(row*h);
    if(!*ground) return PP_NOMEM;
    for(size_t y=0;y<h;y++) memcpy((uint8_t*)(*ground)+y*row,src->rgba+y*src->stride,row);
    return PP_OK;
}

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
    // The view was checked against the 3440-column output cap.
    // These are relative source indices, independent of row padding.
    uint16_t columns[3440];
    if (w!=v.width)
        for (size_t x=0; x<w; ++x) columns[x]=(2*x+1)*v.width/(2*w);
    const uint32_t *previous=NULL;
    for (size_t y=0; y<h; ++y) {
        uint8_t *row = target->rgba+y*target->stride;
        const uint32_t *src = frame+(v.y+(2*y+1)*v.height/(2*h))*width+v.x;
        if (w==v.width) memcpy(row,src,w*4);
        else if (src==previous) memcpy(row,row-target->stride,w*4);
        else for (size_t x=0; x<w; ++x) memcpy(row+4*x,src+columns[x],4);
        previous=src;
    }
}
#endif
