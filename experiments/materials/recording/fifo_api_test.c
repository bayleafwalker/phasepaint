/* Compile independently of the CLI. This vector is handwritten, not emitted
   by the JS writer. An empty queue still has a valid numeric reading. */
#include "fifo.h"
#include <assert.h>
#include <string.h>

int main(void) {
  uint8_t bytes[56] = {
    'M','T','S','1', 100,0,0,0, 1,0,0,0, 8,0,0,0, 24,0,0,0, 56,0,0,0,
    9,0,0,0, 0,0,0,0, 1,0,0,0, 0,0,0,0, 7,0,0,0, 1,0,0,0, 0,0,0,0, 3,0,0,0
  };
  struct pp_samples stream;
  assert(pp_samples_open(&stream, bytes, sizeof bytes));
  const char *names[PP_FIFO_COLUMNS];
  memcpy(names, pp_fifo_columns, sizeof names);
  assert(pp_fifo_bind(NULL, "fifo-v1", names, 8).status == PP_FIFO_MISSING);
  assert(pp_fifo_bind(&stream, NULL, names, 8).status == PP_FIFO_MISSING);
  assert(pp_fifo_bind(&stream, "fifo-v1", NULL, 8).status == PP_FIFO_MISSING);
  assert(pp_fifo_bind(&stream, "fifo-v1", names, 7).status == PP_FIFO_SCHEMA);
  struct pp_fifo_view valid = pp_fifo_bind(&stream, "fifo-v1", names, 8);
  assert(valid.status == PP_FIFO_OK);

  names[4] = "dead";
  names[5] = "done";
  struct pp_fifo_view swapped = pp_fifo_bind(&stream, "fifo-v1", names, 8);
  assert(swapped.status == PP_FIFO_SCHEMA);
  names[1] = NULL;
  assert(pp_fifo_bind(&stream, "fifo-v1", names, 8).status == PP_FIFO_SCHEMA);
  struct pp_fifo_binding waiting = {"waiting","u32","messages"};
  struct pp_fifo_frame missing = pp_fifo_at(NULL, 0);
  assert(pp_fifo_resolve(&missing, &waiting).status == PP_FIFO_MISSING);
  struct pp_fifo_frame bad = pp_fifo_at(&swapped, 0);
  assert(pp_fifo_resolve(&bad, &waiting).status == PP_FIFO_SCHEMA);
  assert(pp_fifo_at(&valid, UINT64_MAX).status == PP_FIFO_TIME);

  struct pp_fifo_frame frame = pp_fifo_at(&valid, 0);
  memset(bytes, 0, sizeof bytes); /* The borrowed recording is no longer needed. */
  assert(frame.status == PP_FIFO_OK);
  struct pp_fifo_value zero = pp_fifo_resolve(&frame, &waiting);
  assert(zero.status == PP_FIFO_OK && zero.value == 0);
  struct pp_fifo_binding done = {"done","u32","messages"};
  struct pp_fifo_value seven = pp_fifo_resolve(&frame, &done);
  assert(seven.status == PP_FIFO_OK && seven.value == 7);
  assert(pp_fifo_resolve(NULL, &done).status == PP_FIFO_MISSING);
  assert(pp_fifo_resolve(&frame, NULL).status == PP_FIFO_MISSING);
  done.unit = NULL;
  assert(pp_fifo_resolve(&frame, &done).status == PP_FIFO_MISSING);
  return 0;
}
