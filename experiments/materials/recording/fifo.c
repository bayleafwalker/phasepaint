/* Typed counter bindings for a validated MTS1 recording. C99, no allocation. */
#include "fifo.h"
#include <string.h>

const char *const pp_fifo_columns[PP_FIFO_COLUMNS] = {
  "arrived", "waiting", "busy", "delayed", "done", "dead", "ageMs", "activity"
};

struct pp_fifo_view pp_fifo_bind(const struct pp_samples *stream,
    const char *model, const char *const *columns, size_t count) {
  struct pp_fifo_view result = {0};
  if (!stream || !stream->data || !model || !columns) return result;
  result.status = PP_FIFO_SCHEMA;
  if (strcmp(model, "fifo-v1") || count != PP_FIFO_COLUMNS ||
      stream->signals != PP_FIFO_COLUMNS || stream->step_ms != 100 ||
      !stream->rows || stream->rows > 4194304)
    return result;
  for (size_t i = 0; i < count; ++i)
    if (!columns[i] || strcmp(columns[i], pp_fifo_columns[i])) return result;
  result.stream = *stream;
  result.status = PP_FIFO_OK;
  return result;
}

struct pp_fifo_frame pp_fifo_at(const struct pp_fifo_view *view, uint64_t ms) {
  struct pp_fifo_frame frame = {0};
  uint32_t row[PP_FIFO_COLUMNS];
  if (!view) return frame;
  frame.status = view->status;
  if (frame.status != PP_FIFO_OK) return frame;
  if (!pp_samples_at(&view->stream, ms, row, PP_FIFO_COLUMNS)) {
    frame.status = PP_FIFO_TIME;
    return frame;
  }
  /* Widen before the first addition. A wrapped sum can pass a uint32 check. */
  uint64_t total = (uint64_t)row[1] + row[2] + row[3] + row[4] + row[5];
  if (total != row[0] || row[2] > 5 || row[7] > 31) {
    frame.status = PP_FIFO_IMBALANCE;
    return frame;
  }
  memcpy(frame.counters, row, sizeof frame.counters);
  return frame;
}

struct pp_fifo_value pp_fifo_resolve(const struct pp_fifo_frame *frame,
    const struct pp_fifo_binding *binding) {
  struct pp_fifo_value out = {0};
  if (!frame || !binding || !binding->signal || !binding->type || !binding->unit)
    return out;
  if (frame->status != PP_FIFO_OK) {
    out.status = frame->status;
    return out;
  }
  for (size_t c = 0; c < PP_FIFO_CHANNELS; ++c) {
    if (strcmp(binding->signal, pp_fifo_columns[c])) continue;
    if (strcmp(binding->type, "u32")) out.status = PP_FIFO_TYPE;
    else if (strcmp(binding->unit, c == 2 ? "workers" : "messages")) out.status = PP_FIFO_UNIT;
    else {
      out.status = PP_FIFO_OK;
      out.value = frame->counters[c];
    }
    return out;
  }
  out.status = PP_FIFO_UNKNOWN;
  return out;
}

const char *pp_fifo_status_name(enum pp_fifo_status status) {
  switch (status) {
    case PP_FIFO_OK: return "ok";
    case PP_FIFO_SCHEMA: return "schema";
    case PP_FIFO_TIME: return "time";
    case PP_FIFO_IMBALANCE: return "imbalance";
    case PP_FIFO_UNKNOWN: return "unknown";
    case PP_FIFO_TYPE: return "type";
    case PP_FIFO_UNIT: return "unit";
    default: return "missing";
  }
}
