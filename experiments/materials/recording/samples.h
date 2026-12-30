#ifndef PP_SAMPLES_H
#define PP_SAMPLES_H
#include <stdint.h>
#include <stddef.h>

/* The caller retains the immutable storage until the last seek. */
struct pp_samples {
  const uint8_t *data;
  uint32_t step_ms, rows, signals;
};
int pp_samples_open(struct pp_samples *, const uint8_t *data, size_t length);
int pp_samples_at(const struct pp_samples *, uint64_t ms, uint32_t *values, size_t capacity);
#endif
