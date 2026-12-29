#ifndef PP_CLOCKED_H
#define PP_CLOCKED_H
#include "schedule.h"
#ifdef __cplusplus
extern "C" {
#endif

typedef struct spt_clocked spt_clocked;
/* A 1x1 empty LFB1 control and an SPG1 body. Inputs are copied.
   The combined input must fit max_bytes and 64 MiB. Serialize draws. */
pp_result spt_clocked_open(const uint8_t *control, size_t control_size,
                           const uint8_t *group, size_t group_size,
                           const spt_limits *, spt_clocked **);
pp_result spt_clocked_describe(const spt_clocked *, pp_scene_info *);
pp_result spt_clocked_event_name(const spt_clocked *, uint32_t, char name[49]);
/* Partial phases follow pp_control. Observation uses original LFB1
   event bits and clock deadlines. Resident bytes cover selected pages. */
/* Snapshot opaque RGBA in source dimensions. NULL restores the flat background. */
pp_result spt_clocked_ground(spt_clocked *,const pp_target *);
pp_result spt_clocked_draw(spt_clocked *, const pp_request *, const pp_target *, spt_observation *);
void spt_clocked_close(spt_clocked *);
#ifdef __cplusplus
}
#endif
#endif
