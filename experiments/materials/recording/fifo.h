#ifndef PP_FIFO_H
#define PP_FIFO_H
#include "samples.h"

/* A fifo-v1 view borrows the immutable validated MTS1 storage. The metadata
   strings are checked once on bind and may then be released. */
enum pp_fifo_status {
  PP_FIFO_MISSING = 0, PP_FIFO_OK, PP_FIFO_SCHEMA, PP_FIFO_TIME,
  PP_FIFO_IMBALANCE, PP_FIFO_UNKNOWN, PP_FIFO_TYPE, PP_FIFO_UNIT
};

enum { PP_FIFO_COLUMNS = 8, PP_FIFO_CHANNELS = 6 };
extern const char *const pp_fifo_columns[PP_FIFO_COLUMNS];

struct pp_fifo_view {
  enum pp_fifo_status status;
  struct pp_samples stream;
};

/* A snapshot is independent of the borrowed storage. Read it once per
   timestamp and resolve all of a drawing's bindings against that copy. */
struct pp_fifo_frame {
  enum pp_fifo_status status;
  uint32_t counters[PP_FIFO_CHANNELS];
};

struct pp_fifo_binding {
  const char *signal, *type, *unit;
};

struct pp_fifo_value {
  enum pp_fifo_status status;
  uint32_t value; /* defined for presentation only when status == PP_FIFO_OK */
};

struct pp_fifo_view pp_fifo_bind(const struct pp_samples *stream,
    const char *model, const char *const *columns, size_t count);
struct pp_fifo_frame pp_fifo_at(const struct pp_fifo_view *view, uint64_t ms);
struct pp_fifo_value pp_fifo_resolve(const struct pp_fifo_frame *frame,
    const struct pp_fifo_binding *binding);
const char *pp_fifo_status_name(enum pp_fifo_status status);

#endif
