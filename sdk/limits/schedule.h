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

typedef struct spt_set spt_set;
typedef struct { const uint8_t *bytes; size_t size; uint32_t group; } spt_input;
typedef struct { uint32_t group; uint64_t start,end; } spt_event;
typedef struct {
    uint64_t events,next,layers,edges; /* membership now, next absolute sample (0 if none), simultaneous masks */
    size_t resident_bytes;
} spt_observation;
/* Inputs and events are copied. Groups are dense IDs starting at zero.
   period=0 means nonrepeating. One cached view per set. Serialize calls. */
pp_result spt_set_open(const spt_input *,uint32_t,const uint32_t *periods,uint32_t groups,
                       const spt_event *,uint32_t events,const spt_limits *,spt_set **);
/* Snapshot opaque RGBA in source dimensions. NULL restores the flat background. */
pp_result spt_set_ground(spt_set *,const pp_target *);
pp_result spt_set_draw(spt_set *,const pp_request *,const pp_target *,spt_observation *);
pp_result spt_set_draw_paged(spt_set *,const pp_request *,const pp_target *,spt_observation *);
pp_result spt_group_open(const uint8_t *,size_t,const spt_limits *,spt_set **);
void spt_set_close(spt_set *);
#endif
