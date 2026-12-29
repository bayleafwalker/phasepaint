#ifndef PP_SCHEDULE_H
#define PP_SCHEDULE_H
#include "phasepaint.h"

typedef struct spt_track spt_track;
typedef struct {
    uint32_t max_bytes, max_keys, page_bytes, page_keys, max_writes;
} spt_limits;
typedef struct {
    uint32_t width, height, hz, count, pages, largest_page_bytes, busiest_page_writes;
    size_t storage_bytes, index_bytes;
} spt_info;
typedef struct {
    uint32_t index, page, slot;
    uint64_t next; /* Absolute sample. Zero means no later key. */
} spt_position;

spt_limits spt_defaults(void);
pp_result spt_open(const uint8_t *, size_t, const spt_limits *, spt_track **);
pp_result spt_describe(const spt_track *, spt_info *);
pp_result spt_seek(const spt_track *, uint64_t, spt_position *);
/* One cached page per instance. Serialize draws, override phases are unsupported. */
pp_result spt_render(spt_track *, const pp_request *, const pp_target *);
void spt_close(spt_track *);
#endif
